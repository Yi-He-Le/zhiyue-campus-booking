const api = require('../../utils/request');
const accounts = require('../../utils/accounts');

const pad = (n) => String(n).padStart(2, '0');
/** 统一用 '/' 分隔解析，避免 iOS 对 'YYYY-MM-DD HH:mm:ss' 解析不稳 */
const toDate = (v) => {
  if (!v) return null;
  const d = new Date(String(v).replace('T', ' ').replace(/\.\d+Z?$/, '').replace(/-/g, '/').trim());
  return Number.isNaN(d.getTime()) ? null : d;
};
/** 流水时间：12-13 16:00（列表里带秒太长） */
const shortTime = (v) => {
  const d = toDate(v);
  return d ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
};

Page({
  data: {
    credit: null,
    logs: [],
    suspended: false,
    suspendLeft: '',
    user: null,
    counts: { done: 0, active: 0 },
    accounts: [],
  },

  onShow() {
    const app = getApp();
    this.setData({ user: app.globalData.user || null, accounts: accounts.list() });
    this.load();
  },

  async load() {
    try {
      const c = await api.get('/api/credit/me');
      const until = toDate(c.suspended_until);
      const suspended = !!until && until > new Date();
      let suspendLeft = '';
      if (suspended) {
        const hours = Math.ceil((until - new Date()) / 3600000);
        suspendLeft = hours >= 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时` : `${hours} 小时`;
      }
      this.setData({
        credit: c,
        logs: (c.logs || []).map((x) => ({ ...x, timeText: shortTime(x.created_at) })),
        suspended,
        suspendLeft,
      });
      // 预约数量统计，用于「我的」页的头两格
      const list = await api.get('/api/bookings/mine');
      const counts = {
        done: list.filter((b) => b.status === 'COMPLETED').length,
        active: list.filter((b) => ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(b.status)).length,
        total: list.length,
      };
      this.setData({ counts });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  goBookings() {
    wx.switchTab({ url: '/pages/my-bookings/index' });
  },

  /** 切换演示账号：重新登录后重载当前页所有数据（信用分、流水、预约统计都会变）。 */
  switchAccount(e) {
    const no = e.currentTarget.dataset.no;
    const a = accounts.ACCOUNTS.find((x) => x.student_no === no);
    if (!a) return;
    if (a.active) {
      wx.showToast({ title: '当前已是该账号', icon: 'none' });
      return;
    }
    wx.showModal({
      title: `切换到${a.name}`,
      content: `${a.role_label}\n${a.desc}`,
      confirmText: '切换',
      success: async (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '登录中', mask: true });
        try {
          const res = await api.post('/api/auth/login', { student_no: a.student_no, password: a.password });
          getApp().setLogin(res.token, res.user);
          accounts.setCurrent(a.student_no);
          wx.hideLoading();
          this.setData({ user: res.user, accounts: accounts.list(), credit: null, logs: [] });
          await this.load();
          wx.showToast({ title: `已切换为${res.user.name}`, icon: 'success' });
        } catch (err) {
          wx.hideLoading();
          wx.showModal({ title: '切换失败', content: err.message || '请稍后重试', showCancel: false });
        }
      },
    });
  },

  goVenues() {
    wx.switchTab({ url: '/pages/slot-query/index' });
  },
});
