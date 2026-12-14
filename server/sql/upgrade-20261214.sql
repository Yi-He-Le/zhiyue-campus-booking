-- =============================================================
-- 2026-12-14 演示数据扩充（可重复执行）
--   1) 场地从 3 个扩到 7 个：补研讨室 2 个 / 自习区 / 网球场 / 琴房
--      覆盖四种类型，便于演示「类型筛选」与「需审批 · 即约即用」两种下单路径
--   2) 新场地各配维护窗口，保证「维护窗口内不可约」在新场地上同样可演示
--   3) 演示学生账号信用分与停权状态校正（原来 52 分被停权到 2026-12-28，
--      导致无法下单演示；校正记一条信用流水，保持可追溯）
--   时隙无需手工造：GET /api/venues 会按各场地 open_from/open_to 惰性补未来 5 天
-- =============================================================
SET NAMES utf8mb4;

-- ---------- 1. 新增 4 个场地 ----------
INSERT INTO venues (code, name, type, location, capacity, need_approval, status, open_from, open_to, image_url) VALUES
  ('SEM-302', '明理楼 302 研讨室',     'seminar_room', '明理楼 3 层',   12, 1, 'open', '08:00:00', '21:30:00',
   'http://116.62.46.241/uploads/venue-image/20261214/venue-sem302.jpg'),
  ('STU-301', '图书馆三楼静音自习区',   'study_seat',   '图书馆 3 层',    1, 0, 'open', '07:00:00', '23:00:00',
   'http://116.62.46.241/uploads/venue-image/20261214/venue-stu301.jpg'),
  ('CRT-B',   '西区网球场 B',          'sport_court',  '西区运动场',     4, 0, 'open', '06:30:00', '21:00:00',
   'http://116.62.46.241/uploads/venue-image/20261214/venue-crt-b.jpg'),
  ('PIA-102', '艺术楼琴房 P-102',      'piano_room',   '艺术楼 1 层',    2, 1, 'open', '09:00:00', '21:00:00',
   'http://116.62.46.241/uploads/venue-image/20261214/venue-pia102.jpg')
ON DUPLICATE KEY UPDATE
  name          = VALUES(name),
  type          = VALUES(type),
  location      = VALUES(location),
  capacity      = VALUES(capacity),
  need_approval = VALUES(need_approval),
  status        = VALUES(status),
  open_from     = VALUES(open_from),
  open_to       = VALUES(open_to),
  image_url     = VALUES(image_url);

-- ---------- 2. 新场地的维护窗口（各 1 条，均为未来时间） ----------
DELETE FROM venue_maintenance WHERE reason IN ('钢琴调律与踏瓣检修', '球网与灯光检修', '楼层消毒通风');
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(CURDATE(), INTERVAL 2 DAY) + INTERVAL 9 HOUR,
            DATE_ADD(CURDATE(), INTERVAL 2 DAY) + INTERVAL 12 HOUR, '钢琴调律与踏瓣检修'
  FROM venues WHERE code = 'PIA-102';
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(CURDATE(), INTERVAL 1 DAY) + INTERVAL 7 HOUR,
            DATE_ADD(CURDATE(), INTERVAL 1 DAY) + INTERVAL 9 HOUR, '球网与灯光检修'
  FROM venues WHERE code = 'CRT-B';
INSERT INTO venue_maintenance (venue_id, start_at, end_at, reason)
SELECT id, DATE_ADD(CURDATE(), INTERVAL 3 DAY) + INTERVAL 14 HOUR,
            DATE_ADD(CURDATE(), INTERVAL 3 DAY) + INTERVAL 16 HOUR, '楼层消毒通风'
  FROM venues WHERE code = 'STU-301';

-- ---------- 3. 演示学生账号：解除停权 + 信用分校准 ----------
-- 先补一条信用流水（delta = 目标分 - 当前分），再改用户主表，保证账实相符
INSERT INTO credit_logs (user_id, booking_id, delta, reason)
SELECT id, NULL, 100 - credit_score, '管理员解除停权并校准信用分（演示环境）'
  FROM users
 WHERE student_no = '2024000000022'
   AND (credit_score <> 100 OR suspended_until IS NOT NULL);

UPDATE users
   SET credit_score = 100,
       no_show_count = 0,
       suspended_until = NULL
 WHERE student_no = '2024000000022';
