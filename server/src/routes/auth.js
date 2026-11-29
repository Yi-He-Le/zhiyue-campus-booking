const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, ok, BizError } = require('../db');
const { sign, authRequired } = require('../middleware/auth');

const router = express.Router();

/** 登录。密码错误不区分"用户不存在/密码错误"，防撞库探测。 */
router.post('/login', async (req, res, next) => {
  try {
    const { student_no, password } = req.body || {};
    if (!student_no || !password) throw new BizError(1001, '学号与密码不能为空');
    const [rows] = await pool.query('SELECT * FROM users WHERE student_no = ?', [student_no]);
    const u = rows[0];
    if (!u || !bcrypt.compareSync(password, u.password_hash)) {
      throw new BizError(2001, '学号或密码错误');
    }
    ok(res, {
      token: sign(u),
      user: { id: u.id, student_no: u.student_no, name: u.name, role: u.role },
    });
  } catch (e) { next(e); }
});

/** 注册（学生角色，演示环境开放）。 */
router.post('/register', async (req, res, next) => {
  try {
    const { student_no, name, password } = req.body || {};
    if (!student_no || !name || !password) throw new BizError(1001, '学号、姓名、密码不能为空');
    if (String(password).length < 6) throw new BizError(1001, '密码至少 6 位');
    const hash = bcrypt.hashSync(password, 10);
    try {
      const [ins] = await pool.query(
        "INSERT INTO users (student_no, name, password_hash, role) VALUES (?,?,?,'student')",
        [student_no, name, hash]
      );
      ok(res, { id: ins.insertId });
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw new BizError(2001, '该学号已注册');
      throw e;
    }
  } catch (e) { next(e); }
});

/** 当前用户信息（含信用与停权状态，页面据此渲染禁用态）。 */
router.get('/me', authRequired, async (req, res, next) => {
  try {
    ok(res, {
      id: req.user.id,
      student_no: req.user.student_no,
      name: req.user.name,
      role: req.user.role,
      credit_score: req.user.credit_score,
      no_show_count: req.user.no_show_count,
      suspended_until: req.user.suspended_until,
    });
  } catch (e) { next(e); }
});

module.exports = router;
