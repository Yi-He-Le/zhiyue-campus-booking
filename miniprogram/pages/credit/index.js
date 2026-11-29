const api = require('../../utils/request');

Page({
  data: {
    credit: null,
    suspended: false,
    suspendLeft: '',
  },

  onShow() {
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
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },
});
