# 智约 · 后端容器镜像（微信云托管 / 任意 Docker 环境双用）
# 构建：docker build -t zhiyue-api ./server 的上级目录执行，见 deploy/DEPLOY.md
FROM node:22-alpine

WORKDIR /app

# 先拷清单再装依赖，充分利用构建缓存
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/src ./src
COPY server/sql ./sql

# uploads 目录：STORAGE_DRIVER=local 时对象落盘位置；上云建议切 cos 驱动
RUN mkdir -p uploads
VOLUME ["/app/uploads"]

EXPOSE 3000
ENV PORT=3000

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "src/server.js"]
