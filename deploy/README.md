# 部署（deploy）

编码与集成发布阶段填充（作业一阶段为规划占位）：

- `nginx.conf`：Nginx 配置（管理端静态资源 + API 反向代理）
- `ecosystem.config.js`：PM2 进程配置
- `init-db.sh`：建库脚本

部署形态：公有云单机部署（后端 + MySQL + Nginx 同机），验收当天提供线上地址（对应考核"跑得起来"）。
