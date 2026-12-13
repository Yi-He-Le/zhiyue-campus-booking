const api = require('../../utils/request');

Page({
  data: {
    credit: null,
    suspended: false,
    suspendLeft: '',
    user: null,
    counts: { done: 0, active: 0 },
  },

  onShow() {
    const app = getApp();
    this.setData({ user: app.globalData.user || null });
    this.load();
  },

  async load() {
    try {
      const c = await api.get('/api/credit/me');
      const suspended = !!c.suspended_until && new Date(c.suspended_until.replace(' ', 'T')) > new Date();
      let suspendLeft = '';
      if (suspended) {
        const hours = Math.ceil((new Date(c.suspended_until.replace(' ', 'T')) - new Date()) / 3600000);
        suspendLeft = hours >= 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时` : `${hours} 小时`;
      }
      this.setData({ credit: c, suspended, suspendLeft });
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

  goVenues() {
    wx.switchTab({ url: '/pages/slot-query/index' });
  },
});
