# 智约 · 校园共享空间预约平台

> 专业基础实践 · 作业一（项目准备）工程准备交付物
> 作者：何佳乐（学号 2024030202034） · 2026—2027 学年第一学期
> Git 仓库地址：https://github.com/Yi-He-Le/zhiyue-campus-booking

「智约」把校园里最难约的资源——研讨室、自习位、球场、琴房——变成可预约、可释放、可追责的数字化资产。学生在微信小程序完成查空档、下单、签到、取消与申诉；管理员在 Vue 后台完成场地维护、审批、爽约治理与利用率分析。

## 1. 业务规则卡（本组参数，学期内不更换）

| # | 参数 | 取值 | 单位／说明 |
| --- | --- | --- | --- |
| 1 | 最小预约粒度 | 30 | 分钟 |
| 2 | 单次最长时长 | 2.5 | 小时（= 5 个时隙，与粒度整除） |
| 3 | 相邻时段 | 允许紧邻 | 判定用半开区间严格不等号，见 `docs/` 需求说明书 C-04 |
| 4 | 提前预约窗口 | 5 | 天 |
| 5 | 未签到自动释放 | 10 | 分钟 |
| 6 | 爽约停权 | 2 次，停 14 | 天 |

## 2. 技术栈

- **学生端**：微信小程序（原生，无第三方 UI 库依赖）
- **管理端**：Vue 3 + Vite + Element Plus
- **后端**：Node.js（Express）+ MySQL 8，PM2 常驻
- **部署**：公有云单机部署（后端 + MySQL + Nginx 同机），对象文件存服务器本地磁盘

## 3. 目录结构

```
zhiyue-campus-booking/
├── miniprogram/          # 学生端小程序
│   ├── pages/            # 6 页：slot-query / booking / check-in / my-bookings / appeal / credit
│   ├── components/
│   └── utils/
├── admin-web/            # 管理端（Vue 3 + Element Plus）
│   └── src/views/        # 6 模块：venues / approvals / users / no-shows / stats / logs
├── server/               # 后端 API
│   ├── src/routes/       # 按资源拆分：slots / bookings / venues / admin / credit
│   ├── src/jobs/         # 定时任务：未签到自动释放（每分钟扫描，幂等）
│   ├── src/middleware/   # JWT 鉴权、角色校验、数据归属校验
│   └── sql/              # 建表与初始化脚本
├── docs/                 # 需求说明书、业务规则卡、用例清单、原型导出 PDF
├── deploy/               # 部署脚本：nginx.conf、PM2 配置、建库脚本
└── README.md
```

## 4. 分支策略

- `main`：主干，始终保持可运行、可演示；合并自功能分支
- `feat/<阶段>-<主题>`：功能分支，如 `feat/s1-slot-model`（时隙模型）、`feat/s2-conflict-check`（冲突判定）、`feat/s3-checkin-qrcode`（扫码签到）
- 提交信息格式：`feat|fix|docs|test: 一句话说明`，保证 Git 记录能看出谁在哪周做了什么（对应考核"留得下证据"）

## 5. 本地运行（30 分钟内可复现）

```bash
# 1. 克隆
git clone https://github.com/Yi-He-Le/zhiyue-campus-booking.git && cd zhiyue-campus-booking

# 2. 数据库（MySQL 8）
mysql -u root -p < server/sql/init.sql     # 建库、建表、写入演示数据

# 3. 后端
cd server && npm install
cp .env.example .env                       # 填数据库连接
npm run dev                                # 默认 http://localhost:3000

# 4. 管理端
cd admin-web && npm install && npm run dev # 默认 http://localhost:5173

# 5. 小程序
# 微信开发者工具导入 miniprogram/，填入 AppID，
# 详情 → 本地设置 → 勾选"不校验合法域名、TLS 及 HTTPS 证书"
```

> 注：第 2—5 步对应编码阶段内容，当前仓库为作业一（项目准备）版本，`miniprogram/`、`admin-web/`、`server/` 目录暂为空壳（含规划说明），编码阶段按上述结构填充。

## 6. 验收要点（对照 PPT 硬性要求）

- **跑得起来**：本地按第 5 节跑通；验收当天由后端/管理端提供线上地址
- **说得清楚**：仓库随机抽三个函数，5 分钟讲清输入、边界、为什么这样写；核心判定在 `server/src/services/conflict.js`（半开区间冲突判定）与 `server/src/jobs/release.js`（自动释放）
- **留得下证据**：`docs/` 下需求说明书含 8 条编号约束与 25 条验收用例（正常 5 / 边界 11 / 并发 1 / 权限 4 / 状态 4）；压测脚本 `server/test/load.js`，50 并发恰好 1 条成功

## 7. 差异化声明

与常见实现方案的差异点（详见需求说明书）：

1. 规则卡六项参数独立取值（30 分钟／2.5 小时／允许紧邻／5 天／10 分钟／2 次停 14 天），不与课程示例值及常见组合重合；
2. 相邻时段"允许紧邻"：冲突判定使用半开区间严格不等号，禁止 BETWEEN，边界用例预期结果与"需间隔"方案整体相反；
3. 冲突返回附"最近 3 个可用时段推荐"，把拒绝变成下一步引导；
4. 并发下单使用场地行级锁事务（SELECT ... FOR UPDATE），不用"先查后插"；
5. 签到页内置 10 分钟倒计时 + 二维码当日盐值防截图重放；
6. 视觉基调：暖白底、近黑文字、大留白、卡片化圆角、无渐变，参考新式茶饮小程序的克制与温度（可交互原型见 `docs/智约-原型.html`）。
