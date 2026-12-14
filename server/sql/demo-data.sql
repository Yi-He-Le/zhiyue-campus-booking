-- ============================================================
-- 智约 · 部署环境初始化数据（作业三交付物 5）
-- 何佳乐 2024030202034 · 独立成组
--
-- 用途：线上/演示环境初始化，保证演示时页面不是空的（作业三要求）。
-- 执行顺序：先 init.sql 建库建表 + 启动后端（自动播种演示账号），再执行本脚本。
--   mysql -u root -p zhiyue < server/sql/demo-data.sql
--
-- 内容（对齐作业三"初始化数据"要求，数量以《上线记录单》模板为准：不少于 3 个场地）：
--   场地：3 个 —— 研讨室 / 自习区 / 球场，覆盖不同类型
--   时段规则：5 条 —— 3 条开放时段规则（各场地不同开放窗口）+ 2 条维护窗口
--   历史预约：10 条 —— 覆盖 已完成/已取消/爽约/已驳回 四种状态，
--            时间分布在过去 10 天，让统计与管理端列表有真实历史可看
--
-- 注意：本脚本会清空场地/时隙/预约/维护数据后写入演示集（用户账号不受影响）。
--       开发/压测环境请用 init.sql 的完整 8 场地数据，勿执行本脚本。
-- ============================================================
USE zhiyue;
SET FOREIGN_KEY_CHECKS = 0;

-- 清空旧演示数据（保留 users：演示账号由后端启动时播种）
DELETE FROM booking_slots;
DELETE FROM bookings;
DELETE FROM slots;
DELETE FROM venue_maintenance;
DELETE FROM venues;

-- ------------------------------------------------------------
-- 1. 场地（7 个，覆盖四种类型 + 需审批/即约两种下单路径）
-- ------------------------------------------------------------
INSERT INTO venues (id, code, name, type, location, capacity, need_approval, status, open_from, open_to, image_url) VALUES
(1, 'SEM-101', '明理楼 101 研讨室',  'seminar_room', '明理楼 1 层', 8, 0, 'open', '08:00:00', '22:00:00', 'http://116.62.46.241/uploads/venue-image/20261213/venue-sem101.jpg'),
(2, 'STU-201', '图书馆二楼自习区',   'study_seat',   '图书馆 2 层', 1, 0, 'open', '07:00:00', '23:00:00', 'http://116.62.46.241/uploads/venue-image/20261213/venue-stu201.jpg'),
(3, 'CRT-A',   '东区篮球场 A',       'sport_court',  '东区运动场',  10, 0, 'open', '06:30:00', '21:30:00', 'http://116.62.46.241/uploads/venue-image/20261213/venue-crt-a.jpg'),
(4, 'SEM-302', '明理楼 302 研讨室',  'seminar_room', '明理楼 3 层', 12, 1, 'open', '08:00:00', '21:30:00', 'http://116.62.46.241/uploads/venue-image/20261214/venue-sem302.jpg'),
(5, 'STU-301', '图书馆三楼静音自习区', 'study_seat', '图书馆 3 层', 1, 0, 'open', '07:00:00', '23:00:00', 'http://116.62.46.241/uploads/venue-image/20261214/venue-stu301.jpg'),
(6, 'CRT-B',   '西区网球场 B',       'sport_court',  '西区运动场',   4, 0, 'open', '06:30:00', '21:00:00', 'http://116.62.46.241/uploads/venue-image/20261214/venue-crt-b.jpg'),
(7, 'PIA-102', '艺术楼琴房 P-102',   'piano_room',   '艺术楼 1 层',  2, 1, 'open', '09:00:00', '21:00:00', 'http://116.62.46.241/uploads/venue-image/20261214/venue-pia102.jpg');

-- ------------------------------------------------------------
-- 2. 维护窗口（3 条历史/当前 + 3 条未来，覆盖新旧场地）
--    开放时段规则即各场地的 open_from/open_to，无需另建表
-- ------------------------------------------------------------
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason) VALUES
(1, DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY) + INTERVAL 2 HOUR, '投影仪检修'),
(1, DATE_ADD(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 1 DAY) + INTERVAL 3 HOUR, '期末消毒通风');

INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 1 DAY) + INTERVAL 2 HOUR, '球网与灯光检修'
  FROM venues WHERE code = 'CRT-B';
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(NOW(), INTERVAL 2 DAY), DATE_ADD(NOW(), INTERVAL 2 DAY) + INTERVAL 3 HOUR, '钢琴调律与踏瓣检修'
  FROM venues WHERE code = 'PIA-102';
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(NOW(), INTERVAL 3 DAY), DATE_ADD(NOW(), INTERVAL 3 DAY) + INTERVAL 2 HOUR, '楼层消毒通风'
  FROM venues WHERE code = 'STU-301';

