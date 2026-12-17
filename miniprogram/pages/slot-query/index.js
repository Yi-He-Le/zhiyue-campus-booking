const api = require('../../utils/request');
const accounts = require('../../utils/accounts');
const localImage = require('../../utils/local-image');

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
    loadError: '',     // 列表加载失败时的页面内提示（可点“重新加载”）
    domainBlocked: false, // 手机端未开调试：合法域名校验拦截
    switchedAt: '',   // 刚切换时显示「已切换」提示，1.6s 后消失
    // AI 找位助手状态
    aiText: '',
    aiLoading: false,
    aiCandidates: [],
    aiNeedAsk: [],
    aiEngine: '',
    aiShow: false,
    pickerShow: false,
  },

  onLoad() {
    const app = getApp();
    this.setData({ user: app.globalData.user, accounts: accounts.list() });
    this.buildDates();
    this.ensureToken().then(() => this.loadVenues());
  },

  onShow() {
    const app = getApp();
    this.setData({ user: app.globalData.user, accounts: accounts.list() });
    // 登录态可能在其他页面被清掉（令牌过期/切换账号），回到本页时补一次登录
    if (!app.globalData.token) {
      this.ensureToken().then(() => this.loadVenues());
    } else {
      this.loadVenues();
      // 头部信用分要显示实时值：登录响应里没有 credit_score，回来时补查一次（切换账号后也会走到这里）
      app.refreshUser().then((user) => this.setData({ user })).catch(() => {});
    }
  },

  /** 演示环境静默登录（学号内置）；正式版替换为 wx.login + 后端换发。 */
  async ensureToken() {
    const app = getApp();
    try {
      await app.ensureLogin();
      const user = await app.refreshUser();
      this.setData({ user, accounts: accounts.list() });
    } catch (e) {
      this.handleLoadError(e);
    }
  },

  /**
   * 加载失败统一处理：真机“合法域名校验被拦”时，用弹窗把步骤写全（toast 会被截断），
   * 页面内同时留下提示和「重新加载」按钮，避免反复弹 toast 让人以为程序坏了。
   */
  handleLoadError(e) {
    const blocked = !!(e && e.domainBlocked);
    this.setData({ loadError: (e && e.message) || '加载失败', domainBlocked: blocked });
    if (blocked) {
      if (this._guideShowing) return;
      this._guideShowing = true;
      wx.showModal({
        title: '手机端需要先打开调试',
        content: '当前是预览版，微信默认拦截 http://116.62.46.241 这类 IP 地址。\n\n1. 点右上角 ···\n2. 选择「打开调试」，小程序会自动重启\n3. 重启后右上角出现绿色调试按钮，再回到本页\n\n（或改用开发者工具的「真机调试」并勾选“不校验合法域名”）',
        showCancel: false,
        confirmText: '我知道了',
        complete: () => { this._guideShowing = false; },
      });
    } else {
      wx.showToast({ title: (e && e.message) || '登录失败', icon: 'none' });
    }
  },

  /** 页面内「重新加载」：登录态与场地列表一起重试（手机上开完调试回来点一下即可）。 */
  retryLoad() {
    this.setData({ loadError: '', domainBlocked: false });
    this.ensureToken().then(() => this.loadVenues());
  },

  /** 下拉刷新：日期窗口可能跨天，重建 5 天并重拉当日余量。 */
  async onPullDownRefresh() {
    this.buildDates();
    await this.loadVenues();
    wx.stopPullDownRefresh();
    wx.showToast({ title: '已刷新空档', icon: 'none', duration: 1000 });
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
    // 接口通常几十毫秒就回来，刷新条会一闪而过；这里兜住最短 260ms，
    // 让「换了日期 → 列表确实重查了一次」这件事看得见。
    const startedAt = Date.now();
    // 快速连点分类/日期时旧请求可能晚于新请求返回，丢弃过期响应，避免列表停在上一次筛选
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    this.setData({ loading: true });
    try {
      // 始终拉当日全量场地，分类在前端按 typeFilter 过滤：
      // 1) 不依赖服务端筛选（即使旧服务/缓存返回全量，界面也与选中的分类一致）；
      // 2) 切分类可先用全量缓存立即重画，再静默刷新余量，不会出现“选着琴房却显示全部”。
      const list = await api.get(`/api/venues?date=${d.value}`);
      if (seq !== this._loadSeq) return;
      this._rawVenues = { date: d.value, list: list || [] };
      this.applyVenues(list || [], d);
    } catch (e) {
      if (seq !== this._loadSeq) return;
      if (e && e.domainBlocked) this.handleLoadError(e);
      else this.setData({ loadError: (e && e.message) || '加载失败' });
    } finally {
      const rest = 260 - (Date.now() - startedAt);
      if (rest > 0) await new Promise((r) => setTimeout(r, rest));
      if (seq === this._loadSeq) this.setData({ loading: false });
    }
  },

  /** 按当前 typeFilter 过滤全量场地并渲染卡片与当日汇总。 */
  applyVenues(rawList, d) {
    const tf = this.data.typeFilter;
    const list = tf ? (rawList || []).filter((v) => v.type === tf) : (rawList || []);
    let free = 0;
    let total = 0;
    const venues = list.map((v) => {
      const f = Number(v.free_count || 0);
      const t = Number(v.total_count || 0);
      free += f;
      total += t;
      return {
        ...v,
        cover: '', // 远程图先占位，随后经 local-image 下载成本地路径再回填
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
      daySummary: `${venues.length} 个场地 · 可约 ${free} 段 · 已约 ${Math.max(0, total - free)} 段`,
      loadError: '',
      domainBlocked: false,
    });
    // 远程封面图逐张落本地缓存后回填（真机不能直接加载 http 图片）
    venues.forEach((v, i) => {
      if (!v.image_url) return;
      localImage.resolve(v.image_url).then((path) => {
        if (!path) return;
        const cur = this.data.venues[i];
        if (cur && cur.id === v.id && !cur.cover) this.setData({ [`venues[${i}].cover`]: path });
      });
    });
  },

  /**
   * 日期条是 view + bindtap 的胶囊，不是 picker：
   * 原实现读 e.detail.value（picker 才有），点击时是 undefined → dateIndex 变 NaN，
   * 选中态永远不亮、进 booking 页时 date=undefined，看起来就是"点了没反应"。
   * 现在：选中态 + 刷新进度条（列表淡出→淡入）+ 当日可用量真实刷新，不用震动也不用弹窗。
   */
  onDateChange(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (Number.isNaN(idx)) return;
    const d = this.data.dates[idx];
    if (!d) return;
    if (idx === this.data.dateIndex) return;
    this.setData({ dateIndex: idx, switchedAt: d.label });
    this.loadVenues();
    if (this._swTimer) clearTimeout(this._swTimer);
    this._swTimer = setTimeout(() => this.setData({ switchedAt: '' }), 1600);
  },

  onTypeFilter(e) {
    const value = e.currentTarget.dataset.value || '';
    if (value === this.data.typeFilter) return;
    this.setData({ typeFilter: value }, () => {
      // 先用同一日期的全量缓存立即按新分类重画（选中态与列表永远同步），再拉一次最新余量
      const d = this.data.dates[this.data.dateIndex] || this.data.dates[0];
      const cache = this._rawVenues;
      if (d && cache && cache.date === d.value) this.applyVenues(cache.list, d);
      this.loadVenues();
    });
  },

  /** 选择场地 → 进入时段明细页（booking 页承载选段+下单）。 */
  goBooking(e) {
    const v = this.data.venues[e.currentTarget.dataset.index];
    const d = this.data.dates[this.data.dateIndex] || this.data.dates[0];
    if (!v || !d) return;
    if (v.status !== 'open') {
      wx.showToast({ title: '该场地已关闭，暂不可预约', icon: 'none' });
      return;
    }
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

  /** 头部快捷切换账号（演示用）：打开与「我的」页一致的底部账号面板。 */
  switchAccount() {
    this.setData({ pickerShow: true });
  },

  closePicker() {
    this.setData({ pickerShow: false });
  },

  /** 账号面板已切换并登录成功：刷新头部、账号列表和场地余量。 */
  async onSwitched(e) {
    const user = e.detail.user;
    this.setData({ user, accounts: accounts.list() });
    try {
      const fresh = await getApp().refreshUser();
      this.setData({ user: fresh });
    } catch (_e) { /* 头部刷新失败不影响列表 */ }
    this.loadVenues();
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
