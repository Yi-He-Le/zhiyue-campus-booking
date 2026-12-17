const { pool } = require('../db');
const config = require('../config');

/**
 * 信用与爽约：所有扣分/奖励都写流水（credit_logs），结论可追溯。
 * 爽约 2 次（未消除计数）→ 停权 14 天（规则卡 C-06）。
 *
 * 一致性约定（踩过的坑）：
 *   1) 每次改分都按「实际入账差额」写 delta，不再固定写 ±10/+2，避免满 100 封顶或触底 0 时
 *      流水与余额对不上（曾出现信用分 102、流水 +2 但实际不到账的问题）。
 *   2) 定时任务与用户操作（签到/提前结束）会并发碰同一张单：必须 SELECT ... FOR UPDATE 锁单，
 *      再校验状态是否仍是预期值，避免「用户刚签到、任务却记爽约」或「提前结束+到点自动完成重复加分」。
 */

async function addCreditLog(conn, userId, bookingId, delta, reason) {
  await conn.query(
    'INSERT INTO credit_logs (user_id, booking_id, delta, reason) VALUES (?,?,?,?)',
    [userId, bookingId, delta, reason]
  );
}

/** 定时任务判定爽约：NO_SHOW 落定 + 扣分 + 计数 + 达标停权。返回是否真正处理。 */
async function markNoShow(booking) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // 先锁单：用户在任务扫描后、落库前完成签到（CONFIRMED → CHECKED_IN）时，这里能看见新状态并跳过
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [booking.id]);
    if (!b || b.status !== 'CONFIRMED') {
      await conn.rollback();
      return false;
    }
    const [[u]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [b.user_id]);
    if (!u) {
      await conn.rollback();
      return false;
    }
    const count = u.no_show_count + 1;
    const limit = config.rules.noShowLimit;
    const suspendDays = config.rules.suspendDays;
    let suspendedUntil = u.suspended_until;
    if (count >= limit) {
      suspendedUntil = new Date(Date.now() + suspendDays * 86400000);
    }
    const before = Number(u.credit_score) || 0;
    const after = Math.max(0, before - 10);
    const delta = after - before; // 实际扣分：余额不足 10 分时不会把流水记成 -10
    await conn.query(
      'UPDATE users SET no_show_count = ?, suspended_until = ?, credit_score = ? WHERE id = ?',
      [count, suspendedUntil, after, b.user_id]
    );
    await conn.query("UPDATE bookings SET status = 'NO_SHOW' WHERE id = ? AND status = 'CONFIRMED'", [b.id]);
    await addCreditLog(
      conn, b.user_id, b.id, delta,
      count >= limit
        ? `超时未签到（爽约第 ${count} 次，触发停权 ${suspendDays} 天）`
        : (delta === 0 ? '超时未签到（信用分已为 0）' : '超时未签到')
    );
    await conn.query(
      "INSERT INTO operation_logs (action, detail) VALUES ('auto_release', ?)",
      [`预约 ${b.booking_no} 超时未签到，已自动释放并记爽约`]
    );
    await conn.commit();
    return true;
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/** 守约奖励：正常完成 +2 分（差异化：把"释放"闭环变成正向激励）。返回是否真正处理。 */
async function rewardComplete(booking) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // 先锁单：用户在任务扫描后、落库前点了「提前结束」时，状态已是 COMPLETED，这里跳过避免重复加分
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [booking.id]);
    if (!b || b.status !== 'CHECKED_IN') {
      await conn.rollback();
      return false;
    }
    const [[u]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [b.user_id]);
    const before = u ? (Number(u.credit_score) || 0) : 0;
    const after = Math.min(100, before + 2);
    const delta = Math.max(0, after - before);
    if (u) {
      await conn.query('UPDATE users SET credit_score = ? WHERE id = ?', [after, b.user_id]);
    }
    await conn.query("UPDATE bookings SET status = 'COMPLETED' WHERE id = ? AND status = 'CHECKED_IN'", [b.id]);
    await addCreditLog(
      conn, b.user_id, b.id, delta,
      delta > 0 ? '按时使用完毕' : '按时使用完毕（信用分已达上限）'
    );
    await conn.commit();
    return true;
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/**
 * 申诉通过：回滚扣分、消除一次爽约计数；若因此不再达标则同步解除停权。
 * 支持传入外部事务连接（管理员处理申诉时与申诉状态更新同一事务）；
 * 事务内重新锁单并确认仍是 NO_SHOW，重复调用不会二次加分。
 */
async function revertNoShow(booking, externalConn) {
  const run = async (conn) => {
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [booking.id]);
    if (!b || b.status !== 'NO_SHOW') return false;
    const [[u]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [b.user_id]);
    if (!u) return false;
    const count = Math.max(0, u.no_show_count - 1);
    const suspended = count < config.rules.noShowLimit ? null : u.suspended_until;
    const before = Number(u.credit_score) || 0;
    const after = Math.min(100, before + 10);
    const delta = Math.max(0, after - before); // 接近 100 时按实际入账记，不虚记 +10
    await conn.query(
      'UPDATE users SET no_show_count = ?, suspended_until = ?, credit_score = ? WHERE id = ?',
      [count, suspended, after, b.user_id]
    );
    await conn.query(
      "UPDATE bookings SET status = 'CANCELLED', cancel_reason = '申诉通过，原爽约判定撤销' WHERE id = ? AND status = 'NO_SHOW'",
      [b.id]
    );
    await addCreditLog(
      conn, b.user_id, b.id, delta,
      delta > 0 ? '申诉通过，回滚爽约扣分' : '申诉通过，回滚爽约扣分（信用分已达上限）'
    );
    return true;
  };

  if (externalConn) return run(externalConn);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await run(conn);
    await conn.commit();
    return r;
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { addCreditLog, markNoShow, rewardComplete, revertNoShow };
