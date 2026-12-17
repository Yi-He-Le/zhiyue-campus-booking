const crypto = require('crypto');
const { pool, BizError } = require('../db');
const config = require('../config');
const conflict = require('./conflict');

/**
 * 签到码：SHA256(场地ID + 日期 + 日盐) 前 8 位。
 * 当日有效、隔日作废，防止截图重放（差异化点：二维码当日盐值）。
 * 真实二维码由管理后台展示/打印，学生扫码或手动输入。
 */
function dailyCheckinCode(venueId, dateStr) {
  const salt = crypto
    .createHash('sha256')
    .update(`${venueId}|${dateStr}|${config.checkinSecret}`)
    .digest('hex');
  return salt.slice(0, 8).toUpperCase();
}

/**
 * 创建预约 —— 并发安全核心。
 *
 * 为什么这样写（答辩要点）：
 * 1) 开事务后先 SELECT ... FOR UPDATE 锁定请求覆盖的时隙行，
 *    两个并发事务在同一时隙上必然串行化；后到者在锁释放后重查，
 *    发现占用即回滚 → 10/50 并发恰好 1 单成功。
 * 2) 不用"先查后插"：无锁的查-插窗口会让两个请求同时读到"空闲"，
 *    双双插入成功（超卖）。锁必须先于占用判断获取。
 * 3) 不用 SELECT ... FOR UPDATE 全场单行锁的替代方案（锁 venue 行）：
 *    粒度太粗，同场地不同时段的合法并发下单也会互相阻塞。
 * 4) 也不用时隙表唯一索引直接防重：占用是"时段区间"而非单时隙概念，
 *    且取消后时隙要可复用，唯一索引表达不了"活跃预约占用"这层语义。
 */
