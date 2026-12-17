// 智约 · 学生端小程序全局配置
// BASE_URL 统一放在 utils/config.js 里切换（云端/本地/真机三档），这里不再重复定义。
App({
  globalData: {
    token: '',
    user: null,
  },
  onLaunch() {
    // 恢复上次登录态
    const token = wx.getStorageSync('token') || '';
    const user = wx.getStorageSync('user') || null;
    this.globalData.token = token;
    this.globalData.user = user;
  },
  setLogin(token, user) {
    this.globalData.token = token;
    this.globalData.user = user;
    wx.setStorageSync('token', token);
    wx.setStorageSync('user', user);
  },
  logout() {
    this.globalData.token = '';
    this.globalData.user = null;
    wx.removeStorageSync('token');
    wx.removeStorageSync('user');
  },
  /**
   * 拉取当前用户最新信息（信用分/爽约次数/停权时间）。
   * 登录接口只返回 id/学号/姓名/角色，页面头部要显示实时信用分时必须再查一次，
   * 否则拿不到分数或显示旧值，和「我的」页对不上。
   */
  async refreshUser() {
    const api = require('./utils/request');
    const me = await api.get('/api/auth/me');
    const user = { ...(this.globalData.user || {}), ...me };
    const until = user.suspended_until ? new Date(String(user.suspended_until).replace(' ', 'T')) : null;
    user.suspended = !!until && until.getTime() > Date.now();
    this.globalData.user = user;
    wx.setStorageSync('user', user);
    return user;
  },
  /** 拉取一次业务规则参数并缓存（展示文案用；参数扰动后文案跟着变，不写死）。 */
  getRules() {
    if (this._rulesPromise) return this._rulesPromise;
    const api = require('./utils/request');
    this._rulesPromise = api.get('/api/rules')
      .then((r) => {
        this.globalData.rules = r;
        return r;
      })
      .catch(() => ({
        granularityMin: 30, maxHours: 2.5, advanceDays: 5,
        autoReleaseMin: 10, noShowLimit: 2, suspendDays: 14, creditFloor: 60,
      }));
    return this._rulesPromise;
  },
  /**
   * 确保处于已登录状态：没有 token 时用演示账号静默登录，并发调用共用同一个请求。
   * 之前静默登录只写在「找空档」页 onLoad，一旦令牌失效被清掉，
   * 「我的」「我的预约」等页再也不会重新登录，只能杀进程重进。
   */
  ensureLogin() {
    if (this.globalData.token) return Promise.resolve(this.globalData.user);
    if (this._loginPromise) return this._loginPromise;
    const accounts = require('./utils/accounts');
    const { BASE_URL } = require('./utils/config');
    const raw = new Promise((resolve, reject) => {
      wx.request({
        url: BASE_URL + '/api/auth/login',
        method: 'POST',
        data: accounts.defaultLogin(),
        header: { 'Content-Type': 'application/json' },
        success: (res) => {
          const body = res.data || {};
          if (body.code === 0 && body.data && body.data.token) {
            this.setLogin(body.data.token, body.data.user);
            resolve(body.data.user);
          } else {
            reject(body.code ? body : { code: -1, message: '登录失败，请检查后端服务' });
          }
        },
        fail: (err) => reject({ code: -1, message: '网络错误：请确认后端已启动', detail: err }),
      });
    });
    this._loginPromise = raw.then(
      (u) => { this._loginPromise = null; return u; },
      (e) => { this._loginPromise = null; throw e; }
    );
    return this._loginPromise;
  },
});
