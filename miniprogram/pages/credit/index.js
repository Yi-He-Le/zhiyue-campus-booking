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
    counts: { done: 0, active: 0, total: 0 },
    accounts: [],
    loadError: '',
    pickerShow: false,
    rules: { noShowLimit: 2, suspendDays: 14, creditFloor: 60 },
  },

  onShow() {
    this.refresh();
  },

  /** 进页先确保有登录态，再拉数据；直接切到本页（没经过「找空档」）也能自愈。 */
  async refresh() {
    const app = getApp();
    this.setData({ user: app.globalData.user || null, accounts: accounts.list(), loadError: '' });
    try {
      const user = await app.ensureLogin();
      if (user) this.setData({ user });
      // 同步最新信用分/账号信息，保证与「找空档」头部一致
      const fresh = await app.refreshUser();
      this.setData({ user: fresh });
      try {
        const r = await app.getRules();
        if (r) this.setData({ rules: r });
      } catch (e) { /* 默认值兜底 */ }
    } catch (e) {
      this.setData({ credit: null, loadError: e.message || '登录失败，请检查网络后重试' });
      wx.showToast({ title: e.message || '登录失败', icon: 'none' });
      return;
    }
    await this.load();
  },

  retry() {
    this.refresh();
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
      this.setData({ loadError: e.message || '加载失败，请稍后重试' });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  goBookings() {
    wx.switchTab({ url: '/pages/my-bookings/index' });
  },

  /** 打开底部账号切换面板（与其他 App 的切换账号交互一致，不再把三个账号平铺在页面里）。 */
  openPicker() {
    this.setData({ pickerShow: true });
  },

  closePicker() {
    this.setData({ pickerShow: false });
  },

  /** 面板内已完成登录切换：整页重载（信用分、流水、预约统计都会变）。 */
  onSwitched() {
    this.setData({ credit: null, logs: [], counts: { done: 0, active: 0, total: 0 } });
    this.refresh();
  },

  goVenues() {
    wx.switchTab({ url: '/pages/slot-query/index' });
  },
});
