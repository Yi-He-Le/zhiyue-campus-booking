const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired } = require('../middleware/auth');
const bookingSvc = require('../services/booking');

const router = express.Router();
router.use(authRequired);

/**
 * 下单（闭环第 2 步）。并发安全在 service 层事务内完成；
 * 冲突时业务码 3004，data.suggestions 附最近 3 个可约时段（差异化引导）。
 */
router.post('/bookings', async (req, res, next) => {
  try {
    const { venue_id, start_at, end_at, source } = req.body || {};
    if (!venue_id || !start_at || !end_at) throw new BizError(1001, '缺少场地或时段参数');
    if (source && !['manual', 'ai'].includes(source)) throw new BizError(1001, 'source 取值不合法');
    const r = await bookingSvc.createBooking(req.user, {
      venue_id: Number(venue_id),
      start_at,
      end_at,
      source: source || 'manual',
    });
    ok(res, r, r.status === 'PENDING' ? '该场地需审批，已提交待审' : '预约成功');
  } catch (e) { next(e); }
});

/** 我的预约列表（状态筛选）。 */
router.get('/bookings/mine', async (req, res, next) => {
  try {
    const status = req.query.status;
    const sql = `SELECT b.*, v.name AS venue_name, v.location, v.code AS venue_code
                 FROM bookings b JOIN venues v ON v.id = b.venue_id
                 WHERE b.user_id = ? ${status ? 'AND b.status = ?' : ''}
                 ORDER BY b.start_at DESC LIMIT 100`;
    const [rows] = await pool.query(sql, status ? [req.user.id, status] : [req.user.id]);
    ok(res, rows);
  } catch (e) { next(e); }
});

/** 取消：未开场的 CONFIRMED/PENDING 可取消；已签到请走"提前结束"。 */
router.post('/bookings/:id/cancel', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM bookings WHERE id = ?', [Number(req.params.id)]);
    const b = rows[0];
    if (!b) throw new BizError(3008, '预约单不存在');
    if (b.user_id !== req.user.id) throw new BizError(3007, '只能操作自己的预约');
    if (!['CONFIRMED', 'PENDING'].includes(b.status)) {
      throw new BizError(3008, '当前状态不可取消（已签到请使用提前结束）');
    }
    // 已开场不能再取消：否则开场后不签到也能靠取消逃避爽约判定
    if (new Date(b.start_at) <= new Date()) {
      throw new BizError(3008, '预约已开场，不能再取消（未签到将按爽约处理）');
    }
    // 条件更新：与管理员审批/定时任务取消撞车时，只有状态仍符合且未开场才生效
    const [upd] = await pool.query(
      "UPDATE bookings SET status = 'CANCELLED', cancel_reason = ? WHERE id = ? AND status IN ('PENDING','CONFIRMED') AND start_at > NOW()",
      [String((req.body && req.body.reason) || '用户主动取消').slice(0, 200), b.id]
    );
    if (!upd.affectedRows) throw new BizError(3008, '当前状态不可取消（可能已开场或已被处理，请刷新）');
    ok(res, null, '已取消，时段已释放');
  } catch (e) { next(e); }
});

/**
 * 提前结束（差异化点：早退规则）。
 * 已签到后主动结束：本次按已用时段正常完成、信用 +2；
 * 剩余未开始的时段单据改小 end_at 立即释放给他人。
 */
