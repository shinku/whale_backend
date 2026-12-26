-- 会员 H5 微信支付：支付类型、匿名待支付订单和状态查询凭证。
-- 适用：MySQL 8.0，执行前请完整备份数据库。

ALTER TABLE `vip_order`
  MODIFY `user_id` varchar(64) DEFAULT NULL
    COMMENT '用户 openid；H5 待支付订单在微信回调成功后绑定',
  ADD COLUMN `payment_type` varchar(24) DEFAULT NULL
    COMMENT 'WX_JSAPI|WX_MWEB_H5|VIRTUAL_PAY|GRANT' AFTER `user_id`,
  ADD COLUMN `h5_session_id` varchar(64) DEFAULT NULL
    COMMENT 'H5 浏览器匿名会话标识，用于避免重复下单' AFTER `refund_status`,
  ADD COLUMN `h5_pay_url` text DEFAULT NULL
    COMMENT '微信 H5 支付跳转地址，禁止写入日志' AFTER `h5_session_id`,
  ADD COLUMN `public_token` varchar(64) DEFAULT NULL
    COMMENT 'H5 订单状态查询随机凭证' AFTER `h5_pay_url`,
  ADD COLUMN `last_wx_query_at` datetime DEFAULT NULL
    COMMENT '最近一次主动向微信查单的时间' AFTER `public_token`,
  ADD UNIQUE KEY `uk_vip_order_public_token` (`public_token`),
  ADD KEY `idx_vip_order_h5_session_status`
    (`h5_session_id`, `status`, `created_at`);

ALTER TABLE `vip_transaction`
  ADD COLUMN `payment_type` varchar(24) DEFAULT NULL
    COMMENT 'WX_JSAPI|WX_MWEB_H5|VIRTUAL_PAY|GRANT' AFTER `user_id`;

UPDATE `vip_order` AS o
LEFT JOIN `vip_transaction` AS t ON t.`order_no` = o.`order_no`
SET o.`payment_type` = CASE
  WHEN t.`source` = 'VIRTUAL_PAY'
    OR o.`order_no` LIKE 'VP%'
    OR o.`plan_id` LIKE 'vip\_%' THEN 'VIRTUAL_PAY'
  WHEN o.`prepay_id` IS NOT NULL
    OR o.`order_no` LIKE 'VIP%'
    OR t.`source` IN ('CALLBACK', 'QUERY') THEN 'WX_JSAPI'
  ELSE 'GRANT'
END
WHERE o.`payment_type` IS NULL;

UPDATE `vip_transaction` AS t
INNER JOIN `vip_order` AS o ON o.`order_no` = t.`order_no`
SET t.`payment_type` = CASE
  WHEN t.`source` = 'VIRTUAL_PAY' THEN 'VIRTUAL_PAY'
  WHEN t.`source` = 'MANUAL' THEN 'GRANT'
  ELSE COALESCE(o.`payment_type`, 'WX_JSAPI')
END
WHERE t.`payment_type` IS NULL;