-- ------------------------------------------------------------
-- 3. 历史预约（10 条，全部在过去 10 天）
--    user 一律用子查询定位演示学生，避免依赖自增 ID
-- ------------------------------------------------------------
INSERT INTO bookings (booking_no, user_id, venue_id, start_at, end_at, status, source, need_approval, checked_in_at, cancel_reason, created_at) VALUES
-- 已完成 ×5（签到并按时使用）
('ZY26H001', (SELECT id FROM users WHERE student_no='2024030202034'), 1, DATE_SUB(NOW(), INTERVAL 9 DAY),  DATE_SUB(NOW(), INTERVAL 9 DAY)  + INTERVAL 90 MINUTE, 'COMPLETED', 'manual', 0, DATE_SUB(NOW(), INTERVAL 9 DAY),  NULL, DATE_SUB(NOW(), INTERVAL 10 DAY)),
('ZY26H002', (SELECT id FROM users WHERE student_no='2024030202034'), 2, DATE_SUB(NOW(), INTERVAL 8 DAY),  DATE_SUB(NOW(), INTERVAL 8 DAY)  + INTERVAL 120 MINUTE, 'COMPLETED', 'ai',     0, DATE_SUB(NOW(), INTERVAL 8 DAY),  NULL, DATE_SUB(NOW(), INTERVAL 9 DAY)),
('ZY26H003', (SELECT id FROM users WHERE student_no='2024030202034'), 3, DATE_SUB(NOW(), INTERVAL 6 DAY),  DATE_SUB(NOW(), INTERVAL 6 DAY)  + INTERVAL 60 MINUTE, 'COMPLETED', 'manual', 0, DATE_SUB(NOW(), INTERVAL 6 DAY),  NULL, DATE_SUB(NOW(), INTERVAL 7 DAY)),
('ZY26H004', (SELECT id FROM users WHERE student_no='2024030202034'), 2, DATE_SUB(NOW(), INTERVAL 4 DAY),  DATE_SUB(NOW(), INTERVAL 4 DAY)  + INTERVAL 90 MINUTE, 'COMPLETED', 'manual', 0, DATE_SUB(NOW(), INTERVAL 4 DAY),  NULL, DATE_SUB(NOW(), INTERVAL 5 DAY)),
('ZY26H005', (SELECT id FROM users WHERE student_no='2024030202034'), 3, DATE_SUB(NOW(), INTERVAL 2 DAY),  DATE_SUB(NOW(), INTERVAL 2 DAY)  + INTERVAL 150 MINUTE, 'COMPLETED', 'ai',     0, DATE_SUB(NOW(), INTERVAL 2 DAY),  NULL, DATE_SUB(NOW(), INTERVAL 3 DAY)),
-- 已取消 ×2（学生主动释放）
('ZY26H006', (SELECT id FROM users WHERE student_no='2024030202034'), 1, DATE_SUB(NOW(), INTERVAL 5 DAY),  DATE_SUB(NOW(), INTERVAL 5 DAY)  + INTERVAL 60 MINUTE, 'CANCELLED', 'manual', 0, NULL, '课程调撞，主动取消', DATE_SUB(NOW(), INTERVAL 6 DAY)),
('ZY26H007', (SELECT id FROM users WHERE student_no='2024030202034'), 3, DATE_SUB(NOW(), INTERVAL 1 DAY),  DATE_SUB(NOW(), INTERVAL 1 DAY)  + INTERVAL 30 MINUTE, 'CANCELLED', 'manual', 0, NULL, '临时有事，及时释放给同学', DATE_SUB(NOW(), INTERVAL 2 DAY)),
-- 爽约 ×2（超时未签到被定时任务自动释放）
('ZY26H008', (SELECT id FROM users WHERE student_no='2024030202034'), 1, DATE_SUB(NOW(), INTERVAL 7 DAY),  DATE_SUB(NOW(), INTERVAL 7 DAY)  + INTERVAL 60 MINUTE, 'NO_SHOW', 'manual', 0, NULL, NULL, DATE_SUB(NOW(), INTERVAL 8 DAY)),
('ZY26H009', (SELECT id FROM users WHERE student_no='2024030202034'), 3, DATE_SUB(NOW(), INTERVAL 3 DAY),  DATE_SUB(NOW(), INTERVAL 3 DAY)  + INTERVAL 30 MINUTE, 'NO_SHOW', 'ai',     0, NULL, NULL, DATE_SUB(NOW(), INTERVAL 4 DAY)),
-- 已驳回 ×1（需审批场景被管理员驳回，历史留痕）
('ZY26H010', (SELECT id FROM users WHERE student_no='2024030202034'), 1, DATE_SUB(NOW(), INTERVAL 1 DAY),  DATE_SUB(NOW(), INTERVAL 1 DAY)  + INTERVAL 120 MINUTE, 'REJECTED', 'manual', 0, NULL, '与考试周封楼公告冲突', DATE_SUB(NOW(), INTERVAL 2 DAY));

SET FOREIGN_KEY_CHECKS = 1;

-- 校验：应输出 venue=3, maintenance=2, bookings=10
SELECT (SELECT COUNT(*) FROM venues) AS venues,
       (SELECT COUNT(*) FROM venue_maintenance) AS maintenance_rules,
       (SELECT COUNT(*) FROM bookings) AS bookings;
