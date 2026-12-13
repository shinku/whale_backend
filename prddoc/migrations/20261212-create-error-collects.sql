-- 错题图片上传记录。每张图片单独一行，merge 时通过 requestid 分组。
-- 适用：MySQL 8.0，执行前请备份数据库。

CREATE TABLE IF NOT EXISTS `error_collects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `requestid` varchar(64) NOT NULL
    COMMENT '图片记录的唯一 id（uuid），用于 merge 时分组',
  `openid` varchar(128) NOT NULL COMMENT '上传图片的用户 openid',
  `exams_pic` varchar(1024) NOT NULL COMMENT 'OSS 图片地址',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_error_collects_requestid` (`requestid`),
  KEY `idx_error_collects_openid` (`openid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='错题图片上传记录';
