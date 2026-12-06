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
          // 签到照片：使用中可补传/重传；已存档的展示缩略图（对象存储 URL，点击看大图）
          canUploadPhoto: b.status === 'CHECKED_IN',
          photoUrl: b.checkin_photo_url || '',
        })),
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  /** 上传/补传签到照片（对象存储，库中只留 URL）。 */
  uploadPhoto(e) {
    const id = e.currentTarget.dataset.id;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      success: (res) => {
        const filePath = res.tempFiles[0].tempFilePath;
        wx.showLoading({ title: '上传中' });
        api.upload('/api/uploads/checkin-photo', filePath, { booking_id: String(id) }, 'photo')
          .then(() => {
            wx.hideLoading();
            wx.showToast({ title: '照片已存档', icon: 'success' });
            this.load();
          })
          .catch((err) => {
            wx.hideLoading();
            wx.showToast({ title: err.message || '上传失败', icon: 'none' });
          });
      },
    });
  },

  /** 预览已存档的签到照片大图。 */
  previewPhoto(e) {
    const url = e.currentTarget.dataset.url;
    if (url) wx.previewImage({ urls: [url] });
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
