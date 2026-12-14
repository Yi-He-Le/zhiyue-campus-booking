const api = require('../../utils/request');

Page({
  data: {
    bookings: [],   // 今日 CONFIRMED 单（可签到）
    code: '',       // 签到码（扫码或手输）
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

  onCode(e) {
    this.setData({ code: String(e.detail.value || '').trim().toUpperCase() });
  },

  /** 扫码：二维码内容就是当日场地签到码（管理端「签到码」弹窗里那张）。 */
  scanCode() {
    wx.scanCode({
      scanType: ['qrCode'],
      success: (res) => {
        const code = String(res.result || '').trim().toUpperCase().slice(0, 8);
        this.setData({ code });
        wx.showToast({ title: `已读到 ${code}`, icon: 'none' });
      },
      fail: () => wx.showToast({ title: '已取消扫码', icon: 'none' }),
    });
  },

  /**
   * 按单签到：必须显式指定 booking_id。
   * 原先取"第一条可签到的单"，多场地同时可签时会把 A 场的码
   * 打到 B 场的单上，服务端直接判「签到码不正确」。
   */
  async checkinOne(e) {
    const id = Number(e.currentTarget.dataset.id);
    const code = (this.data.code || '').trim();
    if (!code) {
      wx.showToast({ title: '请先扫二维码或输入签到码', icon: 'none' });
      return;
    }
    try {
      await api.post(`/api/bookings/${id}/checkin`, { code });
      wx.showToast({ title: '签到成功', icon: 'success' });
      // 差异化（作业三）：签到成功后引导上传现场照片，存对象存储、库里只留 URL
      wx.showModal({
        title: '上传现场照片',
        content: '拍一张现场照片帮助管理员核实使用情况（可选）',
        confirmText: '拍照上传',
        cancelText: '跳过',
        success: (r) => {
          if (r.confirm) this.pickAndUpload(id);
          else this.load();
        },
      });
    } catch (err) {
      wx.showModal({ title: '签到失败', content: err.message || '请核对签到码', showCancel: false });
    }
  },

  /** 选择图片并上传到对象存储（失败不阻塞签到本身）。 */
  pickAndUpload(bookingId) {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      success: (res) => {
        const filePath = res.tempFiles[0].tempFilePath;
        wx.showLoading({ title: '上传中' });
        api.upload('/api/uploads/checkin-photo', filePath, { booking_id: String(bookingId) }, 'photo')
          .then((d) => {
            wx.hideLoading();
            wx.showToast({ title: '照片已存档', icon: 'success' });
            console.log('checkin photo url =', d.photo_url);
            this.load();
          })
          .catch((e) => {
            wx.hideLoading();
            wx.showModal({ title: '照片上传失败', content: e.message || '可稍后在"我的预约"重试', showCancel: false });
            this.load();
          });
      },
      fail: () => this.load(),
    });
  },

  goMyBookings() {
    wx.switchTab({ url: '/pages/my-bookings/index' });
  },
});