router.post('/bookings/:id/checkout', async (req, res, next) => {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [Number(req.params.id)]);
    if (!b) throw new BizError(3008, '预约单不存在');
    if (b.user_id !== req.user.id) throw new BizError(3007, '只能操作自己的预约');
    if (b.status !== 'CHECKED_IN') throw new BizError(3008, '仅在签到后可提前结束');

    const now = new Date();
    // 状态条件更新防重复结算（并发重复点击/重复请求只算一次）
    const [upd] = await conn.query(
      "UPDATE bookings SET status = 'COMPLETED' WHERE id = ? AND status = 'CHECKED_IN'", [b.id]
    );
    if (!upd.affectedRows) throw new BizError(3008, '仅在签到后可提前结束');

    // 满 100 分制：与实际入账保持一致，超出上限按封顶 0 分入账并留痕
    const [[u]] = await conn.query('SELECT credit_score FROM users WHERE id = ? FOR UPDATE', [b.user_id]);
    const delta = Math.max(0, Math.min(2, 100 - u.credit_score));
    if (delta > 0) {
      await conn.query('UPDATE users SET credit_score = credit_score + ? WHERE id = ?', [delta, b.user_id]);
    }
    await conn.query(
      'INSERT INTO credit_logs (user_id, booking_id, delta, reason) VALUES (?,?,?,?)',
      [b.user_id, b.id, delta, delta > 0 ? '提前结束，按时使用' : '提前结束，按时使用（信用分已达上限）']
    );
    // 剩余未消费的时隙从本单剥离，立即回到可约池
    const nowStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`;
    const [r] = await conn.query(
      `DELETE bs FROM booking_slots bs JOIN slots s ON s.id = bs.slot_id
       WHERE bs.booking_id = ? AND s.start_at >= ?`,
      [b.id, nowStr]
    );
    await conn.query('UPDATE bookings SET end_at = LEAST(end_at, ?) WHERE id = ?', [nowStr, b.id]);
    await conn.commit();
    ok(res, { released_slots: r.affectedRows }, '已结束使用，剩余时段已释放');
  } catch (e) {
    if (conn) { try { await conn.rollback(); } catch (_) {} }
    next(e);
  } finally {
    if (conn) conn.release();
  }
});

/** 签到（闭环第 3 步）：扫码/手输当日场地签到码。 */
router.post('/bookings/:id/checkin', async (req, res, next) => {
  try {
    ok(res, await bookingSvc.checkIn(req.user, Number(req.params.id), req.body && req.body.code));
  } catch (e) { next(e); }
});

/** 对爽约单申诉。 */
router.post('/bookings/:id/appeal', async (req, res, next) => {
  let conn;
  try {
    const reason = String((req.body && req.body.reason) || '').trim();
    if (!reason) throw new BizError(1001, '申诉理由不能为空');
    conn = await pool.getConnection();
    await conn.beginTransaction();
    // 锁单后再查重并插入：避免连点两次提交出两条重复待处理申诉
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [Number(req.params.id)]);
    if (!b) throw new BizError(3008, '预约单不存在');
    if (b.user_id !== req.user.id) throw new BizError(3007, '只能操作自己的预约');
    if (b.status !== 'NO_SHOW') throw new BizError(3008, '仅爽约单可申诉');
    const [dup] = await conn.query(
      "SELECT id FROM appeals WHERE booking_id = ? AND status = 'PENDING'", [b.id]
    );
    if (dup.length) throw new BizError(3008, '该单已有待处理的申诉');
    const [ins] = await conn.query(
      "INSERT INTO appeals (booking_id, user_id, reason) VALUES (?,?,?)",
      [b.id, req.user.id, reason.slice(0, 500)]
    );
    await conn.commit();
    ok(res, { id: ins.insertId }, '申诉已提交，等待管理员处理');
  } catch (e) {
    if (conn) { try { await conn.rollback(); } catch (_) { /* ignore */ } }
    next(e);
  } finally {
    if (conn) conn.release();
  }
});

/** 我的申诉记录。 */
router.get('/appeals/mine', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, b.booking_no, v.name AS venue_name, b.start_at, b.end_at
       FROM appeals a JOIN bookings b ON b.id = a.booking_id JOIN venues v ON v.id = b.venue_id
       WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 50`,
      [req.user.id]
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

/** 信用主页：分数、爽约计数、停权状态、流水。 */
router.get('/credit/me', async (req, res, next) => {
  try {
    const [[u]] = await pool.query(
      'SELECT credit_score, no_show_count, suspended_until FROM users WHERE id = ?', [req.user.id]
    );
    const [logs] = await pool.query(
      'SELECT delta, reason, created_at FROM credit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.user.id]
    );
    ok(res, { ...u, logs });
  } catch (e) { next(e); }
});

module.exports = router;
