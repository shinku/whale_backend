-- 错题集：保存用户错题图片的 pages 布局。
-- 适用：MySQL 8.0，执行前请备份数据库。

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
