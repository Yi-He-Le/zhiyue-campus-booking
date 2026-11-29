# 学生端小程序（miniprogram）

原生小程序（无第三方 UI 库），6 页闭环：slot-query（含 AI 找位助手）/ booking / check-in / my-bookings / appeal / credit。

- 微信开发者工具导入本目录，AppID 选"测试号"即可（project.config.json 已留 touristappid 占位）
- 详情 → 本地设置 → 勾选"不校验合法域名、TLS 及 HTTPS 证书"
- 后端地址在 `utils/config.js`：模拟器 localhost:3000；真机预览改电脑局域网 IP
- 演示账号自动登录：2024030202034 / demo123
- 视觉基调：暖白底、近黑文字、大留白、卡片化圆角、无渐变（差异化声明见根 README 第 8 节）
