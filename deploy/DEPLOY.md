# 智约 · 部署文档（从零到可访问）

> 何佳乐 2024030202034 · 独立成组 · 作业三（集成发布）
> 本文档保证：换一台干净机器/服务器，照着做一遍即可跑通。
> 所有密钥均为**占位符**，真实密钥只写在自己环境的 `.env` 里，不进 Git。

## 0. 三种部署形态（按手头资源选）

| 形态 | 适用 | 域名/证书要求 | 对应任务 |
| --- | --- | --- | --- |
| A. 本地完整部署 | 开发/演示兜底 | 无 | 任务 1/3/4 的本机形态 |
| B. 微信云托管 | 「借助微信开发者工具」一键上云 | 无需自备（云托管域名） | 任务 3/4/6 |
| C. 云服务器 + Nginx | 有服务器与备案域名 | 需要 | 任务 2/3/4/5/6 全量 |

> 老师口径：域名与证书"没有条件的同学可以后端上云，小程序开发环境演示"。
> 本组选择：**B 形态为主（云托管/开发者工具）+ A 形态兜底演示**，C 形态的配置文件
> （`deploy/nginx.conf`、`deploy/ecosystem.config.js`）已备好，随时可切。

## 1. 环境变量清单（完整版见 `server/.env.example`）

| 变量 | 必填 | 占位示例 | 说明 |
| --- | --- | --- | --- |
| PORT | 否 | 3000 | API 端口 |
| DB_HOST / DB_PORT | 是 | 127.0.0.1 / 3306 | MySQL 地址 |
| DB_USER / DB_PASSWORD | 是 | root / `<占位>` | 数据库账号 |
| DB_NAME | 是 | zhiyue | 库名 |
| JWT_SECRET | 是 | `<32 位随机串>` | 登录令牌签名 |
| CHECKIN_SECRET | 是 | `<32 位随机串>` | 签到码日盐 |
| AI_API_URL / AI_API_KEY / AI_MODEL | 否 | 留空 | LLM 找位；留空自动规则降级 |
| STORAGE_DRIVER | 否 | local | local / cos / oss |
| STORAGE_PUBLIC_BASE_URL | 否 | 留空 | local 驱动的对象访问基址 |
| COS_SECRET_ID / COS_SECRET_KEY | cos 时 | `<占位>` | 腾讯云 COS 密钥 |
| COS_BUCKET / COS_REGION | cos 时 | `<占位>` | 桶名 / 地域 |

## 2. 形态 A：本地完整部署（30 分钟内可复现）

```bash
# 1) MySQL 8：安装后执行建库脚本
mysql -u root -p < server/sql/init.sql

# 2) 后端
cd server
cp .env.example .env        # 填入真实 DB_PASSWORD / JWT_SECRET / CHECKIN_SECRET
npm install
npm run start               # 启动即完成：未来 5 天时隙生成 + 演示账号播种 + 自动释放任务

# 3) 管理后台
cd admin-web && npm install && npm run dev   # http://localhost:5173

# 4) 小程序
# 微信开发者工具导入 miniprogram/（AppID 选测试号或个人 AppID），
# 详情 → 本地设置 → 勾选"不校验合法域名"；utils/config.js 的 BASE_URL 指向 http://127.0.0.1:3000

# 5)（可选）演示初始化数据：2 场地 / 5 条时段规则 / 10 条历史预约
mysql -u root -p zhiyue < server/sql/demo-data.sql
```

验证：`curl http://127.0.0.1:3000/api/health` 返回 `{"code":0}`。

## 3. 形态 B：微信云托管（推荐，全程微信开发者工具内完成）

> 云托管 = 容器化后端 + 内置 MySQL + 内置 COS 对象存储，正好覆盖任务 3/4/6。

1. 微信开发者工具 → 云开发 → 开通（按量付费，演示量级基本在免费额度内）；
2. 云托管 → 新建服务：环境选"Node.js"，上传方式选"代码仓库/本地代码"，
   Dockerfile 用仓库根目录的 `Dockerfile`（构建上下文 = 仓库根）；
3. 云托管 → MySQL：开通内置 MySQL，控制台给出内网连接串，抄进环境变量；
4. 服务设置 → 环境变量（真实值）：
   `DB_HOST=<云托管内网地址>` `DB_PASSWORD=<占位>` `JWT_SECRET=<占位>` `CHECKIN_SECRET=<占位>`
   `STORAGE_DRIVER=cos`（云托管内 COS 密钥由平台自动注入，无需手填）；
