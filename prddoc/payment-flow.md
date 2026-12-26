# 鲸鱼会员付款流程说明

> 更新时间：2026-12-26  
> 本文以当前仓库代码为准，说明会员套餐、普通微信支付、小程序虚拟支付、
> 支付成功入账、会员有效期计算、退款和定时补偿流程。

相关文档：

- [会员与微信支付 API](./vip-payment-api.md)
- [小程序虚拟支付 before_pay_valid](./virtual-pay-before-pay-valid.md)
- [微信小程序消息推送](./wechat-message-push.md)
- [额外业务配置](./extra-config.md)

## 1. 总览

当前会员付款有两条入口，最终都会写入同一套订单和交易表：

1. **普通微信支付 JSAPI**  
   前端调用 `POST /api/vip/orders` 创建订单，拿到 `wx.requestPayment` 参数；
   支付结果通过微信支付回调入账，订单查询和定时任务负责主动查单补偿。
2. **小程序虚拟支付 XPay**  
   前端调用 `POST /api/virtual-pay/before_pay_valid` 获取虚拟支付签名；
   发货结果通过微信消息推送 `xpay_goods_deliver_notify` 送达并入账。

会员权益不再维护 `user_vip_record` 汇总表，而是从 `vip_order` 中状态为
`PAID` 或 `GRANTED` 的订单实时计算。

```mermaid
flowchart TD
  A[用户登录获取 Bearer Token] --> B[查询套餐/选择商品]
  B --> C{支付渠道}

  C -->|普通微信支付| D[POST /api/vip/orders]
  D --> E[服务端调用微信 JSAPI 下单]
  E --> F[小程序 wx.requestPayment]
  F --> G[微信支付回调]
  F --> H[前端查询订单]
  G --> I[验签/解密/字段校验]
  H --> J[主动查单]
  I --> K[事务锁单并入账]
  J --> K
  K --> L[vip_order=PAID<br/>vip_transaction 写入]

  C -->|小程序虚拟支付| M[POST /api/virtual-pay/before_pay_valid]
  M --> N[返回 signData/paySig/signature]
  N --> O[小程序 wx.requestVirtualPayment]
  O --> P[微信消息推送<br/>xpay_goods_deliver_notify]
  P --> Q[消息验签/解密/落推送记录]
  Q --> R[applyVirtualPayPurchase]
  R --> L

  L --> S[按 vip_order 实时计算会员权益]
```

## 2. 代码位置

| 模块 | 文件 |
| --- | --- |
| 会员接口 | `src/controller/vip.ts` |
| 虚拟支付签名接口 | `src/controller/virtualPay.ts` |
| 微信支付回调 | `src/controller/wechatPay.ts` |
| 微信消息推送 | `src/controller/wechatMessagePush.ts` |
| 管理员退款 | `src/controller/admin/vip.ts` |
| 管理员授予永久会员 | `src/controller/admin/users.ts` |
| 核心付款与入账 | `src/service/VipService.ts` |
| 普通微信支付 API v3 | `src/service/WxPayService.ts` |
| 虚拟支付签名 | `src/service/VirtualPayService.ts` |
| 当前会员计算 | `src/service/VipMembershipService.ts` |
| 微信消息事件分发 | `src/service/eventHandler/WechatEventHandle.ts` |
| 订单/退款定时任务 | `src/task/VipOrderTask.ts` |
| 套餐与虚拟商品定义 | `src/core/vip.ts` |

## 3. 登录、鉴权与限流

### 3.1 登录

付款接口不信任 `x-user-id`，用户需要先调用：

```http
POST /api/auth/wechat-login
```

服务端调用微信 `jscode2session` 获取 openid，并签发带过期时间的
Bearer Token。后续会员和付款接口使用：

```http
Authorization: Bearer <accessToken>
```

### 3.2 会员接口中间件

`/api/vip/*` 和 `/api/virtual-pay/*` 使用：

```text
vipAuthMiddleware → vipRateLimitMiddleware
```

- `vipAuthMiddleware`：验证 Bearer Token，并把 Token 中的 openid 写入
  `ctx.vipAuth.openid`。
