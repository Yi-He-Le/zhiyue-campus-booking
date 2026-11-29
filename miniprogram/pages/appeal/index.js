const api = require('../../utils/request');

Page({
  data: {
    bookingId: 0,
    reason: '',
    submitting: false,
    history: [],
  },

  onLoad(q) {
    this.setData({ bookingId: Number(q.bookingId || 0) });
    this.loadHistory();
  },

  onReason(e) {
    this.setData({ reason: e.detail.value });
  },

  async loadHistory() {
    try {
      const rows = await api.get('/api/appeals/mine');
      this.setData({
        history: rows.map((a) => ({
          ...a,
          statusLabel: { PENDING: '处理中', APPROVED: '已通过', REJECTED: '已驳回' }[a.status],
          statusClass: { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'err' }[a.status],
        })),
      });
    } catch (e) { /* 静默：历史失败不影响提交 */ }
  },

  async submit() {
    if (!this.data.reason.trim()) {
      wx.showToast({ title: '请填写申诉理由', icon: 'none' });
      return;
    }
    if (!this.data.bookingId) {
      wx.showToast({ title: '缺少申诉对象，请从"我的预约"进入', icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    try {
      await api.post(`/api/bookings/${this.data.bookingId}/appeal`, { reason: this.data.reason });
      wx.showToast({ title: '申诉已提交', icon: 'success' });
      this.setData({ reason: '' });
      this.loadHistory();
    } catch (e) {
      wx.showModal({ title: '提交失败', content: e.message || '稍后再试', showCancel: false });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
