/**
 * 演示账号清单（仅演示环境使用）。
 *
 * 为什么放在小程序里而不是后端接口返回：
 *   1) 后端不应该把密码吐给任何客户端，哪怕演示环境；
 *   2) 演示账号是"内置体验入口"，和 seed 数据一起固化，跟着代码走；
 *   3) 答辩时换账号不需要改后端、不需要重新发版。
 *
 * 正式版应删除本文件，改用 wx.login + code2session 换发 token。
 */
const ACCOUNTS = [
  {
    student_no: '2024000000022',
    password: 'demo123',
    name: '何佳乐',
    label: '主演示号',
    role_label: '学生 · 信用 100 · 31 条记录',
    desc: '既有历史单也有进行中的单，适合演示完整闭环',
  },
  {
    student_no: '2024000000033',
    password: 'demo123',
    name: '同学甲',
    label: '第二演示号',
    role_label: '学生 · 信用 94 · 待审批/爽约齐全',
    desc: '有一单待审批、一单爽约、一单使用中，适合演示审批与申诉',
  },
  {
    student_no: '2024000000044',
    password: 'demo123',
    name: '同学乙',
    label: '停权号',
    role_label: '学生 · 信用 80 · 停权中',
    desc: '爽约 2 次已停权，适合演示"停权用户下单被拒"',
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

/** 带「当前」标记的列表，直接给 actionSheet/页面用。 */
function list() {
  const cur = (wx.getStorageSync(KEY) || ACCOUNTS[0].student_no);
  return ACCOUNTS.map((a) => ({ ...a, active: a.student_no === cur }));
}

function defaultLogin() {
  const a = current();
  return { student_no: a.student_no, password: a.password };
}

module.exports = { ACCOUNTS, current, setCurrent, list, defaultLogin };