- `vipRateLimitMiddleware`：按 `openid + HTTP method` 限制每分钟 10 次。
  当前限流桶保存在进程内存中，PM2 多实例时每个 worker 独立计数。

支付回调、退款回调和微信消息推送不走 Bearer 鉴权，而是验证微信签名。

## 4. 套餐与商品

### 4.1 普通微信支付套餐

套餐配置以 `vip_plan` 表为准。首次查询套餐或下单时会幂等补齐默认配置，
已存在的后台修改不会被覆盖。

| planId | 名称 | 会员类型 | 有效天数 | 售价 |
| --- | --- | --- | ---: | ---: |
| `month` | 月卡会员 | `monthly` | 30 | 990 分 |
| `quarter` | 季卡会员 | `quarterly` | 90 | 2880 分 |
| `year` | 年卡会员 | `yearly` | 365 | 6800 分 |

创建订单时会把套餐名称、类型、天数和价格写入 `vip_order.plan_snapshot`。
实际支付金额取服务端套餐价格，请求体里的金额不会生效。

### 4.2 虚拟支付道具

虚拟支付不使用 `vip_plan`，使用代码中的固定映射：

| productId | 会员类型 | 时长 | 标价 |
| --- | --- | ---: | ---: |
| `vip_9_9` | `monthly` | 30 天 | 990 分 |
| `vip_28_8` | `quarterly` | 90 天 | 2880 分 |
| `vip_68` | `yearly` | 365 天 | 6780 分 |

### 4.3 会员类型

当前支持：

```text
guest | monthly | quarterly | yearly | infinity
```

- `guest`：首次访问时按额外配置创建的体验会员；
- `monthly / quarterly / yearly`：付费购买；
- `infinity`：只能通过后台特殊接口授予，到期时间为 `null`。

## 5. 普通微信支付流程（JSAPI）

### 5.1 时序

```mermaid
sequenceDiagram
  participant U as 小程序/H5
  participant B as 后端
  participant W as 微信支付

  U->>B: POST /api/vip/orders
  B->>B: 校验套餐、退款状态、金额、防重复
  B->>W: POST /v3/pay/transactions/jsapi
  W-->>B: prepay_id
  B-->>U: orderNo + payment 参数
  U->>W: wx.requestPayment(payment)
  W-->>U: 支付完成
  W->>B: POST /api/pay/wechat/notify/vip
  B->>B: 验签、解密、校验订单和金额
  B->>B: 事务锁单、延长会员、写交易记录
  B-->>W: SUCCESS
  U->>B: GET /api/vip/orders/:orderNo
  B-->>U: status=paid
```

### 5.2 创建订单

接口：

```http
POST /api/vip/orders
Authorization: Bearer <token>
```

请求体：

```json
{
  "planId": "quarter",
  "quantity": 1
}
```

处理步骤：

1. 校验 `quantity`，目前只允许 1。
2. 如果用户存在 `CREATING` 或 `PROCESSING` 状态退款，则禁止创建新订单。
3. 幂等补齐默认套餐，读取已启用的 `vip_plan`。
4. 校验套餐类型、有效天数和价格。
5. 同一用户、同一套餐在 10 秒内已有带 `prepay_id` 的 `PENDING` 订单时，
   直接返回该订单。
6. 生成本地订单号 `VIP + 时间 + 随机数`，固定状态为 `CREATING`。
7. 调用微信支付 v3 JSAPI 下单，保存 `prepay_id`，状态改为 `PENDING`。
8. 返回可直接传给 `wx.requestPayment` 的：
   `timeStamp`、`nonceStr`、`package`、`signType`、`paySign`。

微信下单失败时，本地订单改为 `FAILED`，并记录脱敏后的错误码。

### 5.3 支付回调入账

回调地址：

```text
POST /api/pay/wechat/notify/vip
```

处理顺序：

1. 读取原始请求体 `rawBody`。
2. 校验 `Wechatpay-Timestamp`、`Wechatpay-Nonce`、
   `Wechatpay-Signature`、`Wechatpay-Serial`。
