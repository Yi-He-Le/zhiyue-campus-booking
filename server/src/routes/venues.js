const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired, roleRequired } = require('../middleware/auth');
const { ensureSlots } = require('../services/slots');
const bookingSvc = require('../services/booking');
const config = require('../config');

const router = express.Router();

/** 公开规则参数：小程序端展示「最长时长 / 粒度 / 签到时限」等文案时以此为准，参数扰动后文案同步变化。 */
router.get('/rules', authRequired, (req, res) => {
  ok(res, config.rules);
});

/** 本地日期（服务器时区 +08），用于签到码等「当日」语义，不能用 toISOString。 */
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 场地列表（开放状态、类型筛选）。
 *
 * date 参数（可选）让列表带上「该日还剩几个可约时段」：
 * 前端日期条切换时必须能看到列表真实变化，否则点了明天/后天页面毫无反馈。
 * 口径与 /venues/:id/slots 一致：slot.status=open + 不在维护窗口 + 未被活跃单占用。
 */
router.get('/venues', authRequired, async (req, res, next) => {
  try {
    const where = [];
    const whereParams = [];
    if (req.query.type) { where.push('v.type = ?'); whereParams.push(req.query.type); }

    const date = String(req.query.date || '').slice(0, 10);
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
    if (hasDate) await ensureSlots();

    const dayStart = hasDate ? `${date} 00:00:00` : null;
    const dateSel = hasDate
      ? `, (SELECT COUNT(*) FROM slots s
              WHERE s.venue_id = v.id
                AND s.start_at >= ? AND s.start_at < DATE_ADD(?, INTERVAL 1 DAY)
                AND s.start_at > NOW()
                AND s.status = 'open'
                AND v.status = 'open'
                AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
                AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
                AND NOT EXISTS (SELECT 1 FROM venue_maintenance m
                                 WHERE m.venue_id = v.id
                                   AND s.start_at < m.end_at AND s.end_at > m.start_at)) AS total_count,
           (SELECT COUNT(*) FROM slots s
              WHERE s.venue_id = v.id
                AND s.start_at >= ? AND s.start_at < DATE_ADD(?, INTERVAL 1 DAY)
                AND s.start_at > NOW()
                AND s.status = 'open'
                AND v.status = 'open'
                AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
                AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
                AND NOT EXISTS (SELECT 1 FROM booking_slots bs
                                  JOIN bookings b ON b.id = bs.booking_id
                                        AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
                                WHERE bs.slot_id = s.id)
                AND NOT EXISTS (SELECT 1 FROM venue_maintenance m
                                 WHERE m.venue_id = v.id
                                   AND s.start_at < m.end_at AND s.end_at > m.start_at)) AS free_count`
      : '';
    // 注意：上面的 total_count / free_count 都排除维护窗口，否则「已约 = total - free」会把维护时段误算成已约。
    // 占位符在 SQL 中是「先 SELECT 里的 dateSel，再 WHERE 里的 type」：
    // 所以参数也必须先放 4 个日期参数，再放类型参数，否则 mysql2 会把类型值当成日期比较直接报 500。
    const params = [];
    if (hasDate) params.push(dayStart, dayStart, dayStart, dayStart);
    params.push(...whereParams);

    // in_maintenance：当前时刻落在维护窗口内；next_maintenance：最近一次未来维护的开始时间。
    // 页面靠这两个字段区分「开放 / 维护中 / 已排维护」，否则登记完维护窗口列表上完全看不出来。
    const sql = `SELECT v.id, v.code, v.name, v.type, v.location, v.capacity, v.need_approval, v.status,
                        v.open_from, v.open_to, v.image_url,
                        EXISTS(SELECT 1 FROM venue_maintenance m
                                WHERE m.venue_id = v.id AND NOW() BETWEEN m.start_at AND m.end_at) AS in_maintenance,
                        (SELECT MIN(m.start_at) FROM venue_maintenance m
                          WHERE m.venue_id = v.id AND m.start_at > NOW()) AS next_maintenance
                        ${dateSel}
                   FROM venues v ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.code`;
    const [rows] = await pool.query(sql, params);
    // 保持数组响应（前端/后台都按数组消费），日期只在请求侧表达
    ok(res, rows);
  } catch (e) { next(e); }
});

/**
 * 空档查询（闭环第 1 步）：某场地某日的 30 分钟时隙 + 占用标记。
 * 必须排除维护窗口与已取消单之外仍占用的时隙——否则展示的是假空位。
 */
router.get('/venues/:id/slots', authRequired, async (req, res, next) => {
  try {
    const venueId = Number(req.params.id);
    const date = String(req.query.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BizError(1001, 'date 参数格式应为 YYYY-MM-DD');
    await ensureSlots();

    const nowTs = new Date();
    const [slots] = await pool.query(
      // 活跃占用改为按 slot 聚合后再 LEFT JOIN：
      // booking_slots 会保留已取消/已驳回的历史行，直接 JOIN bookings 再筛状态会让
      // 「取消后又被重约」的时隙出现两行（一行历史空值 + 一行活跃占用），空档页重复渲染同一格。
      `SELECT s.id, s.start_at, s.end_at, s.status, v.status AS venue_status,
              act.booking_id, act.booking_status, act.booking_user
       FROM slots s
       JOIN venues v ON v.id = s.venue_id
       LEFT JOIN (
         SELECT bs.slot_id, b.id AS booking_id, b.status AS booking_status, b.user_id AS booking_user
         FROM booking_slots bs JOIN bookings b ON b.id = bs.booking_id
         WHERE b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
       ) act ON act.slot_id = s.id
       WHERE s.venue_id = ? AND s.start_at >= ? AND s.start_at < DATE_ADD(? , INTERVAL 1 DAY)
         AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
         AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
       ORDER BY s.start_at`,
      [venueId, `${date} 00:00:00`, `${date} 00:00:00`]
    );
    const [maint] = await pool.query(
      'SELECT start_at, end_at, reason FROM venue_maintenance WHERE venue_id = ? AND end_at > NOW()',
      [venueId]
    );
    const data = slots.map((s) => {
      // 今天已经开始的时隙不可再约；以前只在提交时被后端拒绝，页面却还显示成可选
      const past = new Date(s.start_at) <= nowTs;
      return {
        id: s.id,
        start_at: s.start_at,
        end_at: s.end_at,
        past,
        open: s.status === 'open'
          && s.venue_status === 'open'
          && !past
          && !maint.some((m) => s.start_at < m.end_at && s.end_at > m.start_at)
          && !(s.booking_status),
        mine: s.booking_user === req.user.id,
      };
    });
    ok(res, { date, maintenance: maint, slots: data });
  } catch (e) { next(e); }
});

/** 当日签到码（管理员查看，用于打印/张贴现场二维码）。date 可选，默认服务器本地今天。 */
router.get('/venues/:id/checkin-code', authRequired, roleRequired('venue_admin', 'college_admin'),
  async (req, res, next) => {
    try {
      // 注意：不能用 toISOString()，那是 UTC 日期；东八区 0-8 点会算成前一天，签到码对不上。
      const q = String(req.query.date || '').slice(0, 10);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : localDate();
      ok(res, { code: bookingSvc.dailyCheckinCode(Number(req.params.id), date), date });
    } catch (e) { next(e); }
  });

module.exports = router;
