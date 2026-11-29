import axios from 'axios';

/** 统一 axios 实例：带 token、业务码拦截。 */
const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('zhiyue_token') || '';
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (res) => {
    const body = res.data;
    if (body.code === 0) return body.data;
    if (body.code === 1002) {
      localStorage.removeItem('zhiyue_token');
      window.location.hash = '#/login';
    }
    return Promise.reject(body);
  },
  (err) => Promise.reject({ code: -1, message: '网络错误，请确认后端已启动' })
);

export default api;
