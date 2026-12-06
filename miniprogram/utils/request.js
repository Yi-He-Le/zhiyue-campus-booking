/** 统一请求封装：带 token、统一业务码处理、401 自动跳登录态清理。 */
const BASE_URL = require('./config').BASE_URL;

function request(method, url, data) {
  const app = getApp();
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE_URL + url,
      method,
      data,
      header: {
        'Content-Type': 'application/json',
        Authorization: app && app.globalData.token ? `Bearer ${app.globalData.token}` : '',
      },
      success(res) {
        if (res.statusCode === 404) return reject({ code: 404, message: '接口不存在，请检查后端地址' });
        const body = res.data || {};
        if (body.code === 1002) {
          // 登录态失效：清空本地，让登录页接管
          if (app) app.logout();
          wx.showToast({ title: '请先登录', icon: 'none' });
        }
        if (body.code === 0) resolve(body.data);
        else reject(body);
      },
      fail(err) {
        reject({ code: -1, message: '网络错误：请确认后端已启动（npm run dev）', detail: err });
      },
    });
  });
}

/** 文件上传（multipart）：wx.uploadFile 只支持字符串参数，统一在这里包 Promise。 */
function upload(url, filePath, formData = {}, name = 'photo') {
  const app = getApp();
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: BASE_URL + url,
      filePath,
      name,
      formData,
      header: {
        Authorization: app && app.globalData.token ? `Bearer ${app.globalData.token}` : '',
      },
      success(res) {
        let body = {};
        try { body = JSON.parse(res.data || '{}'); } catch (_e) { /* 非 JSON 响应按错误处理 */ }
        if (body.code === 1002 && app) app.logout();
        if (body.code === 0) resolve(body.data);
        else reject(body.code ? body : { code: -1, message: '上传失败' });
      },
      fail() {
        reject({ code: -1, message: '网络错误：请确认后端已启动' });
      },
    });
  });
}

module.exports = {
  get: (url, data) => request('GET', url, data),
  post: (url, data) => request('POST', url, data),
  upload,
  BASE_URL,
};
