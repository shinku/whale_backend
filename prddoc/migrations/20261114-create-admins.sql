CREATE TABLE IF NOT EXISTS `admins` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` varchar(64) NOT NULL COMMENT '用户 openid',
  `admin_type` varchar(32) NOT NULL COMMENT '管理员类型/运营后台角色',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_admins_user_admin_type` (`user_id`, `admin_type`),
  KEY `idx_admins_admin_type` (`admin_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='运营后台管理员权限';