5. 初始化数据库：控制台连上内置 MySQL，依次执行 `server/sql/init.sql` 与 `server/sql/demo-data.sql`；
6. 发布：云托管默认域名即 API 地址（`https://<服务id>.<地域>.app.tcloudbase.com`），
   小程序端把 `utils/config.js` 的 BASE_URL 换成该地址即可真机调试；
7. 对象存储：`STORAGE_DRIVER=cos` 后签到照片/场地图片自动写入云托管内置 COS，
   上传成功返回可公开访问 URL，数据库只存 URL。

## 4. 形态 C：云服务器（本次实际采用：阿里云 ECS 2 核 2G / Ubuntu 22.04 / 杭州）

```bash
# 1) 基础环境：Node 20 LTS + MySQL 8 + Nginx（本次实机：Node 20.20.2 / MySQL 8.0.46 / Nginx 1.18）
# 2) 数据库
mysql -u root -p < server/sql/init.sql && mysql -u root -p zhiyue < server/sql/demo-data.sql
#    安全：只对服务器本机监听 + 每日自动备份
#    mysql> ALTER USER 'zhiyue'@'localhost' IDENTIFIED BY '<占位>';
#    crontab: 0 3 * * * mysqldump -u<user> -p'<占位>' zhiyue | gzip > /backup/zhiyue-$(date +\%F).sql.gz

# 3) 后端（PM2 常驻）
cd server && cp .env.example .env   # 填真实值
npm ci --omit=dev && pm2 start ../deploy/ecosystem.config.js && pm2 save

# 4) 管理后台构建 + Nginx 托管
cd admin-web && npm ci && npm run build     # 产物 dist/ 上传到 /srv/zhiyue/admin-web/dist
cp deploy/nginx.conf /etc/nginx/conf.d/zhiyue.conf   # 改 server_name 与证书路径
nginx -t && nginx -s reload
#    刷新子路由不 404：nginx.conf 的 try_files $uri $uri/ /index.html 已兜底
#    接口同域无跨域：/api 与 /uploads 都反代到 127.0.0.1:3000

# 5) HTTPS 证书（有备案域名时）：云厂商免费证书，pem/key 放 /etc/nginx/certs/
```

## 5. 小程序体验版（任务 1）

1. 微信开发者工具导入 `miniprogram/`（已配置个人 AppID `wx2dbadf6122178737`）；
2. 右上角「上传」→ 填版本号（如 3.0.0）与备注"作业三集成发布"；
3. 微信公众平台 → 版本管理 → 开发版本 → 「选为体验版」→ 生成体验版二维码；
4. 成员管理里把同学微信号加为体验成员 → 对方扫码即可进入（非本组成员验证同此）；
5. 体验版二维码截图保存为 `交付/体验版二维码.png`（交付物 1）。

## 6. 部署后验收清单（与上线记录单对应）

- [ ] `/api/health` 可访问；
- [ ] 小程序真机：登录 → 查空档 → 下单 → 签到（含照片上传，返回对象存储 URL）→ 提前结束；
- [ ] 管理后台：场地图片上传成功、列表显示；统计页有 `demo-data.sql` 的历史数据；
- [ ] 数据库中 `bookings.checkin_photo_url`、`venues.image_url` 只存 URL（二进制不在库内）；
- [ ] （形态 C）HTTPS 证书有效、刷新子路由不 404、`mysqldump` 定时任务存在。

## 7. 常见部署错误排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 启动报 `时隙生成失败` | 数据库未初始化 / 密码错 | 先跑 init.sql，核对 .env |
| 小程序真机"网络错误" | BASE_URL 不是 https / 未配合法域名 | 无域名走形态 B 的云托管域名，或开发环境勾选"不校验合法域名" |
| 上传照片报"文件内容不是可识别的图片" | 非真实图片 | 后端按文件头校验，重选 jpg/png/webp |
| cos 驱动报找不到模块 | SDK 未安装 | `npm i cos-nodejs-sdk-v5`（按需依赖，local 模式无需安装） |
| Nginx 子路由 404 | 未配 try_files 兜底 | 用 deploy/nginx.conf 原样配置 |
