const bcrypt = require('bcryptjs');
const { pool } = require('./db');
const config = require('./config');
const { ensureSlots } = require('./services/slots');
const jobs = require('./jobs/release');

/**
 * 演示账号播种：init.sql 不放用户（避免假哈希），统一在这里真实 bcrypt。
 * 幂等：ON DUPLICATE KEY UPDATE 只在账号缺失时插入。
 */
async function seedUsers() {
  const hash = bcrypt.hashSync('demo123', 10);
  const accounts = [
    ['2024030202034', '何佳乐', 'student'],
    ['2024000000011', '王老师', 'venue_admin'],
    ['2024000000022', '何佳乐', 'college_admin'],
    ['2024000000033', '同学甲', 'student'],
    ['2024000000044', '同学乙', 'student'],
  ];
  for (const [no, name, role] of accounts) {
    await pool.query(
      `INSERT INTO users (student_no, name, password_hash, role) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE role = VALUES(role), name = VALUES(name)`,
      [no, name, hash, role]
    );
  }
  console.log('[seed] 演示账号就绪（密码均为 demo123）');
}

async function main() {
  console.log(`[boot] 智约后端启动于端口 ${config.port}`);
  try {
    await ensureSlots();
    console.log('[boot] 未来 5 天时隙已就绪');
  } catch (e) {
    console.error('[boot] 时隙生成失败（数据库未初始化？）:', e.message);
    process.exit(1);
  }
  await seedUsers();
  jobs.start();

  const app = require('./app');
  app.listen(config.port, () => {
    console.log(`[api] http://localhost:${config.port}/api/health`);
  });
}

main().catch((e) => {
  console.error('[fatal]', e);
  process.exit(1);
});
