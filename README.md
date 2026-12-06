# 智约 · 校园共享空间预约平台

> 专业基础实践 · 作业二（项目编码）+ 作业三（集成发布）交付物
> 作者：何佳乐（学号 2024030202034）· 独立成组（158 组）
> 2026—2027 学年第一学期 · 指导教师 惠勇
> Git 仓库：https://github.com/Yi-He-Le/zhiyue-campus-booking

## 0. 线上环境（作业三 · 已部署）

| 入口 | 地址 |
|---|---|
| 管理后台（Vue3 + Element Plus） | **http://116.62.46.241** |
| 后端 API | **http://116.62.46.241/api** （`/api/health` 可探活） |
| 演示账号 | 学生 `2024030202034` / 场地管理员 `2024000000011` / 学院管理员 `2024000000022`，密码均为 `demo123` |

- 部署形态：阿里云 ECS（Ubuntu 22.04.5 / 2C2G / 杭州），Nginx 托管前端静态包 + 反代 `/api` 与 `/uploads`，PM2 守护后端，MySQL 8 仅监听 127.0.0.1
- 一键部署脚本：`deploy/deploy-remote.sh`（占位符密钥，填入即用）；完整步骤与验收实测见 `deploy/DEPLOY.md` 与 `deploy/部署记录.md`
- 无备案域名：按任课教师给出的降级路径，小程序在微信开发者工具 / 真机预览演示（勾选「不校验合法域名」）

「智约」把校园里最难约的资源——研讨室、自习位、球场、琴房——变成可预约、可释放、可追责的数字化资产。学生端微信小程序完成查空档、下单、签到、取消与申诉；管理员端 Vue 后台完成场地维护、审批、爽约治理与利用率分析。

## 1. 架构图

```
┌─────────────────┐   ┌─────────────────┐   ┌──────────────────┐
│  微信小程序       │   │  Vue3 管理后台   │   │  压测/验收脚本     │
│  (6 页·原生)     │   │  (Vite+EP·6模块) │   │  node test/*.js  │
└────────┬────────┘   └────────┬────────┘   └────────┬─────────┘
         │  HTTPS/JSON (Bearer JWT)                   │
         └──────────────┬─────────────────────────────┘
                        ▼
              ┌───────────────────┐
              │  Express API 网关  │  /api/auth /api/venues /api/bookings
              │  JWT 鉴权·角色校验 │  /api/ai    /api/admin  /api/health
              └───┬───────────┬───┘
        业务服务层 │           │ 定时任务(60s)
   ┌─────────────▼──┐   ┌────▼──────────────┐
   │ conflict.js     │   │ release.js        │
   │ booking.js 事务 │   │ 未签到自动释放      │
   │ credit.js 信用  │   │ 自动完成·审批超时  │
   └────────┬───────┘   └────┬──────────────┘
            ▼                ▼
   ┌────────────────────────────────┐
   │  MySQL 8 (zhiyue 库·9 张表)     │
   │  slots 唯一索引 + 行级锁事务     │
   └────────────────────────────────┘
```

三角色权限矩阵：学生（只碰自己的数据）→ 场地管理员（场地/维护/审批/签到码）→ 学院管理员（用户角色/统计/日志）。

## 2. 目录说明

```
zhiyue-campus-booking/
├── miniprogram/            # 学生端小程序（原生，无第三方 UI 库）
│   ├── pages/slot-query/   # 首页：场地列表 + 5 天日期条 + AI 找位助手
│   ├── pages/booking/      # 时段格子选择 + 下单（冲突时返回可约建议）
│   ├── pages/check-in/     # 到店签到：10 分钟倒计时 + 扫码/手输签到码
│   ├── pages/my-bookings/  # 我的预约：取消 / 提前结束 / 去申诉
│   ├── pages/appeal/       # 爽约申诉与处理进度
│   ├── pages/credit/       # 信用分：分数、规则、流水
│   └── utils/              # 请求封装（token、业务码、401 处理）
├── admin-web/              # 管理端（Vue 3 + Vite + Element Plus）
│   └── src/views/          # venues / approvals / users / noshows / stats / logs
├── server/                 # 后端 API（Node.js + Express）
│   ├── src/routes/         # auth / venues / bookings / ai / admin
│   ├── src/services/       # conflict（半开区间判定）/ booking（事务）/ credit / slots
│   ├── src/jobs/release.js # 未签到自动释放（每分钟，幂等，留痕）
│   ├── src/middleware/     # JWT 鉴权、角色校验、数据归属校验
│   ├── sql/init.sql        # 建库建表 + 演示场地数据
│   └── test/               # conflict.test.js / load.js / e2e.js
├── docs/                   # 需求说明书、接口文档、数据库设计说明、ai-log.md
├── deploy/                 # nginx.conf、PM2 配置、部署说明
└── README.md
```

## 3. 启动步骤（30 分钟内可复现）

```bash
# 1. 克隆
git clone https://github.com/Yi-He-Le/zhiyue-campus-booking && cd zhiyue-campus-booking

# 2. 数据库（MySQL 8）
mysql -u root -p < server/sql/init.sql      # 建库 zhiyue、9 张表、8 个演示场地

# 3. 后端
cd server && npm install
cp .env.example .env                        # 修改 DB_PASSWORD / JWT_SECRET
npm run start                               # http://localhost:3000
# 启动即完成：未来 5 天时隙生成 + 演示账号播种 + 自动释放任务

# 4. 管理端
cd admin-web && npm install && npm run dev  # http://localhost:5173（已代理 /api）

# 5. 小程序
# 微信开发者工具导入 miniprogram/（AppID 选"测试号"即可），
# 详情 → 本地设置 → 勾选"不校验合法域名、TLS 及 HTTPS 证书"
```

