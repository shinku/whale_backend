-- 小程序码/H5 管理员扫码登录相关表
-- 适用：MySQL 8.0，执行前请备份数据库。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `token_store` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `access_token` text NOT NULL COMMENT '微信接口调用凭证',
  `from` varchar(32) NOT NULL COMMENT 'miniprogram|officeserver',
  `expires_time` datetime NOT NULL COMMENT '微信返回的凭证实际过期时间',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_token_store_from` (`from`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  COMMENT='小程序/公众号接口 access_token 缓存';

CREATE TABLE IF NOT EXISTS `adminlogin_table` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `expires_time` datetime NOT NULL
    COMMENT '待扫码凭证或登录 token 的过期时间',
  `token` varchar(64) DEFAULT NULL COMMENT '登录成功后生成的 UUID token',
  `openid` varchar(128) DEFAULT NULL COMMENT '小程序用户 openid',
  `scene` varchar(64) NOT NULL COMMENT '小程序码 scene，对应 H5 轮询标识',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_adminlogin_scene` (`scene`),
  UNIQUE KEY `uk_adminlogin_token` (`token`),
  KEY `idx_adminlogin_expires_time` (`expires_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='H5 管理员扫码登录会话';
