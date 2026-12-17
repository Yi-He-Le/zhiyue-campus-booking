const api = require('../../utils/request');

/** 统一清洗签到码：只保留字母数字并转大写，最多 8 位（防止粘贴带空格/换行/整段文字）。 */
const normalize = (v) => String(v || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
const fmtRemain = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

Page({
  data: {
    bookings: [],   // 今日 CONFIRMED 单（可签到）
    signable: [],   // 当前时间窗内可签到的单（开场 ≤ 现在 ≤ 截止）
    code: '',       // 签到码（扫码/粘贴/手输）
    timer: null,
    now: Date.now(),
    rules: { autoReleaseMin: 10 },
  },

  onShow() {
    this.loadRules();
    this.load();
  },

  async loadRules() {
    try {
      const r = await getApp().getRules();
      if (r) this.setData({ rules: r });
    } catch (e) { /* 默认值兜底 */ }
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
        .map((b) => this.decorate(b, now));
      this.setData({ bookings: today, signable: today.filter((b) => b.canCheckin) });
      if (this.data.timer) clearInterval(this.data.timer);
      const timer = setInterval(() => this.tick(), 1000);
      this.setData({ timer });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  decorate(b, now) {
    const st = new Date(b.start_at.replace(' ', 'T')).getTime();
    const dl = new Date(b.checkin_deadline.replace(' ', 'T')).getTime();
    const nowMs = now.getTime();
    const canCheckin = nowMs >= st && nowMs <= dl;
    // 时间窗分三段，倒计时必须按阶段显示对应目标：
    //   开场前 → 距开场还有多久（以前误把“距截止”显示成“签到倒计时”，看起来像还要等很久才能签）
    //   开场后 10 分钟内 → 距签到截止还剩多久
    //   超时 → 不显示倒计时
    let state = 'expired';
    let countLabel = '';
    if (nowMs < st) {
      state = 'upcoming';
      const sec = Math.max(0, Math.ceil((st - nowMs) / 1000));
      countLabel = `距开场 ${fmtRemain(sec)}`;
    } else if (nowMs <= dl) {
      state = 'open';
      const sec = Math.max(0, Math.ceil((dl - nowMs) / 1000));
      countLabel = `签到剩余 ${fmtRemain(sec)}`;
    }
    return {
      ...b,
      canCheckin,
      state,
      countLabel,
    };
  },

  todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  tick() {
    const now = new Date();
    const bookings = this.data.bookings.map((b) => this.decorate(b, now));
    this.setData({ bookings, signable: bookings.filter((b) => b.canCheckin), now: now.getTime() });
  },

  onCode(e) {
    this.setData({ code: normalize(e.detail.value) });
  },

  /** 粘贴：模拟器里 Ctrl+V 常被开发者工具吞掉，这里给一个显式的粘贴按钮（读剪贴板）。 */
  pasteCode() {
    wx.getClipboardData({
      success: (res) => {
        const code = normalize(res.data);
        if (!code) {
          wx.showToast({ title: '剪贴板里没有签到码', icon: 'none' });
          return;
        }
        this.setData({ code });
        wx.showToast({ title: `已粘贴 ${code}`, icon: 'none' });
      },
      fail: () => wx.showToast({ title: '读取剪贴板失败，请手动输入', icon: 'none' }),
    });
  },

  /** 扫码：二维码内容就是当日签到码本身；扫到含码的链接也能提取出来。 */
  scanCode() {
    wx.scanCode({
      scanType: ['qrCode'],
      success: (res) => {
        const raw = String(res.result || '');
        let code = normalize(raw);
        if (code.length !== 8) {
          const m = raw.match(/[A-Za-z0-9]{8}/);
          if (m) code = normalize(m[0]);
        }
        if (!code) {
          wx.showToast({ title: '二维码里没有有效签到码', icon: 'none' });
          return;
        }
        this.setData({ code });
        wx.showToast({ title: `已读到 ${code}`, icon: 'none' });
      },
      fail: (err) => {
        const msg = String((err && err.errMsg) || '');
        if (/cancel/i.test(msg)) {
          // 开发者工具里“选图模拟扫码”：取消选择、或选到旧 SVG / 没码的图都会走到这里
          wx.showModal({
            title: '没有读到二维码',
            content: '请确认选的是后台刚下载的 .png 二维码图片（旧的 .svg 文件识别不了）。\n\n也可以不扫码：点「粘贴」或手动输入 8 位签到码，效果完全一样。',
            showCancel: false,
            confirmText: '知道了',
          });
        } else {
          wx.showToast({ title: '扫码失败，请改用粘贴或手输', icon: 'none' });
        }
      },
    });
  },

  /** 主按钮：只有一张可签到的单时直接核销，多张时提示到卡片上点对应单。 */
  checkinPrimary() {
    const list = this.data.signable;
    if (!list.length) {
      wx.showToast({ title: '当前没有可签到的预约', icon: 'none' });
      return;
    }
    if (list.length > 1) {
      wx.showToast({ title: '有多张可签到预约，请在下方对应卡片上点签到', icon: 'none' });
      return;
    }
    this.doCheckin(list[0].id);
  },

  /**
   * 按单签到：必须显式指定 booking_id。
   * 原先取"第一条可签到的单"，多场地同时可签时会把 A 场的码
   * 打到 B 场的单上，服务端直接判「签到码不正确」。
   */
  checkinOne(e) {
    this.doCheckin(Number(e.currentTarget.dataset.id));
  },

  async doCheckin(id) {
    const code = normalize(this.data.code);
    if (!code) {
      wx.showToast({ title: '请先扫码、粘贴或输入 8 位签到码', icon: 'none' });
      return;
    }
    if (code.length !== 8) {
      wx.showToast({ title: '签到码应为 8 位', icon: 'none' });
      return;
    }
    try {
      await api.post(`/api/bookings/${id}/checkin`, { code });
      this.setData({ code: '' });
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
          .then(() => {
            wx.hideLoading();
            wx.showToast({ title: '照片已存档', icon: 'success' });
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
