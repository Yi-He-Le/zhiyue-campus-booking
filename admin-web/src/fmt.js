/**
 * 前端展示层格式化工具。
 * 后端返回的 DATETIME 经 mysql2 序列化后可能是 ISO 字符串（带 T / Z）也可能是 'YYYY-MM-DD HH:mm:ss'，
 * 这里统一兼容两种形态，避免各页面各写一份导致显示不一致。
 */

function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  const s = String(v).replace('T', ' ').replace('Z', '').trim();
  const d = new Date(s.replace(/-/g, '/'));
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad = (n) => String(n).padStart(2, '0');

/** 2026-12-13 14:05 */
export function fmtDT(v) {
  const d = toDate(v);
  if (!d) return '—';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 12-13 14:05（表格内省位） */
export function fmtShort(v) {
  const d = toDate(v);
  if (!d) return '—';
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 2026-12-13 */
export function fmtDay(v) {
  const d = toDate(v);
  if (!d) return '—';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 09:00 */
export function fmtHM(v) {
  const d = toDate(v);
  if (!d) return '—';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 相对时间：刚刚 / 12 分钟前 / 3 小时前 / 2 天前 */
export function fmtAgo(v) {
  const d = toDate(v);
  if (!d) return '—';
  const diff = Date.now() - d.getTime();
  if (diff < 0) return fmtShort(v);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const day = Math.floor(h / 24);
  if (day < 30) return `${day} 天前`;
  return fmtDay(v);
}

/** 计算时长（小时，一位小数）：09:00 → 10:30 = 1.5 小时 */
export function durationHour(start, end) {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return '—';
  const h = (b.getTime() - a.getTime()) / 3600000;
  return `${Number(h.toFixed(1))} 小时`;
}

/**
 * 时段区间：同一天省略结束侧的日期（12-10 15:00 → 16:00），跨天则两侧都带日期。
 * 表格里两个完整时间并排必然换行，这样能把一行压到 ~150px。
 */
export function fmtRange(start, end) {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return '—';
  const sameDay = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const left = `${pad(a.getMonth() + 1)}-${pad(a.getDate())} ${pad(a.getHours())}:${pad(a.getMinutes())}`;
  const right = sameDay
    ? `${pad(b.getHours())}:${pad(b.getMinutes())}`
    : `${pad(b.getMonth() + 1)}-${pad(b.getDate())} ${pad(b.getHours())}:${pad(b.getMinutes())}`;
  return `${left} → ${right}`;
}

/** 是否已过期（end_at 早于当前时刻） */
export function isPast(v) {
  const d = toDate(v);
  return !!d && d.getTime() < Date.now();
}

/** 预约状态展示：文案 + el-tag 类型 */
export const BOOKING_STATUS = {
  PENDING: { text: '待审批', type: 'warning' },
  CONFIRMED: { text: '已确认', type: 'primary' },
  CHECKED_IN: { text: '进行中', type: 'success' },
  COMPLETED: { text: '已完成', type: 'info' },
  CANCELLED: { text: '已取消', type: 'info' },
  REJECTED: { text: '已驳回', type: 'danger' },
  NO_SHOW: { text: '爽约', type: 'danger' },
};

export const bookingStatus = (s) => BOOKING_STATUS[s] || { text: s || '—', type: 'info' };

/** 用户角色展示 */
export const ROLE_LABEL = {
  student: '学生',
  venue_admin: '场地管理员',
  college_admin: '学院管理员',
};

/** 场地类型展示（对应 venues.type 枚举） */
export const TYPE_LABEL = {
  seminar_room: '研讨室',
  study_seat: '自习位',
  sport_court: '球场',
  piano_room: '琴房',
};

export const typeLabel = (t) => TYPE_LABEL[t] || t || '—';