3. 时间戳偏离当前时间超过 5 分钟直接拒绝。
4. 使用平台证书序列号和 RSA-SHA256 验证微信签名。
5. 使用 API v3 密钥执行 `AES-256-GCM` 解密回调资源。
6. 仅接受 `TRANSACTION.SUCCESS`，且交易状态必须为 `SUCCESS`。
7. 调用 `VipService.handlePaymentNotification()` 入账。

入账前会再次校验：

- 本地订单存在；
- AppID、商户号、订单号、微信交易号匹配；
- 交易状态为 `SUCCESS`；
- 付款人 openid 与订单用户一致（回调带该字段时）；
- 订单金额、币种一致；
- 本地订单处于 `PENDING`。

校验通过后，在一个数据库事务中：

1. 对 `vip_order` 行加锁并重新检查状态；
2. 读取用户当前会员；
3. 计算新的会员起止时间；
4. 更新订单为 `PAID`，写入微信交易号、支付时间、会员起止时间；
5. 幂等写入 `vip_transaction`，`source` 为 `CALLBACK`。

同一订单重复回调时，如果订单已经是 `PAID`，直接返回，不会重复延长会员。

### 5.4 主动查单

前端支付完成后应轮询：

```http
GET /api/vip/orders/:orderNo
Authorization: Bearer <token>
```

当订单仍为 `PENDING` 且创建时间超过 3 秒时，查询接口会调用微信支付查单：

- 微信返回 `SUCCESS`：走与回调相同的校验和入账逻辑，交易来源记为 `QUERY`；
- 其他状态：直接返回本地当前状态。

### 5.5 超时订单补偿

`VipOrderTask` 每 10 分钟执行一次，仅 PM2 实例 `NODE_APP_INSTANCE=0` 执行：

1. 找出创建超过 2 小时且仍为 `PENDING` 的订单，每次最多 100 条。
2. 主动向微信查单。
3. 微信返回 `SUCCESS`：立即入账。
4. 微信返回 `NOTPAY`：调用微信关单接口，再把本地订单改为 `CLOSED`。
5. 微信返回 `CLOSED`、`REVOKED`、`PAYERROR`：本地订单改为 `CLOSED`。
6. 查询异常记录日志，下一轮继续处理。

## 6. 小程序虚拟支付流程（XPay）

### 6.1 时序

```mermaid
sequenceDiagram
  participant U as 小程序
  participant B as 后端
  participant W as 微信虚拟支付

  U->>B: POST /api/virtual-pay/before_pay_valid
  B->>W: jscode2session(code)
  W-->>B: openid + session_key
  B->>B: 校验 openid 与 Bearer Token 一致
  B->>B: 生成 signData/paySig/signature
  B-->>U: 签名数据
  U->>W: wx.requestVirtualPayment
  W->>B: POST /api/wx_message<br/>xpay_goods_deliver_notify
  B->>B: 验签、解密、AppID 校验、记录消息
  B->>B: 道具映射、事务锁单、发放会员
  B-->>W: success
```

### 6.2 支付前签名

接口：

```http
POST /api/virtual-pay/before_pay_valid
Authorization: Bearer <token>
Content-Type: application/json
```

请求体：

```json
{
  "code": "wx.login 返回的 code",
  "env": 0,
  "productId": "vip_9_9",
  "price": 990
}
```

处理步骤：

1. 校验 `code`、`productId`、`price`、`env` 的基础格式。
2. `env=0` 使用现网 AppKey，`env=1` 使用沙箱 AppKey。
3. 使用 `code` 调用微信 `jscode2session`。
4. 校验登录得到的 openid 与 Bearer Token 中的 openid 一致。
5. 生成新的 `outTradeNo`，前缀为 `VP`。
6. 拼装 `signData`：

   ```text
   offerId + buyQuantity=1 + env + CNY + productId
   + goodsPrice + outTradeNo + attach
   ```

7. 计算：

   ```text
   paySig = hex(hmac_sha256(appKey, "requestVirtualPayment&" + signData))
   signature = hex(hmac_sha256(session_key, signData))
   ```

8. 返回 `signData`、`paySig`、`signature`、`mode=short_series_goods`。

