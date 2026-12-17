import axios from 'axios';
import { getToken, clearToken } from './auth';

/** 统一 axios 实例：带 token、业务码拦截。 */
const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((cfg) => {
  const token = getToken();
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (res) => {
    const body = res.data;
    if (body.code === 0) return body.data;
    if (body.code === 1002) {
      // token 失效：清掉本地登录态，回到登录页（路由守卫会拦住其它页面）
      clearToken();
      if (window.location.hash !== '#/login') window.location.hash = '#/login';
    }
    return Promise.reject(body);
  },
  (err) => {
    // 后端若直接返回 HTTP 401，同样按"登录已过期"处理，避免卡在空页面
    if (err.response && err.response.status === 401) {
      clearToken();
      if (window.location.hash !== '#/login') window.location.hash = '#/login';
      return Promise.reject({ code: 1002, message: '登录已过期，请重新登录' });
    }
    // 后端返回了业务错误体（如 500 的 message）时原样透出，不要一律说成"网络错误"
    const body = err.response && err.response.data;
    if (body && typeof body === 'object' && body.message) return Promise.reject(body);
    return Promise.reject({ code: -1, message: '网络错误，请确认后端已启动' });
  }
);

export default api;
