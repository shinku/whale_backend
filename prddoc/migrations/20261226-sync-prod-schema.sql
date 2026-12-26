-- 基于 2026-12-26 线上 24 张表结构生成的增量变更。
-- 适用：MySQL 8.0。
-- 执行前请备份数据库；本文件不删除表、不删除业务数据。

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------
-- 1. error_exam_collection 增加试卷名称和试卷分类
-- ---------------------------------------------------------------------------

ALTER TABLE `error_exam_collection`
  ADD COLUMN `exam_name` varchar(128) DEFAULT NULL
    COMMENT '试卷名称' AFTER `openid`,
  ADD COLUMN `exam_category` varchar(128) DEFAULT NULL
    COMMENT '试卷分类' AFTER `exam_name`;

-- ---------------------------------------------------------------------------
-- 2. banner：模型要求 type、name 为 NOT NULL
-- ---------------------------------------------------------------------------

UPDATE `banner`
SET
  `type` = COALESCE(`type`, 'normal'),
  `name` = COALESCE(`name`, '')
WHERE `type` IS NULL OR `name` IS NULL;

ALTER TABLE `banner`
  MODIFY COLUMN `type` varchar(255) NOT NULL DEFAULT 'normal'
    COMMENT 'normal/icon',
  MODIFY COLUMN `name` varchar(255) NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. adminlogin_table：模型要求 expires_time 为 NOT NULL
-- ---------------------------------------------------------------------------

UPDATE `adminlogin_table`
SET `expires_time` = NOW()
WHERE `expires_time` IS NULL;

ALTER TABLE `adminlogin_table`
  MODIFY COLUMN `expires_time` datetime NOT NULL
    COMMENT '待扫码凭证或登录 token 的过期时间';

-- ---------------------------------------------------------------------------
-- 4. vip_transaction：补充 VIRTUAL_PAY 来源说明
-- ---------------------------------------------------------------------------

ALTER TABLE `vip_transaction`
  MODIFY COLUMN `source` varchar(20) NOT NULL DEFAULT 'CALLBACK'
    COMMENT 'CALLBACK|QUERY|VIRTUAL_PAY';

-- ---------------------------------------------------------------------------
-- 5. 其他差异说明
-- ---------------------------------------------------------------------------

-- ai_subject_store.store_content 当前为 mediumtext，模型为 TEXT。
-- mediumtext 是 text 的兼容超集，不影响当前代码运行，因此不自动缩容。
-- 如确实需要严格对齐，先确认没有超过 text 上限的数据，再执行：
--
-- SELECT COUNT(*) AS invalid_rows
-- FROM `ai_subject_store`
-- WHERE CHAR_LENGTH(`store_content`) > 65535;
--
-- ALTER TABLE `ai_subject_store`
--   MODIFY COLUMN `store_content` text NOT NULL
--     COMMENT '模型结果纯文本或 JSON';

-- user 表存在重复索引，确认线上查询无依赖后可择一删除：
-- `openid` 和 `openid_lane` 都是 UNIQUE(openid, lane)
-- `id` 是 UNIQUE(id)，与 PRIMARY KEY(id) 重复
--
-- ALTER TABLE `user`
--   DROP INDEX `openid`,
--   DROP INDEX `id`;

-- user_point_consume_logs 当前 user_id 为唯一索引。
-- 如果后续允许同一用户保留多条积分流水，需要改成普通索引：
--
-- ALTER TABLE `user_point_consume_logs`
--   DROP INDEX `uid`,
--   ADD KEY `idx_user_point_consume_logs_user_id` (`user_id`);

-- user_vip_record 已由 vip_order 替代，确认历史数据不再使用后可手工清理：
-- DROP TABLE IF EXISTS `user_vip_record`;