前端必须原样使用返回的 `signData`，不能重新序列化。`wx.requestVirtualPayment`
成功只表示客户端支付动作结束，不代表权益已发放，前端应继续查询会员状态。

### 6.3 发货消息推送与入账

消息推送地址：

```text
GET  /api/wx_message   微信 URL 验证
POST /api/wx_message   接收消息
```

安全模式下：

1. 校验 `Token + timestamp + nonce + Encrypt` 的 SHA1 签名；
2. 使用 43 位 `EncodingAESKey` 执行 AES-256-CBC 解密；
3. 校验消息尾部 AppID；
4. 把完整解密消息写入 `wechat_message_push_record`；
5. 按 `Event` 分发处理，未知事件标记为 `IGNORED`。

当前实现的付款事件为：

```text
xpay_goods_deliver_notify
```

事件处理会解析：

- `OpenId`
- `OutTradeNo`（兼容顶层字段和 `GoodsInfo.OutTradeNo`）
- `Env`
- `GoodsInfo.ProductId`
- `GoodsInfo.Quantity`
- `GoodsInfo.OrigPrice`
- `GoodsInfo.ActualPrice`
- `GoodsInfo.Attach`
- `WeChatPayInfo.MchOrderNo`
- `WeChatPayInfo.TransactionId`
- `WeChatPayInfo.PaidTime`

随后调用 `VipService.applyVirtualPayPurchase()`：

1. 按 `productId` 查找虚拟商品映射；
2. 校验购买数量；
3. 开启数据库事务；
4. 以 `outTradeNo` 作为 `vip_order.order_no` 执行 `findOrCreate`；
5. 校验订单用户和商品是否与事件一致；
6. 如果订单已经 `PAID`，直接提交事务并返回，保证重复推送幂等；
7. 锁住订单并重新检查状态；
8. 读取当前会员并计算新的有效期；
9. 更新订单为 `PAID`，写入支付时间、会员起止时间；
10. 写入 `vip_transaction`，`source` 为 `VIRTUAL_PAY`；
11. 提交事务。

处理成功后，推送记录更新为 `PROCESSED`。处理失败时更新为 `FAILED` 并抛出错误，
让微信继续重试推送。

## 7. 会员有效期计算

### 7.1 当前会员的确定

`VipMembershipService.getCurrentMembership()` 只读取状态为 `PAID` 或 `GRANTED`
的订单：

1. 如果存在 `infinity` 订单，优先返回永久会员；
2. 否则取 `paid_at DESC, id DESC` 的最新一笔订单；
3. 判断有效：
   - `infinity`：永远有效；
   - `membership_end_at IS NULL`：有效；
   - `membership_end_at > now`：有效；
   - 否则无效。

### 7.2 购买续期

当前逻辑位于 `calculateMembershipExtension()`：

```text
当前会员仍有效:
  membership_start_at = 原开始时间
  membership_end_at   = 原到期时间 + 本次天数

当前会员已过期或不存在:
  membership_start_at = 支付时间
  membership_end_at   = 支付时间 + 本次天数

当前会员是 infinity:
  membership_start_at = 原开始时间
  membership_end_at   = null
```

因此续费不是新增一条独立有效期叠加，而是把本次时长累加到当前会员订单的
`membership_end_at` 上。

### 7.3 体验会员与人工授予

- 首次访问且开启 `guestVipInitialization` 时，创建一条
  `status=GRANTED`、`plan_id=guest` 的体验会员订单；
- 体验有效天数来自 `/config/extra_config.json` 的 `guestValidityDays`；
- 永久会员通过后台 `POST /admin/user/:userid/vip/infinity` 创建；
- `VipService.modifyVip()` 可创建人工授予订单，但当前没有直接暴露给普通用户。

### 7.4 查询会员信息

```http
GET /api/vip/info
Authorization: Bearer <token>
```

- 返回 `PAID` / `GRANTED` 订单中当前仍有效的记录，按支付时间倒序；
- 不返回已过期和已退款订单；
- 当用户完全没有 `PAID` / `GRANTED` 订单时，会触发体验会员初始化逻辑，并返回空数组；
  只有已过期订单时直接返回空数组。

