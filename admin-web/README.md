# 管理端（admin-web）

Vue 3 + Vite + Element Plus，6 模块：venues（场地与维护）/ approvals（预约与申诉审批）/ users（用户与角色）/ noshows（爽约名单）/ stats（利用率统计）/ logs（操作日志）。

- 启动：`npm install && npm run dev`（http://localhost:5173，/api 已代理到 3000 端口）
- 演示账号：2024000000022 / demo123（学院管理员）
- 生产部署：`npm run build` 后由 Nginx 托管 dist/（见 deploy/nginx.conf）
