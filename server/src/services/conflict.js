/**
 * 冲突判定 —— 纯函数，无 IO，可单测（npm test）。
 *
 * 规则卡 C-03：相邻时段允许紧邻。判定用半开区间 [start, end)：
 *   两段时间重叠 ⇔ existing.start < newEnd AND existing.end > newStart
 *   （严格不等号）。相邻（如 10:00-11:00 与 11:00-12:00）两式取等，
 *   不成立 → 不冲突。
 *
 * 为什么禁用 BETWEEN：BETWEEN 是闭区间，相邻两段会被误判为冲突，
 * "允许紧邻"整组边界用例会全部翻转（详见 docs/ai-log.md 第 3 条）。
 */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(aEnd) > new Date(bStart);
}

/**
 * 请求时段合规性校验（纯校验，返回错误码或 null）。
 * C-01 粒度 30 分钟整除；C-02 最长 2.5 小时；C-04 窗口 5 天；不得约过去。
 */
function validateRange(startAt, endAt, rules, now = new Date()) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1001;
  if (e <= s) return 3003;
  const durMin = (e - s) / 60000;
  if (durMin % rules.granularityMin !== 0) return 3003;
  if (durMin > rules.maxHours * 60) return 3003;
  const maxTime = new Date(now.getTime() + (rules.advanceDays - 1) * 86400000);
  maxTime.setHours(23, 59, 59, 999);
  if (s < new Date(now.getTime() - 60000)) return 3003;
  if (s > maxTime) return 3002;
  return null;
}

/** 维护窗口冲突：任一维护段与请求段半开重叠即冲突。 */
function hitsMaintenance(startAt, endAt, maintenanceList) {
  return maintenanceList.some((m) => overlaps(startAt, endAt, m.start_at, m.end_at));
}

/**
 * 给定被占时隙集合与请求的时隙 id 集合，返回冲突的时隙。
 * 时隙本身即 30 分钟原子单元，占用判断等价于半开区间判定。
 */
function findConflicts(requestedSlotIds, occupiedSlotIds) {
  const occ = new Set(occupiedSlotIds);
  return requestedSlotIds.filter((id) => occ.has(id));
}

module.exports = { overlaps, validateRange, hitsMaintenance, findConflicts };