认证中间件判断“是否有效会员”时使用 `getCurrentMembership()`，即优先永久会员，
否则取最新有效订单。

## 8. 退款流程

### 8.1 退款入口

退款只能由后台发起：

```http
POST /admin/vip/refund/:openid
Content-Type: application/json
x-operator-id: <管理员标识>
```

请求体：

```json
{
  "orderNo": "VIP20261025120000123456",
  "reason": "用户申请退款"
}
```

### 8.2 申请校验

1. 如果该订单已有 `CREATING`、`PROCESSING` 或 `SUCCESS` 退款，直接返回已有退款；
2. 只能退款该用户最新一笔 `PAID` 订单；
3. 该订单会员到期时间必须晚于当前时间；
4. 退款金额固定为原订单实付金额；
5. `CREATING` / `PROCESSING` 退款存在期间，用户不能创建新会员订单。

### 8.3 微信退款

创建 `vip_refund`，初始状态为 `CREATING`，退款单号前缀为 `VR`。

- 若对应 `vip_transaction.source=MANUAL`，直接按人工退款成功处理；
- 其他订单调用微信支付 v3 `/v3/refund/domestic/refunds`；
- 微信立即返回 `SUCCESS` 时，直接执行成功结算；
- 返回 `PROCESSING` 等状态时，更新退款状态并等待回调或定时查询。

### 8.4 退款回调与查询

回调地址：

```text
POST /api/pay/wechat/notify/refund
```

支持事件：

```text
REFUND.SUCCESS
REFUND.ABNORMAL
REFUND.CLOSED
REFUND.PROCESSING
```

回调处理会校验：

- 商户号；
- 原订单号；
- 原微信交易号；
- 退款单号；
- 退款金额、订单总金额和币种。

退款成功后，在同一事务中：

1. `vip_refund` 更新为 `SUCCESS`；
2. 写入微信退款单号和成功时间；
3. `vip_order` 更新为 `REFUNDED`；
4. `refund_status` 更新为 `SUCCESS`。

会员状态从 `vip_order` 实时派生，因此退款订单不再计入会员；如果仍存在上一笔
未过期 `PAID` / `GRANTED` 订单，会员会回退到上一笔订单的会员类型和到期时间。

### 8.5 退款补偿任务

`VipOrderTask` 每 10 分钟还会查询：

- 状态为 `CREATING` 或 `PROCESSING`；
- 申请超过 30 秒；
- 按申请时间正序最多 50 条。

调用微信退款查询接口；成功则执行退款成功结算，其他状态同步到退款记录和订单的
`refund_status`。异常记录日志，等待下一轮。

## 9. 订单、交易与退款状态

### 9.1 订单状态 `vip_order.status`

```text
CREATING -> PENDING -> PAID -> REFUNDED
     |          |
     |          +-> CLOSED
     +-> FAILED

GRANTED  独立用于 guest / infinity / 人工授予记录
```

### 9.2 退款状态 `vip_refund.status`

```text
CREATING -> PROCESSING -> SUCCESS
     |          |-> ABNORMAL
     |          |-> CLOSED
     |          |-> FAILED
     |-> SUCCESS
     |-> FAILED
```

### 9.3 交易来源 `vip_transaction.source`

| source | 说明 |
| --- | --- |
| `CALLBACK` | 普通微信支付异步回调入账 |
| `QUERY` | 普通微信支付主动查单入账 |
| `VIRTUAL_PAY` | 小程序虚拟支付发货消息入账 |
| `MANUAL` | 兼容历史或人工补录交易，不调用微信退款 |

## 10. 数据表

| 表 | 作用 |
| --- | --- |
| `vip_plan` | 普通微信支付可售套餐配置 |
| `vip_order` | 订单、支付信息、套餐快照和会员有效期 |
| `vip_transaction` | 支付成功交易结果，`order_no` 唯一保证幂等 |
| `vip_refund` | 每次退款申请及微信退款结果 |
| `wechat_message_push_record` | 微信消息推送原文与处理状态 |

关键约束：

