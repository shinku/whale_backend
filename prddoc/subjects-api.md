# AI Subjects 记录管理接口

本文档覆盖 `ai_subject_store` 中 AI 出题、图片翻译等记录的查询、类型更新和删除接口。

## 1. 接口总览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/ai/subjects/by-openid` | 按 openid 查询全部记录或分页记录 |
| `PUT` | `/api/ai/subjects/:requestid/type` | 更新当前用户记录的业务类型 |
| `DELETE` | `/api/ai/subjects/:requestid` | 删除当前用户的一条记录 |

所有接口响应外层统一为：

```json
{
  "status": 200,
  "data": {}
}
```

## 2. 通用约定

### 2.1 用户身份

- 查询接口通过 Query 参数 `openid` 指定要查询的用户。
- 更新和删除接口从 Bearer Token 或 `x-user-id` 请求头自动获取当前用户 `openid`。
- 更新和删除不接受请求体中的 openid，服务端会同时校验 `requestid` 和当前用户 `openid`。

### 2.2 记录字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | number | 数据库自增 id |
| `requestid` | string | 出题或图片翻译接口返回的唯一请求 id |
| `type` | string \| null | 业务类型，生成后由更新接口写入 |
| `openid` | string \| null | 创建记录的用户 openid |
| `store_content` | string | 出题结果文本，或图片翻译结果 JSON 字符串 |
| `createdAt` | string | 创建时间 |
| `updatedAt` | string | 更新时间 |

## 3. 按 openid 查询记录

```http
GET /api/ai/subjects/by-openid
```

结果按 `createdAt`、`id` 倒序返回，查询不按 24 小时有效期过滤。

### 3.1 请求参数

| 参数 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `openid` | Query | 是 | 用户 openid，1-128 个字符 |
| `page` | Query | 否 | 页码，从 1 开始，默认 1 |
| `limit` | Query | 否 | 每页数量，默认 20，最大 100 |

`page` 和 `limit` 都不传时不分页，返回该 openid 的全部记录。只传其中一个时，
另一个使用默认值。非法或小于 1 的分页值按默认值处理。

### 3.2 请求示例

全量查询：

```http
GET /api/ai/subjects/by-openid?openid=openid-1
```

分页查询：

```http
GET /api/ai/subjects/by-openid?openid=openid-1&page=2&limit=20
```

前端调用：

```ts
async function getSubjectsByOpenid(
  openid: string,
  pagination?: { page: number; limit: number }
) {
  const params = new URLSearchParams({ openid });
  if (pagination) {
    params.set('page', String(pagination.page));
    params.set('limit', String(pagination.limit));
  }
  const response = await fetch(
    `/api/ai/subjects/by-openid?${params.toString()}`
  );
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '查询记录失败');
  }
  return body.data;
}
```

### 3.3 成功响应

```json
{
  "status": 200,
  "data": {
    "count": 21,
    "list": [
      {
        "id": 12,
        "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
        "type": "arithmetic",
        "openid": "openid-1",
        "store_content": "1. 守株__兔",
        "createdAt": "2026-11-14T08:00:00.000Z",
        "updatedAt": "2026-11-14T08:01:00.000Z"
      }
    ],
    "page": 2,
    "limit": 20,
    "offset": 20,
    "hasMore": false
  }
}
```

不分页时 `page`、`limit` 为 `null`，`offset` 为 `0`，`hasMore` 为 `false`，
`count` 为全部记录数。

分页时 `hasMore` 按以下方式计算：

```text
hasMore = offset + list.length < count
```

前端可在 `hasMore === true` 时递增 `page` 并继续加载，为 `false` 时停止。

### 3.4 异常情况

| HTTP 状态 | 业务错误码 | message |
| --- | --- | --- |
| `400` | `INVALID_OPENID` | openid 必须为 1-128 个字符 |

## 4. 更新业务类型

```http
PUT /api/ai/subjects/:requestid/type
```

更新条件同时包含：

```text
requestid = <requestid>
AND openid = <当前登录用户>
AND createdAt >= 当前时间 - 24 小时
```

### 4.1 请求示例

```http
PUT /api/ai/subjects/6ed4b262-9827-40c5-8859-5a61a20eb9eb/type
Content-Type: application/json
Authorization: Bearer <accessToken>

{
  "type": "arithmetic"
}
```

也可以使用 `x-user-id`：

```http
PUT /api/ai/subjects/6ed4b262-9827-40c5-8859-5a61a20eb9eb/type
Content-Type: application/json
x-user-id: <openid>

{
  "type": "arithmetic"
}
```

| 参数 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `requestid` | Path | 是 | 出题接口返回的 requestid，或图片翻译接口返回的 id |
| `type` | Body | 是 | 业务类型，1-64 个字符 |

`type` 当前不做枚举限制，例如可使用 `arithmetic`、`idiom`、`image_translate` 等。

### 4.2 前端调用

```ts
async function updateSubjectType(requestid: string, type: string) {
  const response = await fetch(
    `/api/ai/subjects/${encodeURIComponent(requestid)}/type`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ type }),
    }
  );
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '更新类型失败');
  }
  return body.data;
}
```

### 4.3 成功响应

```json
{
  "status": 200,
  "data": {
    "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
    "type": "arithmetic"
  }
}
```

### 4.4 异常情况

| HTTP 状态 | 业务错误码 | message |
| --- | --- | --- |
| `400` | `INVALID_REQUEST_ID` | requestid 无效 |
| `400` | `INVALID_SUBJECT_TYPE` | type 必须为 1-64 个字符 |
| `401` | `AUTH_REQUIRED` | 请先登录 |
| `404` | `AI_SUBJECT_TYPE_NOT_FOUND` | 记录不存在、已过期或无权更新 |

## 5. 删除记录

```http
DELETE /api/ai/subjects/:requestid
```

删除条件为：

```text
requestid = <requestid>
AND openid = <当前登录用户>
```

不要求记录仍在 24 小时有效期内，过期记录也可以由所属用户删除。

### 5.1 请求示例

```http
DELETE /api/ai/subjects/6ed4b262-9827-40c5-8859-5a61a20eb9eb
Authorization: Bearer <accessToken>
```

也可以使用 `x-user-id`：

```http
DELETE /api/ai/subjects/6ed4b262-9827-40c5-8859-5a61a20eb9eb
x-user-id: <openid>
```

前端调用：

```ts
async function deleteSubject(requestid: string) {
  const response = await fetch(
    `/api/ai/subjects/${encodeURIComponent(requestid)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '删除记录失败');
  }
  return body.data;
}
```

### 5.2 成功响应

```json
{
  "status": 200,
  "data": {
    "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
    "deleted": true
  }
}
```

### 5.3 异常情况

| HTTP 状态 | 业务错误码 | message |
| --- | --- | --- |
| `400` | `INVALID_REQUEST_ID` | requestid 无效 |
| `401` | `AUTH_REQUIRED` | 请先登录 |
| `404` | `AI_SUBJECT_NOT_FOUND` | 记录不存在或无权删除 |

记录不存在、openid 不匹配和记录已被删除时均返回 404，避免泄露记录是否存在。
