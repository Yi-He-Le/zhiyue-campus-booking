import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    // /api 反向代理到本地后端，避免跨域（上线由 Nginx 承担，见 deploy/nginx.conf）
    // /uploads：local 存储适配器的对象静态访问，开发期同样代理，保证同源无跨域
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
