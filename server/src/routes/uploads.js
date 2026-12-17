/**
 * 上传接口（作业三任务 6）。multipart/form-data，内存暂存后写入对象存储，
 * 数据库只存 URL——二进制绝不入库。
 *   POST /api/uploads/checkin-photo   学生：签到后上传现场照片（绑定自己的预约单）
 *   POST /api/uploads/venue-image     管理员：场地图片（场地管理模块展示）
 */
const express = require('express');
const multer = require('multer');
const path = require('path');
const { pool, ok, BizError } = require('../db');
const { authRequired, roleRequired } = require('../middleware/auth');
const storage = require('../services/storage');
const cfg = require('../config');

const upload = multer({
  storage: multer.memoryStorage(), // 只进内存，落盘交给存储适配器
  limits: { fileSize: cfg.storage.maxImageMB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return cb(new BizError(1001, '仅支持 jpg/png/webp 图片'));
    }
    cb(null, true);
  },
});

const router = express.Router();
router.use(authRequired);

/** 上传签到照片：必须是本人的、已签到（CHECKED_IN）的单；重复上传覆盖旧照片。 */
router.post('/uploads/checkin-photo', upload.single('photo'), async (req, res, next) => {
  try {
    if (!req.file) throw new BizError(1001, '缺少照片文件（字段名 photo）');
    const bookingId = Number(req.body.booking_id);
    if (!bookingId) throw new BizError(1001, '缺少 booking_id');
    const [rows] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
    const b = rows[0];
    if (!b) throw new BizError(3008, '预约单不存在');
    if (b.user_id !== req.user.id) throw new BizError(3007, '只能操作自己的预约');
    if (b.status !== 'CHECKED_IN') throw new BizError(3008, '仅在签到后可上传现场照片');

    const { url } = await storage.saveImage(req.file.buffer, req.file.mimetype, 'checkin-photo');
    // 条件更新：上传期间若已提前结束/到点完成，不再把状态已变的单补上照片
    const [upd] = await pool.query(
      "UPDATE bookings SET checkin_photo_url = ? WHERE id = ? AND status = 'CHECKED_IN'",
      [url, bookingId]
    );
    if (!upd.affectedRows) throw new BizError(3008, '仅在签到后可上传现场照片');
    ok(res, { booking_id: bookingId, photo_url: url }, '签到照片已保存');
  } catch (e) { next(e); }
});

/** 上传/更换场地图片：场地管理员、学院管理员。 */
router.post('/uploads/venue-image', roleRequired('venue_admin', 'college_admin'),
  upload.single('image'), async (req, res, next) => {
    try {
      if (!req.file) throw new BizError(1001, '缺少图片文件（字段名 image）');
      const venueId = Number(req.body.venue_id);
      if (!venueId) throw new BizError(1001, '缺少 venue_id');
      const [rows] = await pool.query('SELECT id FROM venues WHERE id = ?', [venueId]);
      if (!rows.length) throw new BizError(2008, '场地不存在');

      const { url } = await storage.saveImage(req.file.buffer, req.file.mimetype, 'venue-image');
      await pool.query('UPDATE venues SET image_url = ? WHERE id = ?', [url, venueId]);
      ok(res, { venue_id: venueId, image_url: url }, '场地图片已保存');
    } catch (e) { next(e); }
  });

module.exports = router;
