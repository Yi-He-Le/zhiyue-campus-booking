/**
 * 规则卡参数（业务规则卡确认单 No.158，学期内不更换）
 * 所有取值只在这一处定义；改参数 = 改这里 + 需求说明书，两边必须同步。
 */
require('dotenv').config();

module.exports = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'zhiyue',
    connectionLimit: 10,
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-secret',
  checkinSecret: process.env.CHECKIN_SECRET || 'dev-checkin-secret',

  // ---- 业务规则卡（何佳乐 / 158 组差异化取值）----
  // 默认值即规则卡取值；同时支持用环境变量覆盖（RULE_*），答辩"参数扰动"时
  // 改 server/.env 里的 RULE_* 并重启服务即可，不用改代码（不配则用默认值）。
  rules: {
    granularityMin: Number(process.env.RULE_GRANULARITY_MIN || 30), // C-01 最小预约粒度 30 分钟
    maxHours: Number(process.env.RULE_MAX_HOURS || 2.5),            // C-02 单次最长时长 2.5 小时
    adjacentAllowed: true,                                          // C-03 相邻时段允许紧邻（半开区间 [start,end)）
    advanceDays: Number(process.env.RULE_ADVANCE_DAYS || 5),        // C-04 提前预约窗口 5 天（含今天）
    autoReleaseMin: Number(process.env.RULE_AUTO_RELEASE_MIN || 10), // C-05 未签到自动释放 10 分钟
    noShowLimit: Number(process.env.RULE_NO_SHOW_LIMIT || 2),       // C-06 爽约 2 次触发停权
    suspendDays: Number(process.env.RULE_SUSPEND_DAYS || 14),       // C-06 停权时长 14 天
    creditFloor: Number(process.env.RULE_CREDIT_FLOOR || 60),       // 自设约束 C-07：信用分低于 60 不可下单
    dayOpen: process.env.RULE_DAY_OPEN || '08:00',                  // 场地默认开放起（venues 表可逐场地覆盖）
    dayClose: process.env.RULE_DAY_CLOSE || '22:00',
  },

  // ---- 对象存储（作业三任务 6：签到照片、场地图片，二进制不进数据库）----
  // driver=local 本地磁盘（默认，开发环境）；cos=腾讯云 COS/微信云托管；oss=阿里云 OSS
  storage: {
    driver: process.env.STORAGE_DRIVER || 'local',
    publicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL || '',
    cosSecretId: process.env.COS_SECRET_ID || '',
    cosSecretKey: process.env.COS_SECRET_KEY || '',
    cosBucket: process.env.COS_BUCKET || '',
    cosRegion: process.env.COS_REGION || '',
    ossRegion: process.env.OSS_REGION || '',
    ossAccessKeyId: process.env.OSS_ACCESS_KEY_ID || '',
    ossAccessKeySecret: process.env.OSS_ACCESS_KEY_SECRET || '',
    ossBucket: process.env.OSS_BUCKET || '',
    maxImageMB: 5, // 单张图片上限，防滥用
  },

  // ---- AI 找位助手（可选外部 LLM；不配置则规则解析降级）----
  ai: {
    apiUrl: process.env.AI_API_URL || '',
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || '',
    timeoutMs: 6000,        // 超时即降级（PPT：模型挂了核心功能照样能用）
  },
};
