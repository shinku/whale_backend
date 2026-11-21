-- banner 增加 icon、innerPage、banner 三个栏目的排序字段。
-- 适用：MySQL 8.0，执行前请备份数据库。

ALTER TABLE `banner`
  ADD COLUMN `iconIndex` int NOT NULL DEFAULT 0
    COMMENT 'icon 栏目排序' AFTER `desc`,
  ADD COLUMN `innerPageIndex` int NOT NULL DEFAULT 0
    COMMENT 'innerPage 栏目排序' AFTER `iconIndex`,
  ADD COLUMN `bannerIndex` int NOT NULL DEFAULT 0
    COMMENT 'banner 栏目排序' AFTER `innerPageIndex`;
