const api = require('../../utils/request');

// 类型字典：与后端 venues.type 枚举一致
const TYPE_LABEL = {
  seminar_room: '研讨室',
  study_seat: '自习位',
  sport_court: '球场',
  piano_room: '琴房',
};

Page({
  data: {
    user: null,
    dates: [],        // 未来 5 天（规则卡 C-04）
    dateIndex: 0,
    venues: [],
    typeFilter: '',
    typeOptions: [
      { value: '', label: '全部' },
      { value: 'seminar_room', label: '研讨室' },
      { value: 'study_seat', label: '自习位' },
      { value: 'sport_court', label: '球场' },
      { value: 'piano_room', label: '琴房' },
    ],
    // AI 找位助手状态
    aiText: '',
    aiLoading: false,
    aiCandidates: [],
    aiNeedAsk: [],
    aiEngine: '',
    aiShow: false,
  },

  onLoad() {
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (!app.globalData.token) {
      this.doLogin();
    }
    this.buildDates();
    this.loadVenues();
  },

  onShow() {
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.token && !this.data.venues.length) this.loadVenues();
  },

  /** 演示环境静默登录（学号内置）；正式版替换为 wx.login + 后端换发。 */
  async doLogin() {
    try {
      const r = await api.post('/api/auth/login', {
        student_no: '2024000000022',
        password: 'demo123',
      });
      getApp().setLogin(r.token, r.user);
      this.setData({ user: r.user });
      this.loadVenues();
    } catch (e) {
      wx.showToast({ title: e.message || '登录失败', icon: 'none' });
    }
  },

  buildDates() {
    const out = [];
    const now = new Date();
    const labels = ['今天', '明天', '后天'];
    for (let i = 0; i < 5; i++) {
      const d = new Date(now.getTime() + i * 86400000);
      out.push({
        value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        label: labels[i] || `周${'日一二三四五六'[d.getDay()]}`,
        sub: `${d.getMonth() + 1}/${d.getDate()}`,
      });
    }
    this.setData({ dates: out });
  },

  async loadVenues() {
    try {
      const list = await api.get('/api/venues' + (this.data.typeFilter ? `?type=${this.data.typeFilter}` : ''));
      this.setData({
        venues: list.map((v) => ({
          ...v,
          typeLabel: TYPE_LABEL[v.type] || v.type,
          approvalLabel: v.need_approval ? '需审批' : '即约即用',
          openLabel: v.status === 'open' ? '开放中' : '已关闭',
        })),
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  /**
   * 日期条是 view + bindtap 的胶囊，不是 picker：
   * 原实现读 e.detail.value（picker 才有），点击时是 undefined → dateIndex 变 NaN，
   * 选中态永远不亮、进 booking 页时 date=undefined，看起来就是"点了没反应"。
   */
  onDateChange(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (Number.isNaN(idx) || idx === this.data.dateIndex) return;
    this.setData({ dateIndex: idx });
  },

  onTypeFilter(e) {
    this.setData({ typeFilter: e.currentTarget.dataset.value }, () => this.loadVenues());
  },

  /** 选择场地 → 进入时段明细页（booking 页承载选段+下单）。 */
  goBooking(e) {
    const v = this.data.venues[e.currentTarget.dataset.index];
    const d = this.data.dates[this.data.dateIndex] || this.data.dates[0];
    if (!v || !d) return;
    wx.navigateTo({
      url: `/pages/booking/index?venueId=${v.id}&venueName=${encodeURIComponent(v.name)}&date=${d.value}&capacity=${v.capacity}&approval=${v.need_approval}`,
    });
  },

  /** 头部快捷入口：我的预约 / 信用记录。 */
  goMyBookings() {
    wx.switchTab({ url: '/pages/my-bookings/index' });
  },

  goCredit() {
    wx.switchTab({ url: '/pages/credit/index' });
  },

  // ---------- AI 找位助手 ----------
  toggleAI() {
    this.setData({ aiShow: !this.data.aiShow });
  },

  onAiInput(e) {
    this.setData({ aiText: e.detail.value });
  },

  async aiAssist() {
    const text = this.data.aiText.trim();
    if (!text) return;
    this.setData({ aiLoading: true, aiCandidates: [], aiNeedAsk: [] });
    try {
      const r = await api.post('/api/ai/assist', { text });
      this.setData({
        aiEngine: r.engine === 'llm' ? '大模型解析' : '本地解析（AI 未配置/超时已降级）',
        aiNeedAsk: r.need_ask || [],
        aiCandidates: (r.candidates || []).map((c) => ({
          ...c,
          range: `${c.start_at.slice(5, 16)} ~ ${c.end_at.slice(11, 16)}`,
        })),
      });
    } catch (e) {
      wx.showToast({ title: e.message || '解析失败', icon: 'none' });
    } finally {
      this.setData({ aiLoading: false });
    }
  },

  /** 候选确认 → 走同一套下单接口（AI 不绕过任何校验）。 */
  async aiConfirm(e) {
    const c = this.data.aiCandidates[e.currentTarget.dataset.index];
    const that = this;
    wx.showModal({
      title: '确认下单',
      content: `${c.venue_name}\n${c.start_at.slice(5, 16)} ~ ${c.end_at.slice(11, 16)}`,
      success(res) {
        if (!res.confirm) return;
        api.post('/api/bookings', {
          venue_id: c.venue_id,
          start_at: c.start_at,
          end_at: c.end_at,
          source: 'ai',
        }).then(() => {
          wx.showToast({ title: '预约成功', icon: 'success' });
          that.setData({ aiCandidates: [], aiText: '' });
        }).catch((err) => {
          wx.showModal({ title: '预约失败', content: err.message || '稍后再试', showCancel: false });
        });
      },
    });
  },
});
