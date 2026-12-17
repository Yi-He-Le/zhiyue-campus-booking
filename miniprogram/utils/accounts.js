/**
 * 演示账号清单（仅演示环境使用）。
 * 注意：这里只放"入口信息"，不要再写死信用分/预约条数——
 * 那些会随业务变化，写死就会出现「账号卡片写 100、实际页面显示 90」的不一致。
 */
const ACCOUNTS = [
  {
    student_no: '2024000000022',
    password: 'demo123',
    name: '何佳乐',
    label: '主演示号',
    desc: '既有历史单也有进行中的单，适合演示完整闭环',
  },
  {
    student_no: '2024000000033',
    password: 'demo123',
    name: '同学甲',
    label: '第二演示号',
    desc: '带待审批、爽约与申诉等场景，适合演示审批与申诉',
  },
  {
    student_no: '2024000000044',
    password: 'demo123',
    name: '同学乙',
    label: '停权演示',
    desc: '爽约次数已达停权线，适合演示停权用户下单被拒',
  },
];

const KEY = 'demo_account_no';

/** 当前选中账号（默认主演示号）。 */
function current() {
  const no = wx.getStorageSync(KEY) || ACCOUNTS[0].student_no;
  return ACCOUNTS.find((a) => a.student_no === no) || ACCOUNTS[0];
}

function setCurrent(studentNo) {
  wx.setStorageSync(KEY, studentNo);
}

/** 带「当前」标记的列表，给账号切换面板用。 */
function list() {
  const cur = (wx.getStorageSync(KEY) || ACCOUNTS[0].student_no);
  return ACCOUNTS.map((a) => ({ ...a, active: a.student_no === cur }));
}

function defaultLogin() {
  const a = current();
  return { student_no: a.student_no, password: a.password };
}

module.exports = { ACCOUNTS, current, setCurrent, list, defaultLogin };
