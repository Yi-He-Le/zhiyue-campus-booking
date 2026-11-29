/**
 * 并发压测（PPT 闭环第 2 步验收点：10/50 并发只成功 1 个）。
 * 前置：init.sql 已执行、后端已启动（npm run dev）、演示账号已播种。
 * 运行：npm run load
 * 场景：N 个不同学生同时抢同一场地同一时段，恰好 1 单成功、其余 3004。
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const N = Number(process.env.CONCURRENCY || 50);

async function login(no) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ student_no: no, password: 'demo123' }),
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error(`登录失败: ${j.message}`);
  return j.data.token;
}

async function main() {
  // 50 并发需要 50 个不同账号；不够则批量注册
  const tokens = [];
  for (let i = 1; i <= N; i++) {
    const no = `2024999${String(i).padStart(4, '0')}`;
    await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_no: no, name: `压测${i}`, password: 'demo123' }),
    }).catch(() => {});
    tokens.push(await login(no));
  }

  // 找一个未来第 2 天 10:00-11:00 的窗口
  const d = new Date(Date.now() + 86400000);
  const date = d.toISOString().slice(0, 10);
  const start = `${date} 10:00:00`;
  const end = `${date} 11:00:00`;

  console.log(`\n[load] ${N} 并发抢 ${start} ~ ${end} ...`);
  const results = await Promise.all(tokens.map((tk) =>
    fetch(`${BASE}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
      body: JSON.stringify({ venue_id: 1, start_at: start, end_at: end }),
    }).then((r) => r.json())
  ));

  const success = results.filter((r) => r.code === 0);
  const conflictRejected = results.filter((r) => r.code === 3004);
  console.log(`[load] 成功 ${success.length} 单 | 因并发冲突被拒 ${conflictRejected.length} 单`);
  results.filter((r) => r.code !== 0 && r.code !== 3004)
    .forEach((r) => console.log(`  [?] code=${r.code} ${r.message}`));

  if (success.length === 1) {
    console.log(`\n[load] 验收通过 ✓ —— ${N} 并发恰好 1 单成功`);
  } else {
    console.log(`\n[load] 验收失败 ✗ —— 期望恰好 1 单成功，实际 ${success.length}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
