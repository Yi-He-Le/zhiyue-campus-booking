# 后端 API（server）

Node.js（Express）+ MySQL 8。启动：`npm install` → `cp .env.example .env`（填 DB_PASSWORD/JWT_SECRET）→ `npm run start`（默认 http://localhost:3000）。

```
server/
├── src/routes/       # auth / venues / bookings / ai / admin
├── src/services/     # conflict（半开区间判定）/ booking（并发事务）/ credit / slots
├── src/jobs/release.js   # 未签到自动释放（每分钟，幂等，留痕）
├── src/middleware/   # JWT 鉴权、角色校验、数据归属校验
├── sql/init.sql      # 建库建表 + 演示场地
└── test/             # conflict.test.js 单测 / load.js 50 并发 / e2e.js 全生命周期
```

- 测试：`npm test`（14 条边界用例）、`npm run load`（并发防超卖）、`node test/e2e.js`（闭环五步）
- 核心判定约定（半开区间严格不等号、禁用 BETWEEN、时隙行级锁事务）见 `docs/需求说明书-何佳乐.docx` 3.3 节与 `docs/ai-log.md` #2/#3
- 环境变量清单与常见错误排查见仓库根 README
