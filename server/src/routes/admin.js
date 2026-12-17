const express = require('express');
const { pool, ok, BizError } = require('../db');
const { authRequired, roleRequired } = require('../middleware/auth');
const credit = require('../services/credit');
const config = require('../config');

const router = express.Router();
// 管理端路由：场地管理员 + 学院管理员（权限矩阵见需求说明书 C-08）
router.use(authRequired, roleRequired('venue_admin', 'college_admin'));

/** 服务器本地日期（东八区）：不能用 toISOString，那是 UTC 日期，0-8 点会差一天。 */
function localDayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** ---- 预约审批 ---- */
router.get('/admin/bookings', async (req, res, next) => {
  try {
    const status = req.query.status || 'PENDING';
    const [rows] = await pool.query(
      `SELECT b.*, v.name AS venue_name, u.name AS user_name, u.student_no
       FROM bookings b JOIN venues v ON v.id = b.venue_id JOIN users u ON u.id = b.user_id
       WHERE b.status = ? ORDER BY b.created_at DESC LIMIT 100`, [status]
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

router.post('/admin/bookings/:id/approve', async (req, res, next) => {
  try {
    const decision = req.body && req.body.decision;
    if (!['approve', 'reject'].includes(decision)) throw new BizError(1001, 'decision 应为 approve 或 reject');
    const [rows] = await pool.query('SELECT * FROM bookings WHERE id = ?', [Number(req.params.id)]);
    const b = rows[0];
    if (!b || b.status !== 'PENDING') throw new BizError(3008, '该单不在待审批状态');
    // 已开场的待审单不再审批：通过后签到窗口已过，会立刻被定时任务记爽约
    if (new Date(b.start_at) <= new Date()) throw new BizError(3008, '该单已开场，无法再审批');
    const newStatus = decision === 'approve' ? 'CONFIRMED' : 'REJECTED';
    // 条件更新防并发：与用户取消/定时任务取消/另一管理员重复点击同时发生时，只有一次生效
    const [upd] = await pool.query(
      "UPDATE bookings SET status = ?, cancel_reason = ? WHERE id = ? AND status = 'PENDING' AND start_at > NOW()",
      [newStatus, decision === 'reject' ? String((req.body.reason || '管理员驳回')).slice(0, 200) : null, b.id]
    );
    if (!upd.affectedRows) throw new BizError(3008, '该单已不在待审批状态，请刷新后重试');
    await pool.query(
      "INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'approve_booking',?)",
      [req.user.id, `${decision === 'approve' ? '通过' : '驳回'}预约 ${b.booking_no}`]
    );
    ok(res, null, decision === 'approve' ? '已通过' : '已驳回');
  } catch (e) { next(e); }
});

/** ---- 申诉处理 ---- */
router.get('/admin/appeals', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, b.booking_no, b.status AS booking_status, u.name AS user_name
       FROM appeals a JOIN bookings b ON b.id = a.booking_id JOIN users u ON u.id = a.user_id
       ORDER BY a.status = 'PENDING' DESC, a.created_at DESC LIMIT 100`
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

router.post('/admin/appeals/:id/handle', async (req, res, next) => {
  let conn;
  try {
    const decision = req.body && req.body.decision;
    if (!['approve', 'reject'].includes(decision)) throw new BizError(1001, 'decision 应为 approve 或 reject');
    conn = await pool.getConnection();
    await conn.beginTransaction();
    // 锁申诉行：重复点击/两个管理员同时处理时，后到者看到非 PENDING 直接拒绝，避免回滚加分执行两次
    const [[a]] = await conn.query('SELECT * FROM appeals WHERE id = ? FOR UPDATE', [Number(req.params.id)]);
    if (!a || a.status !== 'PENDING') throw new BizError(3008, '申诉不在待处理状态');
    if (decision === 'approve') {
      // 与申诉状态更新同一事务；内部会锁单并确认仍为 NO_SHOW，重复调用幂等
      await credit.revertNoShow({ id: a.booking_id }, conn);
    }
    await conn.query(
      'UPDATE appeals SET status = ?, reply = ?, handled_by = ?, handled_at = NOW() WHERE id = ? AND status = ?',
      [decision === 'approve' ? 'APPROVED' : 'REJECTED', String((req.body.reply || '')).slice(0, 500), req.user.id, a.id, 'PENDING']
    );
    await conn.query(
      "INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'handle_appeal',?)",
      [req.user.id, `${decision === 'approve' ? '通过' : '驳回'}申诉 #${a.id}`]
    );
    await conn.commit();
    ok(res, null, '已处理');
  } catch (e) {
    if (conn) { try { await conn.rollback(); } catch (_) { /* ignore */ } }
    next(e);
  } finally {
    if (conn) conn.release();
  }
});

/** ---- 场地与维护窗口 ---- */
router.post('/admin/venues', async (req, res, next) => {
  try {
    const { code, name, type, location, capacity, need_approval } = req.body || {};
    if (!code || !name || !type) throw new BizError(1001, '编号、名称、类型必填');
    if (!['seminar_room', 'study_seat', 'sport_court', 'piano_room'].includes(type)) {
      throw new BizError(1001, '场地类型不合法');
    }
    const [ins] = await pool.query(
      `INSERT INTO venues (code, name, type, location, capacity, need_approval) VALUES (?,?,?,?,?,?)`,
      [code, name, type, location || '', Number(capacity) || 1, need_approval ? 1 : 0]
    );
    ok(res, { id: ins.insertId });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return next(new BizError(1001, '场地编号已存在'));
    next(e);
  }
});

router.put('/admin/venues/:id/status', async (req, res, next) => {
  try {
    const status = req.body && req.body.status;
    if (!['open', 'closed'].includes(status)) throw new BizError(1001, 'status 应为 open 或 closed');
    await pool.query('UPDATE venues SET status = ? WHERE id = ?', [status, Number(req.params.id)]);
    ok(res, null, status === 'open' ? '已开放' : '已关闭');
  } catch (e) { next(e); }
});

router.post('/admin/venues/:id/maintenance', async (req, res, next) => {
  try {
    const { start_at, end_at, reason } = req.body || {};
    const re = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/;
    if (!start_at || !end_at || !re.test(String(start_at)) || !re.test(String(end_at))
        || new Date(String(end_at).replace(' ', 'T')) <= new Date(String(start_at).replace(' ', 'T'))) {
      throw new BizError(1001, '维护时间格式应为 YYYY-MM-DD HH:mm，且结束晚于开始');
    }
    const [vr] = await pool.query('SELECT id FROM venues WHERE id = ?', [Number(req.params.id)]);
    if (!vr.length) throw new BizError(2008, '场地不存在');
    await pool.query(
      'INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason) VALUES (?,?,?,?)',
      [Number(req.params.id), start_at, end_at, String(reason || '维护').slice(0, 200)]
    );
    await pool.query(
      "INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'add_maintenance',?)",
      [req.user.id, `场地 ${req.params.id} 维护 ${start_at} ~ ${end_at}`]
    );
    ok(res, null, '维护窗口已登记');
  } catch (e) { next(e); }
});

/** ---- 用户与角色 / 爽约名单 ---- */
router.get('/admin/users', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, student_no, name, role, credit_score, no_show_count, suspended_until, created_at FROM users ORDER BY student_no LIMIT 200'
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

router.post('/admin/users/:id/role', async (req, res, next) => {
  try {
    const role = req.body && req.body.role;
    if (!['student', 'venue_admin', 'college_admin'].includes(role)) throw new BizError(1001, '角色不合法');
    await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, Number(req.params.id)]);
    ok(res, null, '角色已更新');
  } catch (e) { next(e); }
});

