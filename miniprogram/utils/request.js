/** 统一请求封装：带 token、统一业务码处理；令牌失效（1002）时自动静默重登并重放一次。 */
const BASE_URL = require('./config').BASE_URL;

/**
 * 真机最常见的两类失败，给出能直接照做的提示（答辩现场手机预览尤其需要）：
 *  - 域名校验被拦：http + IP 不在合法域名里，真机需点右上角「··· → 打开调试」重启后再用；
 *  - 超时/断网：确认手机与后端地址连通。
 */
function failMessage(err) {
  const msg = String((err && err.errMsg) || '');
  if (/domain|合法域名|not in domain/i.test(msg)) {
    return '域名校验未通过：请点右上角 ··· → 打开调试，小程序重启后再试';
  }
  if (/timeout/i.test(msg)) {
    return '请求超时：请检查网络或确认后端地址可访问';
  }
  return '网络错误：请确认后端已启动（npm run dev），或手机与服务器网络互通';
}

/** 是否为“合法域名校验被拦截”：真机预览特有，页面据此弹出完整的操作指引。 */
function isDomainBlocked(err) {
  return /domain|合法域名|not in domain/i.test(String((err && err.errMsg) || ''));
}

function request(method, url, data, retried) {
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
          // 登录态失效：清掉本地令牌，静默重新登录后把本次请求重放一次；
          // 只有重登也失败（或重放仍 1002）才把错误交给页面提示。
          if (app) app.logout();
          if (!retried && url !== '/api/auth/login' && app && app.ensureLogin) {
            app.ensureLogin()
              .then(() => request(method, url, data, true))
              .then(resolve, reject);
            return;
          }
        }
        if (body.code === 0) resolve(body.data);
        else reject(body);
      },
      fail(err) {
        reject({ code: -1, message: failMessage(err), domainBlocked: isDomainBlocked(err), detail: err });
      },
    });
  });
}

/** 文件上传（multipart）：wx.uploadFile 只支持字符串参数，统一在这里包 Promise。 */
function upload(url, filePath, formData = {}, name = 'photo', retried) {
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
        if (body.code === 1002) {
          if (app) app.logout();
          if (!retried && app && app.ensureLogin) {
            app.ensureLogin()
              .then(() => upload(url, filePath, formData, name, true))
              .then(resolve, reject);
            return;
          }
        }
        if (body.code === 0) resolve(body.data);
        else reject(body.code ? body : { code: -1, message: '上传失败' });
      },
      fail(err) {
        reject({ code: -1, message: failMessage(err), domainBlocked: isDomainBlocked(err), detail: err });
      },
    });
  });
}

module.exports = {
  get: (url, data) => request('GET', url, data, false),
  post: (url, data) => request('POST', url, data, false),
  upload,
  BASE_URL,
};