- `vip_order.order_no` 唯一；
- `vip_order.transaction_id` 唯一；
- `vip_transaction.order_no` 唯一；
- `vip_transaction.transaction_id` 唯一；
- `vip_refund.out_refund_no` 唯一；
- `vip_refund.wx_refund_id` 唯一。

支付入账和退款成功结算都使用数据库事务与行锁，配合唯一索引实现幂等。

建表和线上升级 SQL 见 [prod-schema-update.sql](./prod-schema-update.sql)。

## 11. 安全机制

- 付款接口使用服务端签发的 Bearer Token 识别用户；
- 普通微信支付金额取服务端 `vip_plan`，不信任客户端金额；
- 下单时保存 `plan_snapshot`，后续计算不依赖套餐后续修改；
- 微信支付回调校验时间戳、平台证书序列号和 RSA-SHA256 签名；
- 支付/退款回调密文使用 API v3 密钥进行 AES-256-GCM 解密；
- 微信消息推送使用 Token SHA1 验签和 AES-256-CBC 解密，并校验 AppID；
- 回调字段会校验 AppID、商户号、订单号、交易号、金额、币种和用户；
- 敏感支付路由在通用日志中间件中脱敏；
- 当前订单、交易、退款均支持重复通知幂等。

## 12. 配置项

### 12.1 普通微信支付

```dotenv
WX_PAY_APP_ID=
WX_PAY_MCH_ID=
WX_PAY_MCH_SERIAL_NO=
WX_PAY_PRIVATE_KEY_PATH=./certs/apiclient_key.pem
WX_PAY_API_V3_KEY=
WX_PAY_NOTIFY_URL=https://<domain>/api/pay/wechat/notify/vip
WX_PAY_REFUND_NOTIFY_URL=https://<domain>/api/pay/wechat/notify/refund
WX_PAY_PLATFORM_CERT_PATH=./certs/platform_cert.pem
WX_PAY_PLATFORM_SERIAL_NO=
```

### 12.2 虚拟支付

```dotenv
WX_VIRTUAL_PAY_OFFER_ID=
WX_VIRTUAL_PAY_SANDBOX_APP_KEY=
WX_VIRTUAL_PAY_PRODUCTION_APP_KEY=
```

### 12.3 微信消息推送

```dotenv
WX_MESSAGE_PUSH_TOKEN=
WX_MESSAGE_PUSH_ENCODING_AES_KEY=
```

### 12.4 登录与体验会员

```dotenv
AUTH_TOKEN_SECRET=
AUTH_TOKEN_TTL_SECONDS=7200
```

体验会员开关和天数配置位于 `/config/extra_config.json`：

```json
{
  "guestVipInitialization": true,
  "guestValidityDays": 3
}
```

## 13. 当前实现注意事项

以下为整理文档时按当前代码确认到的现状，后续改动时应同步更新本文：

1. `before_pay_valid` 当前只校验 `productId` 格式和 `price` 为正整数，没有在签名前
   对照 `VIRTUAL_PAY_VIP_PRODUCTS` 校验道具与价格；真正发放时使用固定道具映射确定
   会员类型和时长，订单金额优先使用回传的 `ActualPrice`。
2. 虚拟支付当前只有 `xpay_goods_deliver_notify` 消息推送发货链路，代码中暂未实现
   `xpay/query_order` 主动查单补偿。
3. 虚拟支付消息推送事件在验签、解密后直接调用 `applyVirtualPayPurchase()`，
   通过 `OutTradeNo`、用户和道具校验及数据库事务实现幂等。
4. 普通微信支付套餐年卡默认价格为 6800 分，虚拟支付年卡道具 `vip_68` 为
   6780 分，两条渠道当前价格不一致。
5. `/api/vip/info` 返回所有当前有效的 `PAID` / `GRANTED` 订单；认证中间件使用的
   `getCurrentMembership()` 则优先 `infinity`，否则取最新有效订单。
6. `vip_refund` 表结构支持记录部分退款金额，但当前管理员退款入口固定按订单全额退款。
7. `vipRateLimitMiddleware` 使用进程内 Map 计数，PM2 多 worker 部署时不是全局共享限流。