router.get('/admin/no-shows', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT b.id, b.booking_no, b.start_at, b.end_at, b.status, u.name, u.student_no,
              u.no_show_count, u.suspended_until
       FROM bookings b JOIN users u ON u.id = b.user_id
       WHERE b.status = 'NO_SHOW' ORDER BY b.start_at DESC LIMIT 100`
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

router.post('/admin/users/:id/unsuspend', async (req, res, next) => {
  try {
    await pool.query('UPDATE users SET suspended_until = NULL WHERE id = ?', [Number(req.params.id)]);
    await pool.query("INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'unsuspend',?)", [req.user.id, `手动解除用户 ${req.params.id} 停权`]);
    ok(res, null, '已解除停权');
  } catch (e) { next(e); }
});

/** ---- 统计（闭环第 5 步：利用率 = 活跃占用分钟 / 开放分钟）---- */
router.get('/admin/stats/summary', async (req, res, next) => {
  try {
    const [[today]] = await pool.query(
      `SELECT COUNT(*) AS bookings_today FROM bookings WHERE DATE(created_at) = CURDATE()`
    );
    const [[active]] = await pool.query(
      `SELECT COUNT(*) AS active FROM bookings WHERE status IN ('PENDING','CONFIRMED','CHECKED_IN')`
    );
    const [[nos]] = await pool.query(`SELECT COUNT(*) AS no_shows FROM bookings WHERE status = 'NO_SHOW'`);
    const [[users]] = await pool.query(`SELECT COUNT(*) AS users FROM users`);
    const [[aiq]] = await pool.query(`SELECT COUNT(*) AS ai_queries FROM ai_queries`);
    ok(res, { ...today, ...active, ...nos, ...users, ...aiq });
  } catch (e) { next(e); }
});

router.get('/admin/stats/utilization', async (req, res, next) => {
  try {
    const date = (req.query.date ? String(req.query.date).slice(0, 10) : localDayStr());
    const [rows] = await pool.query(
      // 用 COUNT(DISTINCT s.id)：booking_slots 会保留历史取消单的占用行，
      // 同一时隙被取消后又被重约会有多条 booking_slots，普通 COUNT 会把分母重复放大。
      // 同时按场地开放时段过滤，与小程序空档查询口径一致（管理员改窄开放时段后旧时隙不再计入）。
      `SELECT v.id, v.name, v.type,
              COUNT(DISTINCT s.id) AS open_slots,
              COUNT(DISTINCT CASE WHEN b.status IN ('PENDING','CONFIRMED','CHECKED_IN','COMPLETED') THEN s.id END) AS used_slots
       FROM venues v
       LEFT JOIN slots s ON s.venue_id = v.id AND DATE(s.start_at) = ?
         AND s.status = 'open'
         AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
         AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
         AND NOT EXISTS (SELECT 1 FROM venue_maintenance m
                          WHERE m.venue_id = v.id AND s.start_at < m.end_at AND s.end_at > m.start_at)
       LEFT JOIN booking_slots bs ON bs.slot_id = s.id
       LEFT JOIN bookings b ON b.id = bs.booking_id
       GROUP BY v.id, v.name, v.type ORDER BY v.name`,
      [date]
    );
    ok(res, rows.map((r) => ({
      ...r,
      utilization_rate: r.open_slots ? Math.round((r.used_slots / r.open_slots) * 1000) / 10 : 0,
    })));
  } catch (e) { next(e); }
});

/** ---- 操作日志 ---- */
router.get('/admin/logs', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT o.*, u.name AS actor_name FROM operation_logs o
       LEFT JOIN users u ON u.id = o.actor_id ORDER BY o.created_at DESC LIMIT 200`
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

/** ---- 时段规则：场地开放时段 + 维护窗口（记录单 5.1 六参数的线上投影）---- */
router.get('/admin/rules', async (req, res, next) => {
  try {
    const [venues] = await pool.query(
      'SELECT id, code, name, type, open_from, open_to, status, capacity FROM venues ORDER BY id'
    );
    const [maints] = await pool.query(
      `SELECT m.id, m.venue_id, m.start_at, m.end_at, m.reason, v.name AS venue_name
       FROM venue_maintenance m JOIN venues v ON v.id = m.venue_id
       ORDER BY m.start_at DESC LIMIT 100`
    );
    ok(res, { venues, maintenances: maints, params: config.rules });
  } catch (e) { next(e); }
});

router.put('/admin/rules/venue/:id', async (req, res, next) => {
  try {
    const { open_from, open_to } = req.body || {};
    const re = /^\d{2}:\d{2}$/;
    if (!re.test(open_from || '') || !re.test(open_to || '')) throw new BizError(1001, '时间格式应为 HH:MM');
    if (open_to <= open_from) throw new BizError(1001, '关闭时间必须晚于开放时间');
    await pool.query('UPDATE venues SET open_from = ?, open_to = ? WHERE id = ?', [open_from, open_to, Number(req.params.id)]);
    await pool.query(
      "INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'update_rule',?)",
      [req.user.id, `场地 ${req.params.id} 开放时段 ${open_from}-${open_to}`]
    );
    ok(res, null, '开放时段已更新');
  } catch (e) { next(e); }
});

router.delete('/admin/rules/maintenance/:id', async (req, res, next) => {
  try {
    const [r] = await pool.query('DELETE FROM venue_maintenance WHERE id = ?', [Number(req.params.id)]);
    if (!r.affectedRows) throw new BizError(3008, '维护窗口不存在');
    await pool.query(
      "INSERT INTO operation_logs (actor_id, action, detail) VALUES (?,'del_maintenance',?)",
      [req.user.id, `取消维护窗口 #${req.params.id}`]
    );
    ok(res, null, '已取消该维护窗口');
  } catch (e) { next(e); }
});

/** ---- 信用流水（credit_logs）：谁、因为什么、加减多少分 ---- */
router.get('/admin/credit/logs', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.*, u.name AS user_name, u.student_no, u.credit_score
       FROM credit_logs c JOIN users u ON u.id = c.user_id
       ORDER BY c.created_at DESC LIMIT 200`
    );
    ok(res, rows);
  } catch (e) { next(e); }
});

/** ---- 仪表盘聚合：一次请求返回概览页需要的全部数据，减少首屏串行等待 ---- */
router.get('/admin/dashboard', async (req, res, next) => {
  try {
    const [[pending]] = await pool.query("SELECT COUNT(*) AS c FROM bookings WHERE status='PENDING'");
    const [[appealPending]] = await pool.query("SELECT COUNT(*) AS c FROM appeals WHERE status='PENDING'");
    const [[today]] = await pool.query('SELECT COUNT(*) AS c FROM bookings WHERE DATE(start_at) = CURDATE()');
    const [[active]] = await pool.query("SELECT COUNT(*) AS c FROM bookings WHERE status IN ('PENDING','CONFIRMED','CHECKED_IN')");
    const [[noshow]] = await pool.query("SELECT COUNT(*) AS c FROM bookings WHERE status='NO_SHOW'");
    const [[finished]] = await pool.query("SELECT COUNT(*) AS c FROM bookings WHERE status='COMPLETED'");
    const [[userCnt]] = await pool.query('SELECT COUNT(*) AS c FROM users');
    const [[venueCnt]] = await pool.query('SELECT COUNT(*) AS c FROM venues');
    const [[aiCnt]] = await pool.query('SELECT COUNT(*) AS c FROM ai_queries');

    const [trendRows] = await pool.query(
      `SELECT DATE(created_at) AS d, COUNT(*) AS c FROM bookings
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) GROUP BY DATE(created_at)`
    );
    const map = new Map(trendRows.map((r) => [String(r.d).slice(0, 10), Number(r.c)]));
    const trend = [];
    for (let i = 6; i >= 0; i -= 1) {
      const key = localDayStr(new Date(Date.now() - i * 86400000));
      trend.push({ date: key.slice(5), full: key, count: map.get(key) || 0 });
    }

    const [util] = await pool.query(
      `SELECT v.id, v.name, v.type,
              COUNT(DISTINCT s.id) AS open_slots,
              COUNT(DISTINCT CASE WHEN b.status IN ('PENDING','CONFIRMED','CHECKED_IN','COMPLETED') THEN s.id END) AS used_slots
       FROM venues v
       LEFT JOIN slots s ON s.venue_id = v.id AND DATE(s.start_at) = CURDATE()
         AND s.status = 'open'
         AND s.start_at >= TIMESTAMP(DATE(s.start_at), v.open_from)
         AND s.end_at <= TIMESTAMP(DATE(s.start_at), v.open_to)
         AND NOT EXISTS (SELECT 1 FROM venue_maintenance m
                          WHERE m.venue_id = v.id AND s.start_at < m.end_at AND s.end_at > m.start_at)
       LEFT JOIN booking_slots bs ON bs.slot_id = s.id
       LEFT JOIN bookings b ON b.id = bs.booking_id
       GROUP BY v.id, v.name, v.type ORDER BY v.name`
    );

    const [recent] = await pool.query(
      `SELECT o.action, o.detail, o.created_at, u.name AS actor_name
       FROM operation_logs o LEFT JOIN users u ON u.id = o.actor_id
       ORDER BY o.created_at DESC LIMIT 8`
    );

    const [todayList] = await pool.query(
      `SELECT b.booking_no, b.start_at, b.end_at, b.status, v.name AS venue_name, u.name AS user_name
       FROM bookings b JOIN venues v ON v.id = b.venue_id JOIN users u ON u.id = b.user_id
       WHERE DATE(b.start_at) = CURDATE() ORDER BY b.start_at LIMIT 8`
    );

    ok(res, {
      kpi: {
        pending: pending.c, appeal_pending: appealPending.c, today: today.c, active: active.c,
        no_show: noshow.c, completed: finished.c, users: userCnt.c, venues: venueCnt.c, ai: aiCnt.c,
      },
      trend,
      utilization: util.map((r) => ({
        ...r,
        rate: r.open_slots ? Math.round((r.used_slots / r.open_slots) * 1000) / 10 : 0,
      })),
      recent,
      today_list: todayList,
      // 前端展示利用率口径（切片粒度等）随参数扰动同步，不在页面写死 30 分钟
      params: config.rules,
    });
  } catch (e) { next(e); }
});

module.exports = router;
