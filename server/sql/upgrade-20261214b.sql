-- ============================================================
-- 演示数据包 B：给「同学甲 2024000000033」补齐可演示的各类状态
-- 背景：该账号原有 7 条 COMPLETED + 1 条 CANCELLED，缺 PENDING(待审批)、
--       CONFIRMED(待签到)、CHECKED_IN(使用中)、NO_SHOW(爽约/可申诉)，
--       答辩时切到该账号只能看到"全是已完成"，演示不出审批与申诉。
--
-- 特点：
--   1) 幂等：只清理本包前缀 ZYDEMOA，不动其它演示历史；
--   2) 时间相对 CURDATE()/NOW() 计算，答辩当天重跑一次即可刷新为"今天"；
--   3) 占用时隙前先判断是否已被其它活跃单占用，冲突就跳过（不会造成超卖假象）。
-- 用法：mysql zhiyue < upgrade-20261214b.sql
-- ============================================================

SET @uid      := (SELECT id FROM users    WHERE student_no = '2024000000033');
SET @v_sem101 := (SELECT id FROM venues   WHERE code = 'SEM-101');
SET @v_stu201 := (SELECT id FROM venues   WHERE code = 'STU-201');
SET @v_sem302 := (SELECT id FROM venues   WHERE code = 'SEM-302');

-- ---------- 0. 清理本包旧数据（顺序：关系表 → 申诉 → 流水 → 预约） ----------
DELETE FROM booking_slots
 WHERE booking_id IN (SELECT id FROM bookings WHERE booking_no LIKE 'ZYDEMOA%');
DELETE a FROM appeals a JOIN bookings b ON b.id = a.booking_id
 WHERE b.booking_no LIKE 'ZYDEMOA%';
DELETE FROM credit_logs WHERE user_id = @uid AND reason LIKE '【演示包】%';
DELETE FROM bookings WHERE booking_no LIKE 'ZYDEMOA%';

-- ---------- 1. 关键时间点 ----------
-- 使用中：取"当前正在进行的时段"，取不到（闭馆后）就退回今天 21:30
SET @ci_start := IFNULL(
  (SELECT start_at FROM slots
    WHERE venue_id = @v_sem101 AND start_at <= NOW() AND end_at > NOW() LIMIT 1),
  TIMESTAMP(CURDATE(), '21:30:00'));
SET @ci_end := DATE_ADD(@ci_start, INTERVAL 30 MINUTE);

-- 待签到：今天下一个还没开始的时段（自习区开到 23:00，取不到就明天 09:00）
SET @nx_start := IFNULL(
  (SELECT start_at FROM slots
    WHERE venue_id = @v_stu201 AND start_at > NOW()
      AND start_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
    ORDER BY start_at LIMIT 1),
  TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '09:00:00'));
SET @nx_end := DATE_ADD(@nx_start, INTERVAL 30 MINUTE);

-- 待审批：明天 16:00-17:00 研讨室（need_approval=1）
SET @pd_start := TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '16:00:00');
SET @pd_end   := DATE_ADD(@pd_start, INTERVAL 1 HOUR);

-- 爽约：两天前 10:00-11:00（已过签到时限，可申诉）
SET @ns_start := TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 2 DAY), '10:00:00');
SET @ns_end   := DATE_ADD(@ns_start, INTERVAL 1 HOUR);

-- ---------- 2. 四张单 ----------
INSERT INTO bookings
  (booking_no, user_id, venue_id, start_at, end_at, status, source, need_approval,
   checkin_deadline, checked_in_at, created_at)
