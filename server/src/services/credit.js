const { pool } = require('../db');

/**
 * 信用与爽约：所有扣分/奖励都写流水（credit_logs），结论可追溯。
 * 爽约 2 次（未消除计数）→ 停权 14 天（规则卡 C-06）。
 */
async function addCreditLog(conn, userId, bookingId, delta, reason) {
  await conn.query(
    'INSERT INTO credit_logs (user_id, booking_id, delta, reason) VALUES (?,?,?,?)',
    [userId, bookingId, delta, reason]
  );
}

/** 定时任务判定爽约：NO_SHOW 落定 + 扣分 + 计数 + 达标停权。 */
async function markNoShow(booking) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[u]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [booking.user_id]);
    const count = u.no_show_count + 1;
    let suspendedUntil = u.suspended_until;
    if (count >= 2) {
      suspendedUntil = new Date(Date.now() + 14 * 86400000);
    }
    await conn.query('UPDATE users SET no_show_count = ?, suspended_until = ?, credit_score = credit_score - 10 WHERE id = ?', [count, suspendedUntil, booking.user_id]);
    await conn.query("UPDATE bookings SET status = 'NO_SHOW' WHERE id = ?", [booking.id]);
    await addCreditLog(conn, booking.user_id, booking.id, -10, count >= 2 ? '超时未签到（爽约第 2 次，触发停权 14 天）' : '超时未签到');
    await conn.query(
      "INSERT INTO operation_logs (action, detail) VALUES ('auto_release', ?)",
      [`预约 ${booking.booking_no} 超时未签到，已自动释放并记爽约`]
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** 守约奖励：正常完成 +2 分（差异化：把"释放"闭环变成正向激励）。 */
async function rewardComplete(booking) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE bookings SET status = "COMPLETED" WHERE id = ?', [booking.id]);
    // 满 100 分制：奖励不突破上限（LEAST 封顶）
    await conn.query('UPDATE users SET credit_score = LEAST(credit_score + 2, 100) WHERE id = ?', [booking.user_id]);
    await addCreditLog(conn, booking.user_id, booking.id, 2, '按时使用完毕');
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** 申诉通过：回滚扣分、消除一次爽约计数；若因此不再达标则同步解除停权。 */
async function revertNoShow(booking) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[u]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [booking.user_id]);
    const count = Math.max(0, u.no_show_count - 1);
    const suspended = count < 2 ? null : u.suspended_until;
    // 满 100 分制：回滚加分同样封顶（且不低于 0）
    await conn.query('UPDATE users SET no_show_count = ?, suspended_until = ?, credit_score = GREATEST(0, LEAST(credit_score + 10, 100)) WHERE id = ?', [count, suspended, booking.user_id]);
    await conn.query("UPDATE bookings SET status = 'CANCELLED', cancel_reason = '申诉通过，原爽约判定撤销' WHERE id = ?", [booking.id]);
    await addCreditLog(conn, booking.user_id, booking.id, 10, '申诉通过，回滚爽约扣分');
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { addCreditLog, markNoShow, rewardComplete, revertNoShow };
