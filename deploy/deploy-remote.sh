#!/bin/bash
# 智约·校园共享空间预约平台 —— 阿里云 ECS 一键部署（Ubuntu 22.04）
# 用法：ssh -i 密钥 root@IP 'bash -s' < deploy-remote.sh
set -o pipefail

DB_USER="zhiyue"
DB_PASS="__FILL_DB_PASSWORD__"
DB_NAME="zhiyue"
JWT="__FILL_32B_RANDOM__"
CHECKIN="__FILL_RANDOM__"
REPO="https://github.com/Yi-He-Le/zhiyue-campus-booking.git"

step() { echo; echo "=============== $* ==============="; }

step "0 系统信息"
. /etc/os-release; echo "$PRETTY_NAME"; nproc; free -h | head -2; df -h / | tail -1

step "1 安装 git / nginx / mysql-server"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl nginx mysql-server 2>&1 | tail -5
echo "installed: $(git --version) | $(nginx -v 2>&1) | $(mysql --version)"

step "2 安装 Node.js 20"
if ! command -v node >/dev/null || [ "$(node -v | cut -c2-3)" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/tmp/nodesetup.log 2>&1
  apt-get install -y -qq nodejs 2>&1 | tail -3
fi
echo "node $(node -v) / npm $(npm -v)"

step "3 克隆代码到 /opt/zhiyue"
rm -rf /opt/zhiyue
git clone --depth 1 "$REPO" /opt/zhiyue 2>&1 | tail -3
ls /opt/zhiyue

step "4 MySQL 建账号 + 导入 init.sql"
systemctl enable --now mysql >/dev/null 2>&1
mysql -e "CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';"
mysql -e "ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';"
mysql -e "GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'localhost'; FLUSH PRIVILEGES;"
mysql < /opt/zhiyue/server/sql/init.sql
echo "-- 表数量与初始数据 --"
mysql -e "USE ${DB_NAME}; SHOW TABLES; SELECT COUNT(*) AS venues FROM venues; SELECT COUNT(*) AS maintenance FROM venue_maintenance;"

step "5 后端依赖 + .env"
cd /opt/zhiyue/server
npm install --omit=dev 2>&1 | tail -4
cat > /opt/zhiyue/server/.env <<EOF
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASS}
DB_NAME=${DB_NAME}
JWT_SECRET=${JWT}
CHECKIN_SECRET=${CHECKIN}
AI_API_URL=
AI_API_KEY=
AI_MODEL=
STORAGE_DRIVER=local
STORAGE_PUBLIC_BASE_URL=http://__SERVER_IP__
COS_SECRET_ID=
COS_SECRET_KEY=
COS_BUCKET=
COS_REGION=ap-guangzhou
OSS_REGION=oss-cn-hangzhou
OSS_ACCESS_KEY_ID=
OSS_ACCESS_KEY_SECRET=
OSS_BUCKET=
EOF
mkdir -p /opt/zhiyue/server/uploads/venue-image /opt/zhiyue/server/uploads/checkin-photo
echo ".env 行数: $(wc -l < /opt/zhiyue/server/.env)"

step "6 PM2 启动后端"
npm install -g pm2 >/tmp/pm2.log 2>&1
cd /opt/zhiyue && mkdir -p logs
pm2 delete all >/dev/null 2>&1
pm2 start deploy/ecosystem.config.js
sleep 8
pm2 list
echo "-- 健康检查 --"
curl -s -m 5 http://127.0.0.1:3000/api/health; echo
echo "-- 最近日志 --"
pm2 logs zhiyue-api --lines 15 --nostream 2>&1 | tail -20

step "7 系统防火墙（阿里云安全组已放行 22/80/3000）"
if ! command -v ufw >/dev/null; then apt-get install -y -qq ufw >/dev/null 2>&1; fi
ufw allow 22/tcp >/dev/null 2>&1
ufw allow 80/tcp >/dev/null 2>&1
ufw allow 3000/tcp >/dev/null 2>&1
ufw --force enable >/dev/null 2>&1
ufw status | head -10

step "8 Nginx 配置（API 反代 + 上传静态 + 前端 SPA 兜底）"
cat > /etc/nginx/sites-available/zhiyue <<'NGINXEOF'
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 10m;

    root /opt/zhiyue/admin-web/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }

    location /uploads/ {
        alias /opt/zhiyue/server/uploads/;
        expires 7d;
        add_header Cache-Control "public";
    }
}
NGINXEOF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/zhiyue /etc/nginx/sites-enabled/zhiyue
nginx -t 2>&1 | tail -2
systemctl reload nginx && echo "NGINX_RELOADED"

step "9 通过 Nginx（80 端口）验证 API"
curl -s -m 8 http://127.0.0.1/api/health; echo
echo "-- 登录接口 --"
curl -s -m 8 -X POST http://127.0.0.1/api/auth/login -H 'Content-Type: application/json' \
  -d '{"student_no":"2024030202034","password":"demo123"}' | head -c 400; echo

step "10 设置开机自启"
pm2 startup systemd -u root --hp /root >/tmp/pm2startup.log 2>&1
pm2 save
systemctl is-enabled nginx mysql

echo
echo "############ 后端部署完成 ############"