VALUES
  -- 使用中：已签到，结束时间还没到 → 我的预约里出现「提前结束」
  ('ZYDEMOA001', @uid, @v_sem101, @ci_start, @ci_end, 'CHECKED_IN', 'manual', 0,
   DATE_ADD(@ci_start, INTERVAL 10 MINUTE), DATE_ADD(@ci_start, INTERVAL 2 MINUTE),
   DATE_SUB(@ci_start, INTERVAL 1 DAY)),
  -- 待签到：下一时段 → 上课/到点后可用后台签到码完成签到
  ('ZYDEMOA002', @uid, @v_stu201, @nx_start, @nx_end, 'CONFIRMED', 'manual', 0,
   DATE_ADD(@nx_start, INTERVAL 10 MINUTE), NULL,
   DATE_SUB(@nx_start, INTERVAL 2 HOUR)),
  -- 待审批：需审批场地 → 后台「预约审批」里有东西可点
  ('ZYDEMOA003', @uid, @v_sem302, @pd_start, @pd_end, 'PENDING', 'manual', 1,
   DATE_ADD(@pd_start, INTERVAL 10 MINUTE), NULL,
   DATE_SUB(NOW(), INTERVAL 1 HOUR)),
  -- 爽约：可演示「我要申诉」+ 后台申诉审核
  ('ZYDEMOA004', @uid, @v_sem101, @ns_start, @ns_end, 'NO_SHOW', 'manual', 0,
   DATE_ADD(@ns_start, INTERVAL 10 MINUTE), NULL,
   DATE_SUB(@ns_start, INTERVAL 1 DAY));

-- ---------- 3. 占用时隙（跳过已被其它活跃单占用的时段） ----------
INSERT INTO booking_slots (booking_id, slot_id)
SELECT b.id, s.id
  FROM bookings b
  JOIN slots s ON s.venue_id = b.venue_id
              AND s.start_at >= b.start_at AND s.end_at <= b.end_at
  LEFT JOIN booking_slots x ON x.slot_id = s.id
  LEFT JOIN bookings b2 ON b2.id = x.booking_id
                       AND b2.status IN ('PENDING','CONFIRMED','CHECKED_IN')
 WHERE b.booking_no LIKE 'ZYDEMOA%'
   AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')
   AND b2.id IS NULL;

-- ---------- 4. 一条待审申诉（绑在爽约单上） ----------
INSERT INTO appeals (booking_id, user_id, reason, status, created_at)
SELECT id, @uid,
       '当天临时被学院叫去开会，人已经到了楼下，麻烦核实后撤销爽约记录。',
       'PENDING', DATE_ADD(@ns_start, INTERVAL 3 HOUR)
  FROM bookings WHERE booking_no = 'ZYDEMOA004';

-- ---------- 5. 信用分校准 + 流水（账实相符：100 - 10 + 2 + 2 = 94） ----------
UPDATE users SET credit_score = 94, no_show_count = 1 WHERE id = @uid;

INSERT INTO credit_logs (user_id, booking_id, delta, reason, created_at)
SELECT @uid, id, -10, '【演示包】超时未签到，记 1 次爽约', DATE_ADD(@ns_start, INTERVAL 10 MINUTE)
  FROM bookings WHERE booking_no = 'ZYDEMOA004';

INSERT INTO credit_logs (user_id, booking_id, delta, reason, created_at)
SELECT @uid, NULL, 2, '【演示包】按时使用完毕，信用 +2', DATE_SUB(NOW(), INTERVAL 2 DAY)
UNION ALL
SELECT @uid, NULL, 2, '【演示包】按时使用完毕，信用 +2', DATE_SUB(NOW(), INTERVAL 4 DAY);

-- ---------- 6. 自检 ----------
SELECT '同学甲当前数据' AS section;
SELECT b.booking_no, v.code, b.status, b.start_at, b.end_at
  FROM bookings b JOIN venues v ON v.id = b.venue_id
 WHERE b.user_id = @uid ORDER BY b.start_at DESC LIMIT 12;
SELECT u.student_no, u.credit_score, u.no_show_count,
       (SELECT COUNT(*) FROM appeals WHERE user_id = @uid AND status = 'PENDING') AS pending_appeals,
       (SELECT SUM(delta) FROM credit_logs WHERE user_id = @uid) AS log_sum
  FROM users u WHERE u.id = @uid;
