-- ai_subject_store 增加业务类型和用户 openid。
-- 适用：MySQL 8.0，执行前请备份数据库。

ALTER TABLE `ai_subject_store`
  ADD COLUMN `type` varchar(64) DEFAULT NULL
    COMMENT '业务类型，由前端在生成结果后更新' AFTER `requestid`,
  ADD COLUMN `openid` varchar(128) DEFAULT NULL
    COMMENT '创建记录的用户 openid' AFTER `type`,
  ADD KEY `idx_ai_subject_store_openid_created` (`openid`, `createdAt`);
