const api = require('../../utils/request');

Page({
  data: {
    bookings: [],   // 今日 CONFIRMED 单（可签到）
    timer: null,
    now: Date.now(),
  },

  onShow() {
    this.load();
  },

  onHide() {
    if (this.data.timer) clearInterval(this.data.timer);
  },

  onUnload() {
    if (this.data.timer) clearInterval(this.data.timer);
  },

  async load() {
    try {
      const all = await api.get('/api/bookings/mine?status=CONFIRMED');
      const now = new Date();
      const today = all
        .filter((b) => b.start_at.slice(0, 10) === this.todayStr())
        .map((b) => ({
          ...b,
          canCheckin: now >= new Date(b.start_at.replace(' ', 'T')) && now <= new Date(b.checkin_deadline.replace(' ', 'T')),
          remainSec: Math.max(0, Math.floor((new Date(b.checkin_deadline.replace(' ', 'T')) - now) / 1000)),
        }));
      this.setData({ bookings: today });
      if (this.data.timer) clearInterval(this.data.timer);
      const timer = setInterval(() => this.tick(), 1000);
      this.setData({ timer });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  tick() {
    const now = Date.now();
    const bookings = this.data.bookings.map((b) => {
      const dl = new Date(b.checkin_deadline.replace(' ', 'T')).getTime();
      const st = new Date(b.start_at.replace(' ', 'T')).getTime();
      return {
        ...b,
        canCheckin: now >= st && now <= dl,
        remainSec: Math.max(0, Math.floor((dl - now) / 1000)),
        remainLabel: `${String(Math.max(0, Math.floor((dl - now) / 60000))).padStart(2, '0')}:${String(Math.max(0, Math.floor(((dl - now) / 1000) % 60))).padStart(2, '0')}`,
      };
    });
    this.setData({ bookings, now });
  },

  /** 扫码签到：二维码内容即当日场地签到码（管理后台可查看）。 */
  scanCode() {
    wx.scanCode({
      success: (res) => this.doCheckin(res.result),
      fail: () => wx.showToast({ title: '已取消扫码', icon: 'none' }),
    });
  },

  manualInput(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '手动输入签到码',
      editable: true,
      placeholderText: '8 位签到码',
      success: (res) => {
        if (res.confirm && res.content) this.doCheckin(res.content.trim());
      },
    });
  },

  async doCheckin(code) {
    try {
      const target = this.data.bookings.find((b) => b.canCheckin);
      if (!target) {
        wx.showToast({ title: '当前没有可签到的预约', icon: 'none' });
        return;
      }
      await api.post(`/api/bookings/${target.id}/checkin`, { code });
      wx.showToast({ title: '签到成功', icon: 'success' });
      this.load();
    } catch (e) {
      wx.showModal({ title: '签到失败', content: e.message || '请核对签到码', showCancel: false });
    }
  },

  goMyBookings() {
    wx.navigateTo({ url: '/pages/my-bookings/index' });
  },
});
