-- error_exam_collection 增加 requestid，用于前端查询和追溯错题结果。
-- 适用已有表且尚未包含 requestid 的 MySQL 8.0 数据库。

ALTER TABLE `error_exam_collection`
  ADD COLUMN `requestid` varchar(64) DEFAULT NULL
    COMMENT '接口返回给前端的唯一请求 id（uuid）' AFTER `id`;

UPDATE `error_exam_collection`
SET `requestid` = UUID()
WHERE `requestid` IS NULL OR `requestid` = '';

ALTER TABLE `error_exam_collection`
  MODIFY COLUMN `requestid` varchar(64) NOT NULL
    COMMENT '接口返回给前端的唯一请求 id（uuid）',
  ADD UNIQUE KEY `uk_error_exam_collection_requestid` (`requestid`);
