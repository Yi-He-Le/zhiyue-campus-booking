const api = require('../../utils/request');
const accounts = require('../../utils/accounts');

// 类型字典：与后端 venues.type 枚举一致
const TYPE_LABEL = {
  seminar_room: '研讨室',
  study_seat: '自习位',
  sport_court: '球场',
  piano_room: '琴房',
};

const WEEK = '日一二三四五六';
const pad = (n) => String(n).padStart(2, '0');

Page({
  data: {
    user: null,
    accounts: [],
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
    // 日期切换的可见反馈：日期标题 + 当日可约汇总 + 刷新态
    dayTitle: '',     // 例如「明天 12/15 周二」
    daySummary: '',   // 例如「7 个场地 · 共 96 段可约」
    dayFree: 0,
    dayTotal: 0,
    loading: false,
    switchedAt: '',   // 刚切换时显示「已切换」提示，1.6s 后消失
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
    this.setData({ user: app.globalData.user, accounts: accounts.list() });
    if (!app.globalData.token) {
      this.doLogin();
    }
    this.buildDates();
    this.loadVenues();
  },

  onShow() {
    const app = getApp();
    this.setData({ user: app.globalData.user, accounts: accounts.list() });
    if (app.globalData.token && !this.data.venues.length) this.loadVenues();
  },

  /** 下拉刷新：日期窗口可能跨天，重建 5 天并重拉当日余量。 */
  async onPullDownRefresh() {
    this.buildDates();
    await this.loadVenues();
    wx.stopPullDownRefresh();
    wx.showToast({ title: '已刷新空档', icon: 'none', duration: 1000 });
  },

  /** 演示环境静默登录（学号内置）；正式版替换为 wx.login + 后端换发。 */
  async doLogin() {
    try {
      const r = await api.post('/api/auth/login', accounts.defaultLogin());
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
        value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        label: labels[i] || `周${WEEK[d.getDay()]}`,
        sub: `${d.getMonth() + 1}/${d.getDate()}`,
        full: `${d.getMonth() + 1}/${d.getDate()} 周${WEEK[d.getDay()]}`,
      });
    }
    this.setData({ dates: out });
  },

  /**
   * 按日期拉场地列表。
   * 后端带 date 时返回每个场地当日 free_count/total_count，
   * 这样切换日期后列表真的会变（行上「剩 N/M 段」和顶部汇总量都会变），
   * 不是只有日期胶囊换个颜色。
   */
  async loadVenues() {
    const d = this.data.dates[this.data.dateIndex] || this.data.dates[0];
    if (!d) return;
    this.setData({ loading: true });
    try {
      const q = [];
      if (this.data.typeFilter) q.push(`type=${this.data.typeFilter}`);
      q.push(`date=${d.value}`);
      const list = await api.get(`/api/venues?${q.join('&')}`);
      let free = 0;
      let total = 0;
      const venues = (list || []).map((v) => {
        const f = Number(v.free_count || 0);
        const t = Number(v.total_count || 0);
        free += f;
        total += t;
        return {
          ...v,
          typeLabel: TYPE_LABEL[v.type] || v.type,
          approvalLabel: v.need_approval ? '需审批' : '即约即用',
          openLabel: v.status === 'open' ? '开放中' : '已关闭',
          freeCount: f,
          totalCount: t,
          // 剩余量决定标签颜色：约满=灰、紧张=橙、充足=绿
          stockLevel: t === 0 ? 'none' : f === 0 ? 'full' : f / t <= 0.2 ? 'low' : 'ok',
          stockLabel: t === 0 ? '当日不可约' : f === 0 ? '已约满' : `余 ${f} 段`,
        };
      });
      this.setData({
        venues,
        dayFree: free,
        dayTotal: total,
        dayTitle: `${d.label} ${d.full}`,
        // 已约段数也报出来：换日期时这个数字一定会变，比"共 N 段"更能说明刷新了
        daySummary: `${venues.length} 个场地 · 可约 ${free} 段 · 已约 ${Math.max(0, total - free)} 段`,
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  /**
   * 日期条是 view + bindtap 的胶囊，不是 picker：
   * 原实现读 e.detail.value（picker 才有），点击时是 undefined → dateIndex 变 NaN，
   * 选中态永远不亮、进 booking 页时 date=undefined，看起来就是"点了没反应"。
   * 现在：选中态 + 轻震动 + 顶部「已切换到 X」提示 + 列表按当日可用量真实刷新。
   */
  onDateChange(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (Number.isNaN(idx)) return;
    const d = this.data.dates[idx];
    if (!d) return;
    if (idx === this.data.dateIndex) {
      wx.showToast({ title: `当前就是${d.label}`, icon: 'none' });
      return;
    }
    this.setData({ dateIndex: idx, switchedAt: d.label });
    if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
    wx.pageScrollTo({ scrollTop: 0, duration: 200 });
    this.loadVenues().then(() => {
      wx.showToast({ title: `已切换到${d.label} ${d.full}`, icon: 'none', duration: 1200 });
    });
    if (this._swTimer) clearTimeout(this._swTimer);
    this._swTimer = setTimeout(() => this.setData({ switchedAt: '' }), 1600);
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

  /** 头部快捷切换账号（演示用）：选账号 → 重新登录并刷新整页数据。 */
  switchAccount() {
    const items = this.data.accounts;
    wx.showActionSheet({
      itemList: items.map((a) => `${a.label} · ${a.name}（${a.role_label}）`),
      success: (res) => {
        const a = items[res.tapIndex];
        if (a) this.applyAccount(a);
      },
    });
  },

  async applyAccount(a) {
    wx.showLoading({ title: `切换到${a.name}`, mask: true });
    try {
      const r = await api.post('/api/auth/login', { student_no: a.student_no, password: a.password });
      getApp().setLogin(r.token, r.user);
      accounts.setCurrent(a.student_no);
      this.setData({ user: r.user, accounts: accounts.list(), venues: [] });
      await this.loadVenues();
      wx.hideLoading();
      wx.showToast({ title: `已切换为${r.user.name}`, icon: 'success' });
    } catch (e) {
      wx.hideLoading();
      wx.showModal({ title: '切换失败', content: e.message || '请稍后重试', showCancel: false });
    }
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
          that.loadVenues();
        }).catch((err) => {
          wx.showModal({ title: '预约失败', content: err.message || '稍后再试', showCancel: false });
        });
      },
    });
  },
});
