const api = require('../../utils/request');

const STATUS_LABEL = {
  PENDING: '待审批', CONFIRMED: '已确认', CHECKED_IN: '使用中',
  COMPLETED: '已完成', CANCELLED: '已取消', REJECTED: '已驳回', NO_SHOW: '爽约',
};
const STATUS_CLASS = {
  PENDING: 'warn', CONFIRMED: 'ok', CHECKED_IN: 'ok',
  COMPLETED: '', CANCELLED: '', REJECTED: 'err', NO_SHOW: 'err',
};

Page({
  data: {
    filter: '',
    filters: [
      { value: '', label: '全部' },
      { value: 'PENDING', label: '待审批' },
      { value: 'CONFIRMED', label: '已确认' },
      { value: 'COMPLETED', label: '已完成' },
      { value: 'CANCELLED', label: '已取消' },
      { value: 'NO_SHOW', label: '爽约' },
    ],
    bookings: [],
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const q = this.data.filter ? `?status=${this.data.filter}` : '';
      const rows = await api.get(`/api/bookings/mine${q}`);
      const now = Date.now();
      this.setData({
        bookings: rows.map((b) => ({
          ...b,
          statusLabel: STATUS_LABEL[b.status],
          statusClass: STATUS_CLASS[b.status],
          // 已确认且未开场 → 可取消；已签到 → 可提前结束
          canCancel: ['CONFIRMED', 'PENDING'].includes(b.status) && new Date(b.start_at.replace(' ', 'T')).getTime() > now,
          canCheckout: b.status === 'CHECKED_IN' && new Date(b.end_at.replace(' ', 'T')).getTime() > now,
          canAppeal: b.status === 'NO_SHOW',
        })),
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  onFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.value }, () => this.load());
  },

  doCancel(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '取消预约',
      content: '确定取消这一单吗？时段将立即释放给其他同学。',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post(`/api/bookings/${id}/cancel`, { reason: '用户主动取消' });
          wx.showToast({ title: '已取消', icon: 'success' });
          this.load();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  doCheckout(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '提前结束',
      content: '结束使用后，剩余时段立即释放给他人，本次按守约记 +2 信用分。',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post(`/api/bookings/${id}/checkout`, {});
          wx.showToast({ title: '已结束使用', icon: 'success' });
          this.load();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  goAppeal(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/appeal/index?bookingId=${id}` });
  },
});
