-- ============================================================
-- 智约 · 校园共享空间预约平台 —— 建库与初始化脚本
-- 规则卡参数（本组 158 组 / 何佳乐，学期内不更换）：
--   最小粒度 30 分钟 | 单次最长 2.5 小时 | 相邻时段允许紧邻
--   提前预约窗口 5 天 | 未签到 10 分钟自动释放 | 爽约 2 次停权 14 天
-- 执行：mysql -u root -p < server/sql/init.sql
-- ============================================================

DROP DATABASE IF EXISTS zhiyue;
CREATE DATABASE zhiyue DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE zhiyue;

-- ------------------------------------------------------------
-- 1. 用户表：三类角色 + 信用与停权状态
-- ------------------------------------------------------------
CREATE TABLE users (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_no    VARCHAR(20)  NOT NULL COMMENT '学号/工号，登录账号',
  name          VARCHAR(30)  NOT NULL,
  password_hash VARCHAR(100) NOT NULL COMMENT 'bcrypt 摘要',
  role          ENUM('student','venue_admin','college_admin') NOT NULL DEFAULT 'student'
                COMMENT '学生/场地管理员/学院管理员',
  credit_score  INT NOT NULL DEFAULT 100 COMMENT '信用分，低于 60 不可下单',
  no_show_count INT NOT NULL DEFAULT 0 COMMENT '累计爽约次数（未消除）',
  suspended_until DATETIME NULL COMMENT '停权截止时间，NULL 为未停权',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_no (student_no)
) COMMENT '用户与角色；权限矩阵见需求说明书 C-08';

-- ------------------------------------------------------------
-- 2. 场地表 + 维护窗口表
-- ------------------------------------------------------------
CREATE TABLE venues (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code          VARCHAR(20) NOT NULL COMMENT '场地编号，如 SEM-301',
  name          VARCHAR(60) NOT NULL,
  type          ENUM('seminar_room','study_seat','sport_court','piano_room') NOT NULL
                COMMENT '研讨室/自习位/球场/琴房',
  location      VARCHAR(100) NOT NULL,
  capacity      INT NOT NULL DEFAULT 1,
  need_approval TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=下单需管理员审批（特殊场地）',
  image_url     VARCHAR(500) NULL COMMENT '场地图片（对象存储 URL，二进制不进数据库）',
  status        ENUM('open','closed') NOT NULL DEFAULT 'open',
  open_from     TIME NOT NULL DEFAULT '08:00:00' COMMENT '每日开放起始',
  open_to       TIME NOT NULL DEFAULT '22:00:00' COMMENT '每日开放结束（半开 [from,to)）',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_venue_code (code)
) COMMENT '共享空间场地';

CREATE TABLE venue_maintenance (
  id       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  venue_id BIGINT UNSIGNED NOT NULL,
  start_at DATETIME NOT NULL,
  end_at   DATETIME NOT NULL,
  reason   VARCHAR(200) NOT NULL DEFAULT '维护',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_maint_venue (venue_id, start_at)
) COMMENT '维护窗口；空档查询必须排除（PPT 闭环第 1 步验收点）';

-- ------------------------------------------------------------
-- 3. 时隙表：30 分钟一片，提前 5 天生成
--    唯一索引 (venue_id, start_at) 保证同一场地同时刻只有一条时隙
-- ------------------------------------------------------------
CREATE TABLE slots (
  id       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  venue_id BIGINT UNSIGNED NOT NULL,
  start_at DATETIME NOT NULL,
  end_at   DATETIME NOT NULL,
  status   ENUM('open','blocked') NOT NULL DEFAULT 'open' COMMENT 'blocked=管理员冻结',
  UNIQUE KEY uk_slot (venue_id, start_at),
  KEY idx_slot_time (start_at)
) COMMENT '30 分钟时隙切片，由后端惰性生成';