async function createBooking(user, { venue_id, start_at, end_at, source = 'manual' }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // -- 1. 用户实时状态（不能信 JWT 里的快照）--
    const [users] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [user.id]);
    const u = users[0];
    if (!u) throw new BizError(1002, '账号不存在');
    if (u.suspended_until && new Date(u.suspended_until) > new Date()) {
      throw new BizError(2002, `账号已停权，${new Date(u.suspended_until).toLocaleString('zh-CN')} 解除`);
    }
    if (u.credit_score < config.rules.creditFloor) {
      throw new BizError(2003, `信用分 ${u.credit_score} 低于 ${config.rules.creditFloor}，暂不可预约`);
    }

    // -- 2. 场地状态与合规校验 --
    const [venues] = await conn.query('SELECT * FROM venues WHERE id = ?', [venue_id]);
    const v = venues[0];
    if (!v || v.status !== 'open') throw new BizError(3001, '场地不存在或未开放');

    const rangeErr = conflict.validateRange(start_at, end_at, config.rules);
    if (rangeErr) {
      throw new BizError(rangeErr === 3002 ? 3002 : 3003,
        rangeErr === 3002
          ? `超出可预约窗口（提前 ${config.rules.advanceDays} 天内）`
          : `时段不合规：须按 ${config.rules.granularityMin} 分钟粒度、单次不超过 ${config.rules.maxHours} 小时且不早于当前时间`);
    }

    // -- 3. 锁定时隙行（并发串行化的关键一步）--
    // 同时约束在场地当日开放时段内：管理员把开放时间改窄后，旧的越界时隙不能再被约。
    const [slots] = await conn.query(
      `SELECT s.id, s.start_at, s.end_at, s.status FROM slots s
       JOIN venues v ON v.id = s.venue_id
         AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
         AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
       WHERE s.venue_id = ? AND s.start_at >= ? AND s.start_at < ? AND s.status = 'open'
       ORDER BY s.start_at FOR UPDATE`,
      [venue_id, start_at, end_at]
    );
    // 覆盖率校验（不依赖时隙行数）：首片从请求起点开始、末片到请求终点结束、中间连续。
    // 这样把粒度从 30 分钟扰动为 60 分钟时，旧库里的 30 分钟时隙行仍能正确判定整段可用。
    const wantStart = new Date(start_at).getTime();
    const wantEnd = new Date(end_at).getTime();
    let covered = slots.length > 0
      && new Date(slots[0].start_at).getTime() === wantStart
      && new Date(slots[slots.length - 1].end_at).getTime() === wantEnd;
    if (covered) {
      for (let i = 1; i < slots.length; i++) {
        if (new Date(slots[i].start_at).getTime() !== new Date(slots[i - 1].end_at).getTime()) {
          covered = false;
          break;
        }
      }
    }
    if (!covered) throw new BizError(3003, '开放时间之外，无法预约该时段');

    // -- 4. 占用判定：维护窗口 + 活跃预约 + 本人时间重叠 --
    const [maint] = await conn.query(
      'SELECT start_at, end_at FROM venue_maintenance WHERE venue_id = ? AND end_at > NOW()',
      [venue_id]
    );
    if (conflict.hitsMaintenance(start_at, end_at, maint)) {
      throw new BizError(3005, '该时段与场地维护窗口冲突');
    }

    const slotIds = slots.map((s) => s.id);
    const [occupied] = await conn.query(
      `SELECT bs.slot_id FROM booking_slots bs
       JOIN bookings b ON b.id = bs.booking_id
       WHERE bs.slot_id IN (?) AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN') FOR UPDATE`,
      [slotIds]
    );
    if (occupied.length) {
      const suggestions = await suggestAlternatives(venue_id, start_at, end_at, conn);
      throw new BizError(3004, '手慢了，该时段刚被约满（或正被他人锁定）', { suggestions });
    }

    const [mine] = await conn.query(
      `SELECT id FROM bookings
       WHERE user_id = ? AND status IN ('PENDING','CONFIRMED','CHECKED_IN')
         AND start_at < ? AND end_at > ?`,
      [user.id, end_at, start_at]
    );
    if (mine.length) throw new BizError(3006, '你在该时段已有进行中的预约');

    // -- 5. 落库：单 + 占用关系，同一事务原子提交 --
    const bookingNo = `ZY${Date.now()}${crypto.randomInt(1000, 9999)}`;
    const needApproval = !!v.need_approval;
    const status = needApproval ? 'PENDING' : 'CONFIRMED';
    const deadline = new Date(new Date(start_at).getTime() + config.rules.autoReleaseMin * 60000);
    const [ins] = await conn.query(
      `INSERT INTO bookings (booking_no, user_id, venue_id, start_at, end_at, status, source,
        need_approval, checkin_deadline)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [bookingNo, user.id, venue_id, start_at, end_at, status, source, needApproval ? 1 : 0, deadline]
    );
    const bookingId = ins.insertId;
    await conn.query(
      'INSERT INTO booking_slots (booking_id, slot_id) VALUES ?',
      [slotIds.map((id) => [bookingId, id])]
    );

    await conn.commit();
    return { id: bookingId, booking_no: bookingNo, status, checkin_deadline: fmt(deadline) };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** 冲突时的差异化引导：返回最近 3 个可约时段，把"拒绝"变成"下一步"。 */
async function suggestAlternatives(venueId, startAt, endAt, conn) {
  const durMs = new Date(endAt) - new Date(startAt);
  const searchFrom = new Date();
  // 预约窗口是「今天起 advanceDays 天（含今天）」，候选的右边界必须卡在最后一天 00:00，
  // 之前用 now + advanceDays*24h 会把第 6 天的时隙也推荐出来，点确认又报 3002 超出窗口。
  const searchTo = new Date(searchFrom.getFullYear(), searchFrom.getMonth(), searchFrom.getDate() + config.rules.advanceDays);
  const [cands] = await conn.query(
    // 同样按场地当前开放时段过滤，避免推荐出改了开放时间后遗留的越界旧时隙
    `SELECT s.id, s.start_at, s.end_at FROM slots s
     JOIN venues v ON v.id = s.venue_id
       AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
       AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
     WHERE s.venue_id = ? AND s.start_at >= ? AND s.start_at < ? AND s.status = 'open'
     ORDER BY s.start_at`,
    [venueId, fmt(searchFrom), fmt(searchTo)]
  );
  const [busy] = await conn.query(
    `SELECT bs.slot_id FROM booking_slots bs
     JOIN bookings b ON b.id = bs.booking_id
     JOIN slots s ON s.id = bs.slot_id
     WHERE s.venue_id = ? AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')`,
    [venueId]
  );
  const busySet = new Set(busy.map((r) => r.slot_id));
  const [maint] = await conn.query(
    'SELECT start_at, end_at FROM venue_maintenance WHERE venue_id = ?', [venueId]
  );
  const need = Math.max(1, Math.round(durMs / (config.rules.granularityMin * 60000)));
  const out = [];
  for (let i = 0; i + need <= cands.length && out.length < 3; i++) {
    const window = cands.slice(i, i + need);
    // 必须时间首尾连续：不能跨午休/打烊缺口甚至跨天把两段不相连的时隙拼成一条"可约"
    let contiguous = true;
    for (let k = 1; k < window.length; k++) {
      if (fmt(new Date(window[k].start_at)) !== fmt(new Date(window[k - 1].end_at))) {
        contiguous = false;
        break;
      }
    }
    if (!contiguous) continue;
    if (window.some((s) => busySet.has(s.id))) continue;
    if (window.some((s) => conflict.hitsMaintenance(s.start_at, s.end_at, maint))) continue;
    out.push({ start_at: window[0].start_at, end_at: window[need - 1].end_at });
    i += need - 1;
  }
  return out;
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

/** 扫码签到：验证日盐签到码 + 时间窗口 [start_at, checkin_deadline]。 */
async function checkIn(user, bookingId, code) {
  const [rows] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
  const b = rows[0];
  if (!b) throw new BizError(3008, '预约单不存在');
  if (b.user_id !== user.id) throw new BizError(3007, '只能操作自己的预约');
  if (b.status !== 'CONFIRMED') throw new BizError(3008, '当前状态不可签到');
  const now = new Date();
  if (now < new Date(b.start_at)) throw new BizError(3010, '未到签到时间，开场后才能签到');
  if (now > new Date(b.checkin_deadline)) throw new BizError(3010, '已超过签到时限，该单将被自动释放');
  const dateStr = String(b.start_at).slice(0, 10); // dateStrings 模式：直接取日期部分
  if (String(code || '').toUpperCase() !== dailyCheckinCode(b.venue_id, dateStr)) {
    throw new BizError(3009, '签到码不正确');
  }
  // 条件更新：并发/重复提交时只有一个请求能把 CONFIRMED 改成 CHECKED_IN
  const [upd] = await pool.query(
    "UPDATE bookings SET status = 'CHECKED_IN', checked_in_at = NOW() WHERE id = ? AND status = 'CONFIRMED'",
    [bookingId]
  );
  if (!upd.affectedRows) throw new BizError(3008, '当前状态不可签到');
  return { status: 'CHECKED_IN' };
}

module.exports = { createBooking, checkIn, dailyCheckinCode };
