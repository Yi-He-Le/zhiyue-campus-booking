/**
 * 演示数据补齐：让仪表盘在验收当天有真实起伏，而不是一排 0。
 * 幂等：所有记录 booking_no 以 SEED 开头，重跑先清理再插入。
 * 用法：node scripts/seed-today.js
 */
const { pool } = require('../src/db');

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
const at = (dayOffset, h, m = 0) => {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const d = new Date(base.getTime() + dayOffset * 86400000);
  d.setHours(h, m, 0, 0);
  return d;
};
const rnd = () => Math.random().toString(36).slice(2, 6).toUpperCase();

async function slotIdsOf(venueId, start, minutes) {
  const end = new Date(start.getTime() + minutes * 60000);
  const [rows] = await pool.query(
    'SELECT id FROM slots WHERE venue_id = ? AND start_at >= ? AND end_at <= ? ORDER BY start_at',
    [venueId, fmt(start), fmt(end)]
  );
  return rows.map((r) => r.id);
}

async function createBooking({ userId, venueId, start, minutes, status, needApproval, source = 'manual', checkedIn = null }) {
  const sids = await slotIdsOf(venueId, start, minutes);
  if (!sids.length) return null; // 该时段没有时隙（如超出开放区间），跳过
  const no = `SEED${Date.now().toString(36).toUpperCase()}${rnd()}`;
  const [r] = await pool.query(
    `INSERT INTO bookings (booking_no, user_id, venue_id, start_at, end_at, status, source,
                           need_approval, checkin_deadline, checked_in_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [no, userId, venueId, fmt(start), fmt(new Date(start.getTime() + minutes * 60000)),
      status, source, needApproval, fmt(new Date(start.getTime() + 10 * 60000)),
      checkedIn ? fmt(checkedIn) : null, fmt(new Date(Math.max(start.getTime() - 6 * 3600000, Date.now() - 7 * 86400000))) ]
  );
  await pool.query('INSERT INTO booking_slots (booking_id, slot_id) VALUES ?', [sids.map((s) => [r.insertId, s])]);
  return r.insertId;
}

async function main() {
  // 1) 清理上一次的 seed 数据
  const [old] = await pool.query("SELECT id FROM bookings WHERE booking_no LIKE 'SEED%'");
  if (old.length) {
    const ids = old.map((x) => x.id);
    await pool.query('DELETE FROM booking_slots WHERE booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM appeals WHERE booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM credit_logs WHERE booking_id IN (?)', [ids]);
    await pool.query('DELETE FROM bookings WHERE id IN (?)', [ids]);
    console.log(`[seed] 清理旧演示数据 ${ids.length} 条`);
  }

  const [users] = await pool.query('SELECT id, student_no, name, role FROM users ORDER BY id');
  const students = users.filter((u) => u.role === 'student');
  const main = students.find((u) => u.student_no === '2024030202034') || students[0];
  const pick = (i) => students[i % students.length];

  const [venues] = await pool.query('SELECT id, code, name FROM venues ORDER BY id');
  const V = Object.fromEntries(venues.map((v) => [v.code, v]));
  const sem = V['SEM-101'], stu = V['STU-201'], crt = V['CRT-A'];
  if (!sem || !stu || !crt) throw new Error('场地缺失，先跑 demo-data.sql');

  let n = 0;
  const put = async (arg) => { if (await createBooking(arg)) n += 1; };

  // 2) 今天：完整覆盖状态机（已完成 / 使用中 / 已确认 / 待审批 / 已取消）
  await put({ userId: main.id, venueId: sem.id, start: at(0, 9), minutes: 60, status: 'COMPLETED', needApproval: 0, checkedIn: at(0, 9, 3) });
  await put({ userId: pick(1).id, venueId: stu.id, start: at(0, 11), minutes: 60, status: 'COMPLETED', needApproval: 0, checkedIn: at(0, 11, 2) });
  await put({ userId: main.id, venueId: crt.id, start: at(0, 15), minutes: 60, status: 'CHECKED_IN', needApproval: 1, checkedIn: at(0, 15, 1) });
  await put({ userId: pick(2).id, venueId: sem.id, start: at(0, 17), minutes: 90, status: 'CONFIRMED', needApproval: 0 });
  await put({ userId: main.id, venueId: stu.id, start: at(0, 19), minutes: 60, status: 'CONFIRMED', needApproval: 0 });
  await put({ userId: pick(3).id, venueId: crt.id, start: at(0, 18), minutes: 60, status: 'PENDING', needApproval: 1 });
  await put({ userId: main.id, venueId: sem.id, start: at(0, 13), minutes: 30, status: 'CANCELLED', needApproval: 0 });

  // 3) 明后天：待审批与已确认各两条，让审批页有活可干
  await put({ userId: main.id, venueId: crt.id, start: at(1, 16), minutes: 60, status: 'PENDING', needApproval: 1 });
  await put({ userId: pick(1).id, venueId: sem.id, start: at(1, 10), minutes: 60, status: 'PENDING', needApproval: 0 });
  await put({ userId: pick(2).id, venueId: stu.id, start: at(1, 14), minutes: 120, status: 'CONFIRMED', needApproval: 0 });
  await put({ userId: main.id, venueId: sem.id, start: at(2, 9), minutes: 60, status: 'CONFIRMED', needApproval: 0 });

  // 4) 近 6 天历史：给趋势线制造起伏（2~5 单/天）
  const plan = [[1, 3], [2, 2], [3, 4], [4, 5], [5, 3], [6, 2]];
  const hours = [9, 10, 14, 15, 16, 19];
  for (const [offset, count] of plan) {
    for (let i = 0; i < count; i += 1) {
      const venue = [sem, stu, crt][i % 3];
      const status = i === count - 1 && count >= 4 ? 'NO_SHOW' : 'COMPLETED';
      const start = at(-offset, hours[i % hours.length]);
      await put({
        userId: pick(i + offset).id, venueId: venue.id, start, minutes: 60,
        status, needApproval: 0, checkedIn: status === 'COMPLETED' ? new Date(start.getTime() + 2 * 60000) : null,
      });
    }
  }

  const [[cnt]] = await pool.query("SELECT COUNT(*) AS c FROM bookings WHERE booking_no LIKE 'SEED%'");
  console.log(`[seed] 新增演示预约 ${cnt.c} 条`);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
