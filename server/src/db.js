const mysql = require('mysql2/promise');
const config = require('./config');

/**
 * 统一连接池。
 * 为什么用 mysql2/promise 而不是回调版：
 * 预约下单必须用事务（conn.beginTransaction），promise API 能用
 * try/catch + finally(conn.release) 把"锁住了却没释放"的风险压到最低。
 */
const pool = mysql.createPool({
  ...config.db,
  // 关键配置：DATETIME 以 "YYYY-MM-DD HH:mm:ss" 字符串返回并按东八区解释。
  // 否则 mysql2 会转成 UTC ISO 串，前端展示与签到时限判断都会错 8 小时。
  dateStrings: true,
  timezone: '+08:00',
});

/** 统一响应包装：{code, message, data}。code=0 即成功。 */
function ok(res, data = null, message = 'ok') {
  return res.json({ code: 0, message, data });
}

/** 业务失败：HTTP 仍 200，用业务码区分（错误码表见 docs/接口文档.md）。 */
function fail(res, code, message, extra = null) {
  return res.json({ code, message, data: extra });
}

class BizError extends Error {
  constructor(code, message, extra = null) {
    super(message);
    this.code = code;
    this.extra = extra;
  }
}

/** 路由内抛 BizError 统一被兜住，避免每个 handler 手写 try/catch。 */
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err instanceof BizError) {
    return res.json({ code: err.code, message: err.message, data: err.extra });
  }
  // 上传相关：文件头不是图片（storage 抛 bizCode）/ 超过大小限制（MulterError）
  if (err && err.bizCode) {
    return res.json({ code: err.bizCode, message: err.message || '文件不符合要求', data: null });
  }
  if (err && err.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? `图片不能超过 ${config.storage.maxImageMB}MB`
      : '上传文件不符合要求（请使用字段名 photo / image 上传单张 jpg/png/webp）';
    return res.json({ code: 1001, message, data: null });
  }
  console.error('[unexpected]', err);
  return res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
}

module.exports = { pool, ok, fail, BizError, errorHandler };