-- ------------------------------------------------------------
-- 4. 预约单 + 时隙占用表（并发下单的核心）
--    booking_slots 对 slot_id 加索引，事务内对时隙行
--    SELECT ... FOR UPDATE 行级锁串行化，保证 10/50 并发只成功 1 单
-- ------------------------------------------------------------
CREATE TABLE bookings (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking_no      VARCHAR(32) NOT NULL COMMENT '业务单号 ZY+时间戳+随机',
  user_id         BIGINT UNSIGNED NOT NULL,
  venue_id        BIGINT UNSIGNED NOT NULL,
  start_at        DATETIME NOT NULL COMMENT '闭区间起点（含）',
  end_at          DATETIME NOT NULL COMMENT '半开区间终点（不含），允许紧邻的判定基准',
  status          ENUM('PENDING','CONFIRMED','CHECKED_IN','COMPLETED',
                       'CANCELLED','REJECTED','NO_SHOW') NOT NULL DEFAULT 'PENDING',
  source          ENUM('manual','ai') NOT NULL DEFAULT 'manual' COMMENT 'AI 找位助手下单标记',
  need_approval   TINYINT(1) NOT NULL DEFAULT 0,
  checkin_deadline DATETIME NULL COMMENT '=start_at+10min，未签到自动释放',
  checked_in_at   DATETIME NULL,
  checkin_photo_url VARCHAR(500) NULL COMMENT '签到现场照片（对象存储 URL，二进制不进数据库）',
  cancel_reason   VARCHAR(200) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_booking_no (booking_no),
  KEY idx_booking_user (user_id, status),
  KEY idx_booking_venue_time (venue_id, start_at, end_at)
) COMMENT '预约单；状态机见数据库设计说明文档';

CREATE TABLE booking_slots (
  booking_id BIGINT UNSIGNED NOT NULL,
  slot_id    BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (booking_id, slot_id),
  KEY idx_bs_slot (slot_id)
) COMMENT '预约-时隙占用关系；一行 = 该时隙被此单占用';

-- ------------------------------------------------------------
-- 5. 申诉 / 信用流水 / 操作日志 / AI 使用记录
-- ------------------------------------------------------------
CREATE TABLE appeals (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking_id BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  reason     TEXT NOT NULL,
  status     ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reply      VARCHAR(500) NULL,
  handled_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at DATETIME NULL,
  KEY idx_appeal_user (user_id, status)
) COMMENT '爽约申诉；通过则回滚信用与爽约计数';

CREATE TABLE credit_logs (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    BIGINT UNSIGNED NOT NULL,
  booking_id BIGINT UNSIGNED NULL,
  delta      INT NOT NULL COMMENT '正=奖励 负=扣减',
  reason     VARCHAR(200) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_credit_user (user_id, created_at)
) COMMENT '信用分流水，可追溯（PPT：这单算不算数要留痕迹）';

CREATE TABLE operation_logs (
  id        BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id  BIGINT UNSIGNED NULL COMMENT '操作人，系统任务为 NULL',
  action    VARCHAR(50)  NOT NULL,
  detail    VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_oplog_time (created_at)
) COMMENT '后台操作与定时任务审计';

CREATE TABLE ai_queries (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    BIGINT UNSIGNED NULL,
  raw_input  VARCHAR(500) NOT NULL COMMENT '用户自然语言原文',
  parsed_json VARCHAR(1000) NOT NULL DEFAULT '{}' COMMENT 'LLM 结构化抽取结果',
  result_json VARCHAR(2000) NOT NULL DEFAULT '[]' COMMENT '返回的候选时段',
  engine     ENUM('llm','rule') NOT NULL DEFAULT 'rule' COMMENT 'llm=大模型 rule=降级规则解析',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ai_time (created_at)
) COMMENT 'AI 找位助手全量留痕：LLM 只翻译不判断，可用性一律 SQL 计算';

-- ------------------------------------------------------------
-- 6. 演示数据
--    用户账号由后端启动时自动播种（src/seed.js，密码经 bcrypt 真实哈希）
--    演示账号：学生 2024030202034（何佳乐）/ 场地管理 2024000000011 /
--             学院管理 2024000000022，密码均为 demo123
-- ------------------------------------------------------------

INSERT INTO venues (code, name, type, location, capacity, need_approval) VALUES
('SEM-301', '明理楼 301 研讨室', 'seminar_room', '明理楼 3 层',   8,  0),
('SEM-302', '明理楼 302 研讨室', 'seminar_room', '明理楼 3 层',   6,  0),
('SEM-505', '明理楼 505 大研讨室', 'seminar_room', '明理楼 5 层', 16,  1),
('STU-1F',  '图书馆一楼自习区', 'study_seat',   '图书馆 1 层',   1,  0),
('CRT-OUT', '室外篮球场 A',     'sport_court',  '东区运动场',    10, 0),
('CRT-IN',  '体育馆羽毛球馆',   'sport_court',  '体育馆 B1',     4,  0),
('PIO-101', '琴房 101',         'piano_room',   '艺术楼 1 层',   1,  0),
('PIO-102', '琴房 102（三角琴）', 'piano_room', '艺术楼 1 层',   1,  1);
