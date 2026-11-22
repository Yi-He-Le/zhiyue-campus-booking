# 后端 API（server）

编码阶段按以下结构填充（作业一阶段为规划占位）：

```
server/
├── src/routes/       # 按资源拆分：slots / bookings / venues / admin / credit
├── src/jobs/         # 定时任务：未签到自动释放（每分钟扫描，幂等）
├── src/middleware/   # JWT 鉴权、角色校验、数据归属校验
├── sql/              # 建表与初始化脚本
└── test/load.js      # 并发压测脚本
```

技术栈：Node.js（Express）+ MySQL 8，PM2 常驻。本地运行：`npm install` → `cp .env.example .env` → `npm run dev`（默认 http://localhost:3000）。

- 核心判定约定（半开区间严格不等号、禁用 BETWEEN、场地行级锁事务）见 `docs/需求说明书-何佳乐.docx` 第 3.3 节
- 编号约束 C-01~C-08 与验收用例 TC-01~TC-25 的对应关系见第 3.1/3.2 节
