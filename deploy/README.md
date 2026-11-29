# 智约 · 部署配置

> 课程约束（PPT 第 23 页）：小程序不认 IP、不认 http；无备案域名时"后端上云 + 小程序开发环境演示"。

## 文件

- `nginx.conf`：管理端静态托管 + /api 反向代理 + 小程序 HTTPS 域名示例
- `ecosystem.config.js`：PM2 常驻后端（Node 用 PM2，PPT 第 23 页第 3 步）

## 单机部署步骤（有备案域名时）

```bash
# 1. 云服务器装 MySQL 8 / Node 20+ / Nginx / PM2
npm install -g pm2

# 2. 建库
mysql -u root -p < server/sql/init.sql

# 3. 后端（PM2 常驻）
cd server && npm install
cp .env.example .env      # 改生产 DB_PASSWORD / JWT_SECRET / CHECKIN_SECRET
pm2 start ../deploy/ecosystem.config.js && pm2 save

# 4. 管理端构建 + Nginx 托管
cd admin-web && npm install && npm run build   # 产物 dist/
cp ../deploy/nginx.conf /etc/nginx/conf.d/zhiyue.conf && nginx -s reload

# 5. 小程序
# 微信开发者工具上传体验版；request 合法域名填 https://api.<你的域名>
```

## 安全要点（PPT：只对服务器 IP 开白名单、每日自动备份）

- 云数据库白名单只放行本机 127.0.0.1 / 服务器内网 IP
- `mysqldump zhiyue | gzip > backup/zhiyue_$(date +%F).sql.gz` 每日 cron
- .env 不进 Git；JWT_SECRET / CHECKIN_SECRET 用 32 位以上随机串
