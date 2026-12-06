-- =============================================================
-- 升级脚本：作业三（集成发布）新增对象存储相关字段
-- 适用：已按旧版 init.sql 建库的环境（全新环境直接执行 init.sql 即可，无需本脚本）
-- 幂等性：MySQL 8.0 尚无 IF NOT EXISTS 语法用于列，重复执行会报 1060，
--         报"Duplicate column"即为已升级过，可忽略。
-- =============================================================

-- 场地图片（管理后台上传，对象存储 URL）
ALTER TABLE venues ADD COLUMN image_url VARCHAR(500) NULL
  COMMENT '场地图片（对象存储 URL，二进制不进数据库）' AFTER need_approval;

-- 签到现场照片（学生签到后上传，对象存储 URL）
ALTER TABLE bookings ADD COLUMN checkin_photo_url VARCHAR(500) NULL
  COMMENT '签到现场照片（对象存储 URL，二进制不进数据库）' AFTER checked_in_at;
