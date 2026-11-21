-- banner 增加具体活动信息描述。
-- 适用：MySQL 8.0，执行前请备份数据库。

ALTER TABLE `banner`
  ADD COLUMN `desc` text DEFAULT NULL
    COMMENT '具体活动信息描述' AFTER `name`;
