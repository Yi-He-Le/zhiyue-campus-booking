const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool, BizError } = require('../db');

/** 签发 JWT：只放 id 与 role，越权判定一律回库查实时状态（停权/信用）。 */
function sign(user) {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: '7d' });
}

async function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new BizError(1002, '未登录或登录已过期'));
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch (e) {
    // 只有验签/过期失败才归为 1002，避免把后面的数据库异常也误报成"登录过期"
    return next(new BizError(1002, '未登录或登录已过期'));
  }
  try {
    const [rows] = await pool.query('SELECT id, student_no, name, role, credit_score, no_show_count, suspended_until FROM users WHERE id = ?', [payload.id]);
    if (!rows.length) return next(new BizError(1002, '账号不存在，请重新登录'));
    req.user = rows[0];
    next();
  } catch (e) {
    next(e);
  }
}

function roleRequired(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new BizError(1003, '无权限执行该操作'));
    }
    next();
  };
}

/** 学生只能碰自己的数据（PPT：权限表写不清的组会做出越权的事）。 */
function assertOwnership(req, resourceUserId) {
  if (req.user.role === 'student' && Number(resourceUserId) !== Number(req.user.id)) {
    throw new BizError(3007, '只能操作自己的预约');
  }
}

module.exports = { sign, authRequired, roleRequired, assertOwnership };
