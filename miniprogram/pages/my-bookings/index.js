const api = require('../../utils/request');
const localImage = require('../../utils/local-image');

const pad = (n) => String(n).padStart(2, '0');

/**
 * 后端给的是 'YYYY-MM-DD HH:mm:ss'。iOS 端对 '-' 分隔的日期串解析不稳，
 * 统一换成 'YYYY/MM/DD HH:mm:ss' 再交给 Date（两段式替换，避免出现 '...T09:00:00'）。
 */
const toDate = (v) => {
  if (!v) return null;
  const s = String(v).replace('T', ' ').replace(/\.\d+Z?$/, '').replace(/-/g, '/').trim();
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * 预约时段文案：同一天省略结束侧日期（12-15 09:00 – 10:00），跨天两侧都带日期；
 * 当天/次日用「今天 / 明天」代替日期，读起来更自然。
 * 后端返回 'YYYY-MM-DD HH:mm:ss'，直接展示会重复日期且带秒，卡片一行放不下。
 */
function timeText(start, end) {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return '';
  const now = new Date();
  const dayDiff = Math.round(
    (new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000
  );
  const same = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const dayName = dayDiff === 0 ? '今天' : dayDiff === 1 ? '明天' : dayDiff === 2 ? '后天' : '';
  const datePart = dayName ? `${dayName} ` : `${pad(a.getMonth() + 1)}-${pad(a.getDate())} `;
  const left = `${datePart}${pad(a.getHours())}:${pad(a.getMinutes())}`;
  const right = same
    ? `${pad(b.getHours())}:${pad(b.getMinutes())}`
    : `${pad(b.getMonth() + 1)}-${pad(b.getDate())} ${pad(b.getHours())}:${pad(b.getMinutes())}`;
  return `${left} – ${right}`;
}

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
      { value: 'CHECKED_IN', label: '使用中' },
      { value: 'COMPLETED', label: '已完成' },
      { value: 'CANCELLED', label: '已取消' },
      { value: 'NO_SHOW', label: '爽约' },
      { value: 'REJECTED', label: '已驳回' },
    ],
    bookings: [],
    todaySignable: 0, // 今日可签到单数（已确认且未过签到截止）
    rules: { autoReleaseMin: 10 },
  },

  onShow() {
    this.getAppRules();
    this.load();
  },

  async getAppRules() {
    try {
      const r = await getApp().getRules();
      if (r) this.setData({ rules: r });
    } catch (e) { /* 默认值兜底 */ }
  },

  /** 今天 0 点字符串，用于判断"今天的单"。 */
  todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },

  async load() {
    try {
      const q = this.data.filter ? `?status=${this.data.filter}` : '';
      const rows = await api.get(`/api/bookings/mine${q}`);
      const now = Date.now();
      const today = this.todayStr();
      const list = rows.map((b) => {
        const start = toDate(b.start_at);
        const deadline = toDate(b.checkin_deadline);
        return {
          ...b,
          statusLabel: STATUS_LABEL[b.status],
          statusClass: STATUS_CLASS[b.status],
          timeText: timeText(b.start_at, b.end_at),
          // 已确认且未开场 → 可取消；已签到 → 可提前结束
          canCancel: ['CONFIRMED', 'PENDING'].includes(b.status) && (start || 0) > now,
          canCheckout: b.status === 'CHECKED_IN' && (toDate(b.end_at) || 0) > now,
          canAppeal: b.status === 'NO_SHOW',
          // 今天的已确认单且还没过签到截止 → 可去签到（签到页自己再判时间窗）
          canCheckin: b.status === 'CONFIRMED' && String(b.start_at).slice(0, 10) === today
            && !!deadline && now <= deadline.getTime(),
          // 签到照片：使用中可补传/重传；已存档的展示缩略图（对象存储 URL，点击看大图）
          canUploadPhoto: b.status === 'CHECKED_IN',
          photoUrl: b.checkin_photo_url || '',
          photoLocal: '', // 远程照片落本地缓存后的路径（真机不直接加载 http 图片）
        };
      });
      this.setData({
        bookings: list,
        todaySignable: list.filter((b) => b.canCheckin).length,
      });
      list.forEach((b, i) => {
        if (!b.photoUrl) return;
        localImage.resolve(b.photoUrl).then((path) => {
          if (!path) return;
          const cur = this.data.bookings[i];
          if (cur && cur.id === b.id) this.setData({ [`bookings[${i}].photoLocal`]: path });
        });
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  /** 跳签到页（扫码 / 手输签到码都在那一页）。 */
  goCheckin() {
    wx.navigateTo({ url: '/pages/check-in/index' });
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
      content: '结束使用后，剩余时段立即释放给他人，本次按守约加 2 信用分（满分 100 封顶）。',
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
