/**
 * 冲突判定与合规校验单测（纯函数，无需数据库）。
 * 运行：npm test
 * 覆盖 PPT 强调的边界：相邻时段（允许紧邻）、交叉重叠、包含关系、
 * 粒度非整除、超长时段、越窗、过去时间。
 */
const assert = require('assert');
const { overlaps, validateRange, hitsMaintenance, findConflicts } = require('../src/services/conflict');
const config = require('../src/config');

let passed = 0;
function t(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const R = config.rules;

t('相邻时段（10:00-11:00 与 11:00-12:00）不冲突——允许紧邻', () => {
  assert.strictEqual(overlaps('2026-11-30 10:00', '2026-11-30 11:00', '2026-11-30 11:00', '2026-11-30 12:00'), false);
});

t('交叉重叠（10:00-11:00 与 10:30-11:30）冲突', () => {
  assert.strictEqual(overlaps('2026-11-30 10:00', '2026-11-30 11:00', '2026-11-30 10:30', '2026-11-30 11:30'), true);
});

t('包含关系（10:00-12:00 内含 10:30-11:00）冲突', () => {
  assert.strictEqual(overlaps('2026-11-30 10:00', '2026-11-30 12:00', '2026-11-30 10:30', '2026-11-30 11:00'), true);
});

t('零长度区间不冲突（end==start 退化为空集）', () => {
  assert.strictEqual(overlaps('2026-11-30 10:00', '2026-11-30 10:00', '2026-11-30 10:00', '2026-11-30 12:00'), false);
});

t('跨天重叠判定', () => {
  assert.strictEqual(overlaps('2026-11-30 21:00', '2026-12-01 02:00', '2026-12-01 01:00', '2026-12-01 03:00'), true);
});

t('粒度非 30 分钟整除 → 3003', () => {
  assert.strictEqual(validateRange('2026-11-30 10:00', '2026-11-30 10:40', R, new Date('2026-11-29 09:00')), 3003);
});

t('单次 3 小时 > 2.5 小时上限 → 3003', () => {
  assert.strictEqual(validateRange('2026-11-30 10:00', '2026-11-30 13:00', R, new Date('2026-11-29 09:00')), 3003);
});

t('恰好 2.5 小时（上限值）通过', () => {
  assert.strictEqual(validateRange('2026-11-30 10:00', '2026-11-30 12:30', R, new Date('2026-11-29 09:00')), null);
});

t('超出 5 天窗口 → 3002', () => {
  assert.strictEqual(validateRange('2026-12-06 10:00', '2026-12-06 10:30', R, new Date('2026-11-29 09:00')), 3002);
});

t('约过去时间 → 3003', () => {
  assert.strictEqual(validateRange('2026-11-28 10:00', '2026-11-28 10:30', R, new Date('2026-11-29 09:00')), 3003);
});

t('end <= start → 3003', () => {
  assert.strictEqual(validateRange('2026-11-30 11:00', '2026-11-30 10:00', R, new Date('2026-11-29 09:00')), 3003);
});

t('维护窗口命中（时段与维护段重叠）', () => {
  assert.strictEqual(hitsMaintenance('2026-11-30 10:00', '2026-11-30 11:00',
    [{ start_at: '2026-11-30 09:00', end_at: '2026-11-30 10:30' }]), true);
});

t('维护窗口不命中（相邻也不算）', () => {
  assert.strictEqual(hitsMaintenance('2026-11-30 10:00', '2026-11-30 11:00',
    [{ start_at: '2026-11-30 08:00', end_at: '2026-11-30 10:00' }]), false);
});

t('时隙占用查找', () => {
  assert.deepStrictEqual(findConflicts([1, 2, 3], [3, 9]), [3]);
});

console.log(`\n共 ${passed} 条用例全部通过 ✓`);
