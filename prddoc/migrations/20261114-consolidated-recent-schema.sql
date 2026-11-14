-- 2026-11-14 最近一次数据库结构变更汇总
-- 适用：MySQL 8.0
-- 执行前请备份数据库，本文件只新增表和字段，不删除业务数据。
--
-- 前提：
-- 1. ai_subject_store 已存在；
-- 2. error_exam_collection 尚未创建。
--
-- 如果目标库已经创建过早期版本的 error_exam_collection（没有 requestid），
-- 请改为执行 20261114-add-error-exam-collection-requestid.sql。

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------
-- 1. ai_subject_store
--    增加业务类型和用户 openid，并增加按用户查询的时间索引。
-- ---------------------------------------------------------------------------

ALTER TABLE `ai_subject_store`
  ADD COLUMN `type` varchar(64) DEFAULT NULL
    COMMENT '业务类型，由前端在生成结果后更新' AFTER `requestid`,
  ADD COLUMN `openid` varchar(128) DEFAULT NULL
    COMMENT '创建记录的用户 openid' AFTER `type`,
  ADD KEY `idx_ai_subject_store_openid_created` (`openid`, `createdAt`);

-- ---------------------------------------------------------------------------
-- 2. error_exam_collection
--    用户错题集。requestid 是前端查询/更新的唯一标识，
--    openid 用于校验用户归属并支持按用户查询。
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `error_exam_collection` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `requestid` varchar(64) NOT NULL
    COMMENT '接口返回给前端的唯一请求 id（uuid）',
  `openid` varchar(128) NOT NULL COMMENT '创建错题集的用户 openid',
  `schema_content` json NOT NULL
    COMMENT '错题集页面数据 { version, pages }',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_error_exam_collection_requestid` (`requestid`),
  KEY `idx_error_exam_collection_openid` (`openid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户错题集';
