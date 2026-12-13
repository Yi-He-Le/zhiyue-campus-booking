const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired, roleRequired } = require('../middleware/auth');
const { ensureSlots } = require('../services/slots');
const bookingSvc = require('../services/booking');

const router = express.Router();

/** 场地列表（开放状态、类型筛选）。 */
router.get('/venues', authRequired, async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    if (req.query.type) { where.push('v.type = ?'); params.push(req.query.type); }
    // in_maintenance：当前时刻落在维护窗口内；next_maintenance：最近一次未来维护的开始时间。
    // 页面靠这两个字段区分「开放 / 维护中 / 已排维护」，否则登记完维护窗口列表上完全看不出来。
    const sql = `SELECT v.id, v.code, v.name, v.type, v.location, v.capacity, v.need_approval, v.status,
                        v.open_from, v.open_to, v.image_url,
                        EXISTS(SELECT 1 FROM venue_maintenance m
                                WHERE m.venue_id = v.id AND NOW() BETWEEN m.start_at AND m.end_at) AS in_maintenance,
                        (SELECT MIN(m.start_at) FROM venue_maintenance m
                          WHERE m.venue_id = v.id AND m.start_at > NOW()) AS next_maintenance
                   FROM venues v ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.code`;
    const [rows] = await pool.query(sql, params);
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

    const [slots] = await pool.query(
      `SELECT s.id, s.start_at, s.end_at, s.status,
              b.id AS booking_id, b.status AS booking_status, b.user_id AS booking_user
       FROM slots s
       LEFT JOIN booking_slots bs ON bs.slot_id = s.id
       LEFT JOIN bookings b ON b.id = bs.booking_id
             AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
       WHERE s.venue_id = ? AND s.start_at >= ? AND s.start_at < DATE_ADD(? , INTERVAL 1 DAY)
       ORDER BY s.start_at`,
      [venueId, `${date} 00:00:00`, `${date} 00:00:00`]
    );
    const [maint] = await pool.query(
      'SELECT start_at, end_at, reason FROM venue_maintenance WHERE venue_id = ? AND end_at > NOW()',
      [venueId]
    );
    const data = slots.map((s) => ({
      id: s.id,
      start_at: s.start_at,
      end_at: s.end_at,
      open: s.status === 'open'
        && !maint.some((m) => s.start_at < m.end_at && s.end_at > m.start_at)
        && !(s.booking_status),
      mine: s.booking_user === req.user.id,
    }));
    ok(res, { date, maintenance: maint, slots: data });
  } catch (e) { next(e); }
});

/** 今日签到码（管理员查看，用于打印/张贴现场二维码）。 */
router.get('/venues/:id/checkin-code', authRequired, roleRequired('venue_admin', 'college_admin'),
  async (req, res, next) => {
    try {
      const date = new Date().toISOString().slice(0, 10);
      ok(res, { code: bookingSvc.dailyCheckinCode(Number(req.params.id), date), date });
    } catch (e) { next(e); }
  });

module.exports = router;
