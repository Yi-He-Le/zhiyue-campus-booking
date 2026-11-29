/**
 * 端到端生命周期验收（答辩演示脚本）。
 * 前置：init.sql 已执行、后端已启动、演示账号已播种。
 * 运行：node test/e2e.js
 *
 * 覆盖闭环五步（PPT 第 11 页）：
 *   查空档 → 提交预约（并发已由 load.js 单测）→ 到店签到
 *   → 超时未签到自动释放（定时任务）→ 信用结算（爽约停权 + 申诉回滚）
 */
const { pool } = require('../src/db');
const { dailyCheckinCode } = require('../src/services/booking');

const BASE = 'http://localhost:3000';
let passed = 0;
let failed = 0;

function ok(name) { passed++; console.log(`  ✓ ${name}`); }
function bad(name, detail) { failed++; console.log(`  ✗ ${name} —— ${detail}`); }

async function api(method, url, body, token) {
  const r = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, label) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(3000);
  }
  bad(label, `等待超时 ${timeoutMs}ms`);
  return false;
}

async function main() {
  console.log('\n[e2e] 端到端生命周期验收开始');

  // 0. 登录
  const s = await api('POST', '/api/auth/login', { student_no: '2024030202034', password: 'demo123' });
  const a = await api('POST', '/api/auth/login', { student_no: '2024000000011', password: 'demo123' });
  if (s.code === 0 && a.code === 0) ok('学生/场地管理员登录'); else bad('登录', s.message || a.message);
  const st = s.data.token, at = a.data.token;

  // 1. 查空档
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const slotsRes = await api('GET', `/api/venues/4/slots?date=${tomorrow}`, null, st);
  const free = slotsRes.data.slots.filter((x) => x.open);
  if (slotsRes.code === 0 && free.length > 0) ok(`空档查询（${tomorrow} 自习区 ${free.length} 个可用时隙）`);
  else bad('空档查询', JSON.stringify(slotsRes));

  // 2. 提交预约（明天 10:00-10:30）
  const b1 = await api('POST', '/api/bookings', {
    venue_id: 4, start_at: `${tomorrow} 10:00:00`, end_at: `${tomorrow} 10:30:00`,
  }, st);
  if (b1.code === 0) ok('提交预约成功（CONFIRMED）'); else bad('提交预约', b1.message);

  // 3. 到店签到：把该单时间窗挪到"已开场"，验证真实签到接口
  const now = new Date(Date.now() - 30000); // 开场 30 秒
  const pad = (n) => String(n).padStart(2, '0');
  const nowStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:00`;
  const dl = new Date(now.getTime() + 9 * 60000);
  const dlStr = `${dl.getFullYear()}-${pad(dl.getMonth() + 1)}-${pad(dl.getDate())} ${pad(dl.getHours())}:${pad(dl.getMinutes())}:00`;
  await pool.query('UPDATE bookings SET start_at = ?, checkin_deadline = ? WHERE id = ?', [nowStr, dlStr, b1.data.id]);
  const code = dailyCheckinCode(4, nowStr.slice(0, 10));
  const wrong = await api('POST', `/api/bookings/${b1.data.id}/checkin`, { code: 'WRONGCOD' }, st);
  if (wrong.code === 3009) ok('错误签到码被拒（3009）'); else bad('错误签到码', wrong.message);
  const right = await api('POST', `/api/bookings/${b1.data.id}/checkin`, { code }, st);
  if (right.code === 0) ok('正确签到码签到成功（CHECKED_IN）'); else bad('签到', right.message);

  // 3.5 提前结束（早退释放剩余时段）
  const co = await api('POST', `/api/bookings/${b1.data.id}/checkout`, {}, st);
  if (co.code === 0) ok('提前结束成功，剩余时段已释放'); else bad('提前结束', co.message);

  // 4. 爽约链路：制造一张"超时未签"的单（前置计数=1，扫描后应达 2 → 停权）
  const b2 = await api('POST', '/api/bookings', {
    venue_id: 5, start_at: `${tomorrow} 12:00:00`, end_at: `${tomorrow} 12:30:00`,
  }, st);
  if (b2.code === 0) ok('第二单提交成功（用于爽约链路）'); else bad('第二单', b2.message);
  await pool.query(
    `UPDATE bookings SET start_at = ?, checkin_deadline = ? WHERE id = ?`,
    [nowStr, new Date(Date.now() - 60000).toISOString().slice(0, 19).replace('T', ' '), b2.data.id]
  );
  await pool.query(`UPDATE users SET no_show_count = 1, suspended_until = NULL WHERE student_no = '2024030202034'`);
  console.log('  … 等待定时任务扫描（≤70s）');
  const released = await waitFor(async () => {
    const [[row]] = await pool.query('SELECT status FROM bookings WHERE id = ?', [b2.data.id]);
    return row.status === 'NO_SHOW';
  }, 70000, '定时任务自动释放');
  if (released) ok('超时未签到 → 定时任务自动置为爽约（闭环第 3 步验收点）');

  const [[me]] = await pool.query(`SELECT no_show_count, suspended_until, credit_score FROM users WHERE student_no = '2024030202034'`);
  if (me.no_show_count === 2 && me.suspended_until) ok(`累计 2 次爽约 → 自动停权 14 天（信用分 ${me.credit_score}）`);
  else bad('停权判定', JSON.stringify(me));

  // 5. 停权用户下单被拒（闭环第 5 步验收点）
  const blocked = await api('POST', '/api/bookings', {
    venue_id: 4, start_at: `${tomorrow} 14:00:00`, end_at: `${tomorrow} 14:30:00`,
  }, st);
  if (blocked.code === 2002) ok('停权用户下单被拒（2002）'); else bad('停权拦截', JSON.stringify(blocked));

  // 6. 申诉 → 通过 → 回滚
  const ap = await api('POST', `/api/bookings/${b2.data.id}/appeal`, { reason: '现场二维码被覆盖，扫码失败' }, st);
  if (ap.code === 0) ok('爽约申诉提交成功'); else bad('申诉提交', ap.message);
  const handled = await api('POST', `/api/admin/appeals/${ap.data.id}/handle`, { decision: 'approve', reply: '核实属实' }, at);
  if (handled.code === 0) ok('管理员通过申诉');
  else bad('申诉处理', handled.message);
  const [[me2]] = await pool.query(`SELECT no_show_count, suspended_until, credit_score FROM users WHERE student_no = '2024030202034'`);
  if (me2.no_show_count === 1 && !me2.suspended_until) ok('申诉通过：爽约计数回滚、停权解除');
  else bad('申诉回滚', JSON.stringify(me2));

  // 7. 统计接口
  const stats = await api('GET', '/api/admin/stats/summary', null, at);
  if (stats.code === 0 && typeof stats.data.bookings_today === 'number') ok('统计接口正常（admin/stats/summary）');
  else bad('统计', JSON.stringify(stats));

  // 清理演示数据（保持可重复执行）
  await pool.query(`DELETE FROM appeals WHERE booking_id IN (?,?)`, [b1.data.id, b2.data.id]);
  await pool.query(`DELETE FROM booking_slots WHERE booking_id IN (?,?)`, [b1.data.id, b2.data.id]);
  await pool.query(`DELETE FROM credit_logs WHERE booking_id IN (?,?)`, [b1.data.id, b2.data.id]);
  await pool.query(`DELETE FROM bookings WHERE id IN (?,?)`, [b1.data.id, b2.data.id]);
  await pool.query(`UPDATE users SET no_show_count = 0, suspended_until = NULL WHERE student_no = '2024030202034'`);

  console.log(`\n[e2e] 完成：${passed} 通过 / ${failed} 失败`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
