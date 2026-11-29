const { pool } = require('../db');
const credit = require('../services/credit');

/**
 * 未签到自动释放任务：每 60 秒扫描一次（规则卡 C-05：10 分钟）。
 * 为什么靠定时任务而不是管理员手工（PPT 闭环第 3 步原话）：
 * 释放必须无条件、幂等、可审计；手工操作会漏、会重复扣分。
 * 幂等保证：UPDATE 带 status 前置条件，重复执行命中 0 行。
 */
async function scanOnce() {
  // 1) CONFIRMED 且过签到截止 → 爽约 + 释放
  const [expired] = await pool.query(
    `SELECT id, booking_no, user_id FROM bookings
     WHERE status = 'CONFIRMED' AND checkin_deadline < NOW() LIMIT 50`
  );
  for (const b of expired) {
    await credit.markNoShow(b);
  }

  // 2) CHECKED_IN 且到点 → 正常完成 + 守约奖励（差异化：结束释放闭环）
  const [finished] = await pool.query(
    `SELECT id, booking_no, user_id FROM bookings
     WHERE status = 'CHECKED_IN' AND end_at <= NOW() LIMIT 50`
  );
  for (const b of finished) {
    await credit.rewardComplete(b);
    await pool.query(
      "INSERT INTO operation_logs (action, detail) VALUES ('auto_complete', ?)",
      [`预约 ${b.booking_no} 使用完毕，剩余时段已按规则处理`]
    );
  }

  // 3) PENDING 且已开场（审批未及）→ 自动取消，腾出时隙
  const [stale] = await pool.query(
    `SELECT id, booking_no FROM bookings
     WHERE status = 'PENDING' AND start_at < NOW() LIMIT 50`
  );
  for (const b of stale) {
    await pool.query(
      "UPDATE bookings SET status = 'CANCELLED', cancel_reason = '审批超时自动取消' WHERE id = ?",
      [b.id]
    );
    await pool.query(
      "INSERT INTO operation_logs (action, detail) VALUES ('auto_cancel_pending', ?)",
      [`预约 ${b.booking_no} 审批超时，自动取消`]
    );
  }
}

function start() {
  scanOnce().catch((e) => console.error('[job]', e.message));
  setInterval(() => scanOnce().catch((e) => console.error('[job]', e.message)), 60 * 1000);
  console.log('[job] 自动释放任务已启动（60s/次）');
}

module.exports = { start, scanOnce };
