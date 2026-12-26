# 会员 H5 微信支付 API

该链路使用当前已认证的小程序 AppID 和已绑定商户号调用微信支付 v3 H5 支付，
适用于微信客户端外的手机浏览器。H5 在微信内打开时只展示“在系统浏览器打开”引导，
不会创建订单。

## 前置条件

1. 商户号已经为当前小程序 AppID 开通并绑定 H5 支付权限。
2. 商户平台 H5 支付域名已配置为 `www.whalepea.com`。
3. `wxPay.notifyUrl` 和 `wxPay.refundNotifyUrl` 使用公网 HTTPS 地址。
4. `wxPay.h5ReturnUrl` 必须位于已配置的 H5 支付域名下。

本地参数保存在被 Git 忽略的 `src/config/config.local.ts`，常用配置项：

```dotenv
WX_PAY_APP_ID=
WX_PAY_MCH_ID=
WX_PAY_MCH_SERIAL_NO=
WX_PAY_PRIVATE_KEY_PATH=./certs/apiclient_key.pem
WX_PAY_API_V3_KEY=
WX_PAY_NOTIFY_URL=https://api.whalepea.com/api/pay/wechat/notify/vip
WX_PAY_REFUND_NOTIFY_URL=https://api.whalepea.com/api/pay/wechat/notify/refund
WX_PAY_PLATFORM_CERT_PATH=./certs/platform_cert.pem
WX_PAY_PLATFORM_SERIAL_NO=
WX_PAY_H5_RETURN_URL=https://www.whalepea.com/vip-pay
WX_PAY_H5_APP_NAME=鲸鱼会员
WX_PAY_H5_APP_URL=https://www.whalepea.com/
```

## 公开接口

下列接口由 `whale_home` 同域 Next API Route 转发，客户端不需要登录态，也不传 openid。

### 套餐

```http
GET /api/h5-vip-pay/plans
```

返回 `vip_plan` 中启用套餐，价格为整数分。

### 创建订单

```http
POST /api/h5-vip-pay/orders
Content-Type: application/json

{"planId":"quarter"}
```

服务端行为：

1. 校验套餐和客户端 IP，价格只取服务端 `vip_plan`。
2. 创建 `payment_type=WX_MWEB_H5` 的匿名 `vip_order`，待支付阶段
   `user_id=null`。
3. 调用微信 `/v3/pay/transactions/h5` 获取 `h5_url`。
4. 追加编码后的 `redirect_url=https://www.whalepea.com/vip-pay?orderNo=...`。
5. 返回 `paymentUrl`。随机 `orderToken` 只写入 HttpOnly cookie，不返回页面。

### 查询订单

```http
GET /api/h5-vip-pay/orders/{orderNo}
```

需要创建订单时设置的 HttpOnly 订单查询 cookie。返回 `pending`、`paid`、
`closed`、`failed` 或 `refunded`。订单未支付时，后端最多每 10 秒主动向微信查单一次。

## 支付回调、用户绑定和退款

继续使用：

```text
POST /api/pay/wechat/notify/vip
POST /api/pay/wechat/notify/refund
```

H5 回调必须满足：

- `trade_type=MWEB`；
- `payer.openid` 必填；
- 订单号、AppID、商户号、金额、币种全部匹配。

入账事务首次成功时把 `vip_order.user_id` 绑定为微信回调中的 `payer.openid`。
该 openid 属于下单时使用的小程序 AppID，因此会员直接关联当前小程序用户。

H5 订单使用普通微信支付交易号和退款接口，后台按现有最新有效订单规则退款。

## 数据结构

- `vip_order.payment_type`：`WX_JSAPI | WX_MWEB_H5 | VIRTUAL_PAY | GRANT`
- `vip_transaction.payment_type`：与订单渠道一致
- `vip_order.user_id`：H5 待支付阶段允许为空，成功时绑定付款人
- `vip_order.public_token`：随机订单查询凭证
- `vip_order.h5_session_id`：匿名浏览器会话，用于复用或关闭旧订单
- `vip_order.last_wx_query_at`：主动查单节流时间

线上升级执行：

```text
prddoc/migrations/20261226-add-h5-vip-pay.sql
```
