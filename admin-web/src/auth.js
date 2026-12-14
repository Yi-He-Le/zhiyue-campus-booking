/**
 * 登录态统一存取。
 *
 * 以前 token 存在 localStorage，有效期 7 天：只要在这台电脑上进过一次后台，
 * 之后无论隔多久打开站点，都会被直接送进「数据概览」，看不到登录页。
 * 这里改为 sessionStorage：同一标签页刷新不掉线，但新开窗口/新开浏览器
 * 一定从登录页开始，评审或换人演示时不会莫名进到别人的后台。
 */
const KEY = 'zhiyue_token';

// 兼容历史版本：清掉旧 localStorage 里的 token，避免老会话继续"免登录"进后台。
try {
  localStorage.removeItem(KEY);
} catch (e) {
  /* 隐私模式下 localStorage 可能不可用，忽略 */
}

export function getToken() {
  try {
    return sessionStorage.getItem(KEY) || '';
  } catch (e) {
    return '';
  }
}

export function setToken(token) {
  try {
    sessionStorage.setItem(KEY, token);
  } catch (e) {
    /* 忽略存储异常，登录后仍可正常使用当前页 */
  }
}

export function clearToken() {
  try {
    sessionStorage.removeItem(KEY);
  } catch (e) {
    /* ignore */
  }
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    /* ignore */
  }
}
