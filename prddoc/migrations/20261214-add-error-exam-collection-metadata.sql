-- error_exam_collection 增加试卷名称和试卷分类字段。
-- 适用：MySQL 8.0，执行前请备份数据库。

ALTER TABLE `error_exam_collection`
  ADD COLUMN `exam_name` varchar(128) DEFAULT NULL
    COMMENT '试卷名称' AFTER `openid`,
  ADD COLUMN `exam_category` varchar(128) DEFAULT NULL
    COMMENT '试卷分类' AFTER `exam_name`;
