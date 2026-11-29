// 智约 · 学生端小程序全局配置
// BASE_URL 说明：真机预览时改成电脑局域网 IP（如 http://192.168.x.x:3000），
// 开发者工具模拟器内用 localhost 即可（需勾选"不校验合法域名"）。
const BASE_URL = 'http://localhost:3000';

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
});
