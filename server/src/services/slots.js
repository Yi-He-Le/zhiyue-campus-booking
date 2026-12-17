const { pool } = require('../db');
const config = require('../config');

/**
 * 时隙惰性生成：保证每个开放场地 [今天, 今天+4] 共 5 天、
 * 每日 08:00-22:00 按 30 分钟切片的时隙全部存在。
 * 依赖 uk_slot(venue_id, start_at) 唯一索引 + INSERT IGNORE 幂等，
 * 并发调用/重复执行都不会产生重复行。
 */
async function ensureSlots(now = new Date()) {
  const [venues] = await pool.query("SELECT id, open_from, open_to FROM venues WHERE status = 'open'");
  if (!venues.length) return 0;
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  const values = [];
  for (const v of venues) {
    const [fh, fm] = String(v.open_from).split(':').map(Number);
    const [th, tm] = String(v.open_to).split(':').map(Number);
    for (let d = 0; d < config.rules.advanceDays; d++) {
      const day = new Date(base.getTime() + d * 86400000);
      const start = new Date(day);
      start.setHours(fh, fm || 0, 0, 0);
      const close = new Date(day);
      close.setHours(th, tm || 0, 0, 0);
      const step = config.rules.granularityMin * 60000;
      // 必须整格落在打烊时间之内：如 22:10 打烊时不能再生成 22:00~22:30 这一格
      for (let t = start.getTime(); t + step <= close.getTime(); t += step) {
        const s = new Date(t);
        const e = new Date(t + config.rules.granularityMin * 60000);
        values.push([v.id, fmt(s), fmt(e)]);
      }
    }
  }
  if (!values.length) return 0;
  const [r] = await pool.query(
    'INSERT IGNORE INTO slots (venue_id, start_at, end_at) VALUES ?',
    [values]
  );
  return r.affectedRows;
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

module.exports = { ensureSlots };
