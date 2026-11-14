# 我的文件接口对接文档（/api/file/myupload）

## 1. 接口概述

该接口用于分页查询和删除当前用户通过文件转换、题目检测等操作生成的文件记录。

| 项 | 说明 |
| --- | --- |
| 请求方式 | `GET` |
| 请求路径 | `/api/file/myupload` |
| 鉴权 | 必须携带请求头 `x-user-id`（用户 openid） |
| 响应格式 | `application/json; charset=utf-8` |
| 返回内容 | 文件总数、分页信息和文件列表 |

> 实际路径由控制器 `@Api('/file')` 和 `@Get('/myupload')` 组合而成。
> 对应源码：`src/controller/file.ts` 的 `getMyUpload`。

## 2. 请求参数

### 2.1 请求头

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `x-user-id` | 是 | 用户 openid，缺失时报 `userId is required` |

### 2.2 Query 参数

| 字段 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `page` | number | 否 | `1` | 页码，从 1 开始 |
| `limit` | number | 否 | `20` | 每页数量，范围 1～50 |
| `offset` | number | 否 | `0` | 偏移量；传 `page` 时优先使用 `page` |
| `lane` | string | 否 | `whale` | 业务线 |

如果 `page`、`limit`、`offset` 不是有效整数，会使用默认值；`limit` 超过 50 时按 50 处理。

## 3. 请求示例

### 3.1 curl

```bash
curl 'http://localhost:7001/api/file/myupload?page=1&limit=20&lane=whale' \
  -H 'x-user-id: <用户openid>'
```

### 3.2 前端调用

```js
/**
 * @param {{ page?: number, limit?: number, lane?: string }} options
 * @returns {Promise<{
 *   status: number,
 *   count: number,
 *   list: Array<{
 *     id: number,
 *     file: string,
 *     image_url_after: string,
 *     url: string,
 *     lane: string,
 *     createdAt: string
 *   }>,
 *   page: number,
 *   limit: number,
 *   offset: number,
 *   hasMore: boolean
 * }>}
 */
async function getMyUploads({ page = 1, limit = 20, lane = 'whale' } = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    lane,
  });
  const res = await fetch(`/api/file/myupload?${params}`, {
    headers: {
      'x-user-id': getUserId(),
    },
  });
  const json = await res.json();
  if (!res.ok || json.status !== 200) {
    throw new Error(json.message || '获取文件列表失败');
  }
  return json;
}
```

## 4. 响应说明

### 4.1 成功响应

```json
{
  "status": 200,
  "count": 32,
  "list": [
    {
      "id": 128,
      "file": "pub/1731827391738912/1761283200000_ab12cd.pdf",
      "image_url_after": "pub/1731827391738912/1761283200000_ab12cd.pdf",
      "url": "https://fms.whalepea.com/pub/1731827391738912/1761283200000_ab12cd.pdf",
      "lane": "whale",
      "createdAt": "2026-10-24T08:00:00.000Z"
    }
  ],
  "page": 1,
  "limit": 20,
  "offset": 0,
  "hasMore": true
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `status` | number | 成功固定为 `200` |
| `count` | number | 当前用户、当前 lane 下的文件总数 |
| `list` | array | 当前页文件列表，按 ID 倒序 |
| `list[].id` | number | 文件记录 ID，可直接作为前端列表 key |
| `list[].file` | string | OSS 对象路径，例如 `pub/<openid>/xxx.pdf` |
| `list[].image_url_after` | string | 兼容旧字段，值与 `file` 相同 |
| `list[].url` | string | 文件直链，可直接用于预览或下载 |
| `list[].lane` | string | 业务线 |
| `list[].createdAt` | string | 记录创建时间 |
| `page` | number | 当前页码 |
| `limit` | number | 当前每页数量 |
| `offset` | number | 当前偏移量 |
| `hasMore` | boolean | 是否还有下一页 |

`hasMore` 的计算方式为：

```text
hasMore = offset + list.length < count
```

前端首次请求传 `page=1`；当 `hasMore === true` 时继续请求下一页并递增 `page`，
当 `hasMore === false` 时停止加载。

### 4.2 异常响应

```json
{
  "status": 404,
  "message": "userId is required"
}
```

调用方应同时判断 HTTP `res.ok` 和响应体 `status === 200`。

## 5. 删除文件记录

### 5.1 请求

使用同一个 `/api/file/myupload` 路径，HTTP 方法改为 `DELETE`。请求体只需要传入从文件列表中获取的 `id`，用户身份仍通过 `x-user-id` 请求头确认。

```http
DELETE /api/file/myupload
Content-Type: application/json
x-user-id: <当前用户openid>

{
  "id": 128
}
```

也可以把 `id` 放在 query 中：

```http
DELETE /api/file/myupload?id=128
```

参数：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | number | 是 | 文件记录 ID，必须为正整数 |

后端执行的删除条件是：

```text
id = <id> AND user_id = <x-user-id>
```

因此即使传入其他用户的记录 ID，也无法删除对方数据。

### 5.2 成功响应

```json
{
  "status": 200,
  "data": {
    "id": 128,
    "deleted": true
  }
}
```

### 5.3 异常响应

| HTTP 状态 | message | 说明 |
| --- | --- | --- |
| `400` | `id 必须是正整数` | 缺少 id 或 id 非法 |
| `401` | `请先登录` | 缺少 `x-user-id` |
| `404` | `文件不存在或无权删除` | 记录不存在、已删除，或不属于当前 openid |

当前删除接口只删除数据库中的 `user_record_cleanpaper_image` 记录，不删除 OSS 中对应的图片对象。

### 5.4 小程序调用

文件列表中的 `list[].id` 可以直接作为删除参数：

```ts
import { API_TYPE, getApiUrl } from "../../config/config.default";
import { request } from "../../utils/request";

type TDeleteUploadResponse = {
  status: number;
  message?: string;
  data?: {
    id: number;
    deleted: boolean;
  };
};

export const deleteMyUpload = async (id: number) => {
  const response = await request<TDeleteUploadResponse>(
    getApiUrl(API_TYPE.getFiles),
    "DELETE",
    { id }
  );
  if (response.data.status !== 200 || !response.data.data?.deleted) {
    throw new Error(response.data.message || "删除失败，请重试");
  }
  return response.data.data;
};
```

导出记录页删除成功后，需要同步移除本地列表：

```ts
await deleteMyUpload(id);
this.setData({
  list: this.data.list.filter(item => item.id !== id),
  count: Math.max(0, this.data.count - 1)
});
```

不要调用 `wx.request` 时遗漏 `x-user-id`。项目封装的 `request()` 会自动读取当前登录用户并附加该请求头。

## 6. 使用建议

1. 文件记录由转换接口成功后异步写入；刚完成转换时如果列表暂时没有新文件，可稍后刷新。
2. 列表展示建议使用 `url` 作为预览/下载地址，使用 `file` 作为业务对象路径。
3. 前端分页优先传 `page` 和 `limit`，`offset` 主要用于兼容旧调用方。
4. 当 `hasMore` 为 `false` 时停止加载下一页。