演示账号（密码均为 `demo123`）：

| 账号 | 角色 | 用途 |
| --- | --- | --- |
| 2024030202034 | 学生 | 何佳乐本人，全流程演示 |
| 2024000000011 | 场地管理员 | 审批、维护窗口、查签到码 |
| 2024000000022 | 学院管理员 | 用户角色、统计、日志 |

## 4. 环境变量清单（server/.env）

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| PORT | 否 | API 端口，默认 3000 |
| DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME | 是 | MySQL 连接；DB_NAME 固定 zhiyue |
| JWT_SECRET | 是 | 登录令牌签名，上线换 32 位以上随机串 |
| CHECKIN_SECRET | 是 | 签到码日盐密钥，更换后历史签到码全部失效 |
| AI_API_URL / AI_API_KEY / AI_MODEL | 否 | OpenAI 兼容接口；不配置时 AI 助手自动降级为本地规则解析 |

## 5. 验收与测试

```bash
cd server
npm test          # 14 条冲突判定/边界用例（纯函数，无数据库）
npm run load      # 50 并发抢同时段，恰好 1 单成功（需后端已启动）
node test/e2e.js  # 闭环五步全生命周期：下单→签到→早退→爽约→停权→申诉回滚
```

对应 PPT 三个验收判据：跑得起来（本节 30 分钟复现）、说得清楚（随机抽函数见 docs/ai-log.md 每条的"为什么这样写"）、留得下证据（三份测试脚本输出 + Git 分支记录）。

## 6. 常见错误排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 后端启动即退出 `时隙生成失败` | MySQL 未启动 / .env 密码错 / init.sql 没执行 | 先跑 `mysql -u root -p < server/sql/init.sql`，再核对 .env |
| 小程序一直"网络错误" | BASE_URL 不通 | 模拟器确认后端已启动；真机预览改 utils/config.js 的 BASE_URL 为电脑局域网 IP |
| 小程序报"未登录或登录已过期" | 演示登录失败（后端没起） | 启动后端后重进页面，演示账号自动登录 |
| 50 并发压测成功数不是 1 | 库里有残留占用或窗口与压测时段重合 | 重新执行 init.sql 清库后重跑 |
| 管理后台登录后空白 | 后端 3000 未启动 | 先起后端；Vite 已配 /api 代理，无需改 CORS |
| 签到码总是错误 | start_at 日期与签到码生成日期不一致 | 签到码按预约日期日盐生成；管理后台"签到码"接口取当日值 |
| 时间显示差 8 小时 | 连接池 dateStrings/timezone 配置被改动 | 保持 src/db.js 中 `dateStrings: true, timezone: '+08:00'` |

## 7. 业务规则卡（本组参数，学期内不更换）

| # | 参数 | 取值 | 落点 |
| --- | --- | --- | --- |
| C-01 | 最小预约粒度 | 30 分钟 | slots 切片 + validateRange |
| C-02 | 单次最长时长 | 2.5 小时 | validateRange（3003） |
| C-03 | 相邻时段允许紧邻 | 半开区间严格不等号 | conflict.overlaps（禁用 BETWEEN） |
| C-04 | 提前预约窗口 | 5 天 | validateRange（3002）+ 时隙生成 |
| C-05 | 未签到自动释放 | 10 分钟 | checkin_deadline + jobs/release.js |
| C-06 | 爽约停权 | 2 次停 14 天 | credit.markNoShow |
| C-07 | 信用分门槛 | <60 不可预约（自设） | booking 事务内校验（2003） |

## 8. 差异化声明（防同质化）

1. 规则卡六项参数独立取值，不与课程示例（20 分钟/3 小时/需间隔 15 分钟/3 天/15 分钟/2 次停 7 天）重合；
2. "允许紧邻"：冲突判定半开区间严格不等号，相邻边界用例预期与"需间隔"方案整体相反；
3. 冲突拒绝时返回"最近 3 个可约时段推荐"（3004 + suggestions），把拒绝变成引导；
4. 并发下单：事务内对时隙行 `SELECT ... FOR UPDATE`，粒度到时隙而非整场（对比说明见 docs/ai-log.md 第 2 条）；
5. 签到码按"场地+日期+密钥"日盐哈希，隔日作废防截图重放；签到页 10 分钟倒计时；
6. "提前结束"规则：已签到用户可主动早退，剩余时段立即回池，本次记守约 +2；
7. AI 找位助手：LLM 只抽槽位（缺就追问），可用性一律 SQL 计算；LLM 未配置/超时自动降级本地规则解析，并在 ai_queries 表全量留痕；
8. 视觉基调：暖白底、近黑文字、大留白、卡片化圆角、无渐变（新式茶饮小程序的克制与温度）。

## 9. 分支策略与提交记录

- `main`：主干，保持可运行；作业二按阶段走功能分支后合并：
  - `feat/s2-backend`（数据库 + API + 任务 + 测试）
  - `feat/s2-miniprogram`（6 页学生端）
  - `feat/s2-admin`（Vue 管理端 6 模块）
  - `feat/s2-docs`（README / 接口文档 / 数据库设计 / AI 日志）
- 提交信息格式 `feat|fix|test|docs: 一句话说明`。
