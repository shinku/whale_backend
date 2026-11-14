# 题目检测 / 错题收集接口对接文档（/api/file/error_collect）

## 1. 接口概述

该接口用于检测试卷图片中的所有题目，并返回题目区域坐标及批改类型。服务端调用阿里云市场的天壤智能试卷题目检测接口，根据返回的 `block_type` 区分普通题目和错题。

返回前端前，服务端会把所有 `wrong_question` 区域从原图裁剪出来，逐张上传到 OSS，
生成错题集 `pages` 数据并写入 `error_exam_collection` 表。

| 项           | 说明                                      |
| ------------ | ----------------------------------------- |
| 请求方式     | `POST`                                    |
| 请求路径     | `/api/file/error_collect`                 |
| Content-Type | `application/json`                        |
| 鉴权         | 必须携带请求头 `x-user-id`（用户 openid） |
| 响应格式     | `application/json; charset=utf-8`         |
| 返回内容     | 图片尺寸、题目区域坐标、题目类型和错题集  |

> 控制器使用 `@Api('/file')` 装饰，实际对外路径为 `/api/file/error_collect`。
> 对应源码：`src/controller/file.ts`、`src/service/ErrorCollectService.ts`、
> `src/service/ErrorExamCollectionService.ts`、`src/model/ErrorExamCollectionModel.ts`。

### 1.1 相关接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/file/error_collect` | 检测题目、裁剪错题、上传 OSS 并创建错题集 |
| `GET` | `/api/file/error_collect` | 按 openid 查询全部或分页错题集 |
| `GET` | `/api/file/error_collect/:requestid` | 按 requestid 获取当前用户的错题集 |
| `PUT` | `/api/file/error_collect/:requestid/pages` | 更新错题顺序和页面布局 |

## 2. 请求参数

### 2.1 请求头

| 字段           | 必填 | 说明                                       |
| -------------- | ---- | ------------------------------------------ |
| `Content-Type` | 是   | 固定 `application/json`                    |
| `x-user-id`    | 是   | 用户 openid；缺失时报 `userId is required` |

### 2.2 请求体

| 字段       | 类型   | 必填 | 说明                               |
| ---------- | ------ | ---- | ---------------------------------- |
| `media_id` | string | 是   | 单张试卷图片的 base64              |
| `lane`     | string | 否   | 业务线，默认 `whale`，一般无需传递 |

图片要求：

- 支持 `jpg`、`jpeg`、`png`。
- 解码后的图片大小不得超过 5MB。
- 支持纯 base64，也支持 `data:image/png;base64,...` 或
  `data:image/jpeg;base64,...` 形式的 data URL。服务端会自动去掉前缀。
- 一次只检测一张图片。

校验失败信息：

| 场景                       | message                                          |
| -------------------------- | ------------------------------------------------ |
| 未登录 / 未带 `x-user-id`  | `userId is required`                             |
| `media_id` 缺失            | `media_id is required`                           |
| `media_id` 不是有效 base64 | `media_id is not valid base64`                   |
| 图片超过 5MB               | `media_id image size must be less than 5MB`      |
| 图片不是 jpg/jpeg/png      | `media_id image format must be jpg, jpeg or png` |
| 用户不存在                 | `user_not_existed`                               |
| 会员已过期                 | `当前会员已过期，请先续费`                       |

## 3. 请求示例

### 3.1 curl

```bash
curl -X POST 'http://localhost:7001/api/file/error_collect' \
  -H 'Content-Type: application/json' \
  -H 'x-user-id: <用户openid>' \
  -d '{
    "media_id": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg..."
  }'
```

### 3.2 前端调用（fetch）

```js
/**
 * @param {string} mediaId 图片 base64，可带 data URL 前缀
 * @returns {Promise<object>} 题目检测结果
 */
async function collectWrongQuestions(mediaId) {
  const res = await fetch('/api/file/error_collect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': getUserId(),
    },
    body: JSON.stringify({ media_id: mediaId }),
  });
  const json = await res.json();
  if (!res.ok || json.status !== 200) {
    throw new Error(json.message || '题目检测失败');
  }
  return json;
}
```

从文件生成 base64：

```js
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const mediaId = await fileToBase64(fileInput.files[0]);
const result = await collectWrongQuestions(mediaId);
```

## 4. 响应说明

### 4.1 成功响应

```json
{
  "status": 200,
  "code": 0,
  "message": "success",
  "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
  "data": {
    "elapsed_time": 0.08928799629211426,
    "model_elapsed_time": 0.08855795860290527,
    "height": 1280,
    "width": 961,
    "structure_result": [
      {
        "block_type": "wrong_question",
        "location": [180, 847, 813, 847, 813, 926, 180, 926]
      },
      {
        "block_type": "question",
        "location": [201, 1041, 701, 1041, 701, 1075, 201, 1075]
      }
    ]
  },
  "error_exam_collection": {
    "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
    "schema": {
      "version": 1,
      "pages": [
        {
          "error_exams": [
            "https://fms.whalepea.com/pub/openid-1/error_exam_xxx.jpg",
            "https://fms.whalepea.com/pub/openid-1/error_exam_yyy.jpg"
          ]
        }
      ]
    }
  }
}
```

| 字段                                 | 类型     | 说明                                                    |
| ------------------------------------ | -------- | ------------------------------------------------------- |
| `status`                             | number   | 后端包装状态，成功为 `200`                              |
| `code`                               | number   | 题目检测状态，成功为 `0`                                |
| `message`                            | string   | 状态说明                                                |
| `requestid`                          | string   | 错题集唯一标识，用于后续查询和更新                      |
| `data.width`                         | number   | 图片宽度                                                |
| `data.height`                        | number   | 图片高度                                                |
| `data.structure_result`              | array    | 题目区域列表                                            |
| `data.structure_result[].block_type` | string   | `wrong_question` 表示错题，`question` 表示普通题目      |
| `data.structure_result[].location`   | number[] | 8 个坐标值，每两个值为一个顶点，共 4 个点，按顺时针排列 |
| `error_exam_collection.requestid`    | string   | 本次错题集 requestid                                    |
| `error_exam_collection.schema`       | object   | 错题集页面数据，默认所有错题图片位于第一页              |

前端可根据 `location` 在图片上绘制题目框：

```js
for (const item of result.data.structure_result) {
  const [x1, y1, x2, y2, x3, y3, x4, y4] = item.location;
  // 使用 x1/y1、x2/y2、x3/y3、x4/y4 绘制旋转矩形
}
```

### 4.2 异常响应

业务错误由全局中间件包装为 HTTP 500：

```json
{
  "status": 404,
  "message": "没有识别出题目内容"
}
```

常见上游状态：

| code   | 默认文案                                  |
| ------ | ----------------------------------------- |
| `1001` | 请求参数错误                              |
| `1003` | 没有找到图片文件                          |
| `1004` | 图片大小错误，图片需小于 5MB              |
| `1005` | 图片格式错误，仅支持 jpg、jpeg、png       |
| `1008` | 无调用权限，请检查 AppCode 或商品开通状态 |
| `2001` | 题目检测服务超时                          |
| `2003` | 没有识别出题目内容                        |
| `3000` | 题目检测远程服务错误                      |
| `4000` | 题目检测基础服务错误                      |

调用方应同时判断 HTTP `res.ok` 和响应体 `status === 200`。

## 5. 错题集数据与跨页调整

### 5.1 pages 结构

```json
{
  "version": 1,
  "pages": [
    {
      "error_exams": [
        "https://fms.whalepea.com/pub/<openid>/error_exam_xxx.jpg",
        "https://fms.whalepea.com/pub/<openid>/error_exam_yyy.jpg"
      ]
    },
    {}
  ]
}
```

- 每张 `error_exams` 都是已上传到 OSS 的错题图片地址。
- 默认检测结果都会放在第一个 page。
- 前端可以增加 page，并通过更新接口把已有错题图片移动到其他 page。
- 更新接口只允许重新分配已有图片，不允许借该接口增加或删除图片。
- 结果保存在 `error_exam_collection` 表：`openid` 建有普通索引，`requestid`
  建有唯一索引。
- 每次检测生成唯一 `requestid`，同时返回在顶层和 `error_exam_collection` 中。

### 5.2 按 openid 查询错题集

```http
GET /api/file/error_collect?openid=<openid>
```

| 参数 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `openid` | Query | 是 | 用户 openid，1-128 个字符 |
| `page` | Query | 否 | 页码，从 1 开始，默认 1 |
| `limit` | Query | 否 | 每页数量，默认 20，最大 100 |

`page` 和 `limit` 都不传时返回该 openid 的全部错题集。只传其中一个时，另一个使用默认值。
结果按 `created_at`、`id` 倒序返回。

分页查询示例：

```http
GET /api/file/error_collect?openid=openid-1&page=2&limit=20
```

成功响应：

```json
{
  "status": 200,
  "data": {
    "openid": "openid-1",
    "count": 21,
    "list": [
      {
        "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
        "schema": {
          "version": 1,
          "pages": [
            {
              "error_exams": [
                "https://fms.whalepea.com/pub/openid-1/error_exam_xxx.jpg"
              ]
            }
          ]
        },
        "created_at": "2026-11-14T08:00:00.000Z",
        "updated_at": "2026-11-14T08:00:00.000Z"
      }
    ],
    "page": 2,
    "limit": 20,
    "offset": 20,
    "hasMore": false
  }
}
```

不分页时 `page`、`limit` 为 `null`，`offset` 为 `0`，`count` 为全部错题集数量。

### 5.3 按 requestid 获取错题集

```http
GET /api/file/error_collect/:requestid
x-user-id: <openid>
```

成功响应：

```json
{
  "status": 200,
  "data": {
    "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
    "schema": {
      "version": 1,
      "pages": [
        {
          "error_exams": [
            "https://fms.whalepea.com/pub/openid-1/error_exam_xxx.jpg"
          ]
        }
      ]
    },
    "created_at": "2026-11-14T08:00:00.000Z",
    "updated_at": "2026-11-14T08:00:00.000Z"
  }
}
```

### 5.4 更新页面布局

```http
PUT /api/file/error_collect/:requestid/pages
Content-Type: application/json
x-user-id: <openid>

{
  "version": 1,
  "pages": [
    {
      "error_exams": [
        "https://fms.whalepea.com/pub/openid-1/error_exam_xxx.jpg"
      ]
    },
    {
      "error_exams": [
        "https://fms.whalepea.com/pub/openid-1/error_exam_yyy.jpg"
      ]
    }
  ]
}
```

也可以把 schema 放在 `schema` 字段中，服务端同时接受两种请求体。

更新条件包含 `requestid = <requestid> AND openid = <当前用户 openid>`。如果图片集合发生变化，
返回 `400` 和错误码 `ERROR_EXAM_IMAGES_CHANGED`。

前端排序或跨页拖动后调用示例：

```ts
async function updateErrorExamPages(
  requestid: string,
  schema: {
    version: 1;
    pages: Array<{ error_exams: string[] }>;
  }
) {
  const response = await fetch(
    `/api/file/error_collect/${encodeURIComponent(requestid)}/pages`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': getUserId(),
      },
      body: JSON.stringify({ schema }),
    }
  );
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '更新错题集失败');
  }
  return body.data;
}
```

### 5.5 查询与更新错误码

| HTTP 状态 | 业务错误码 | 说明 |
| --- | --- | --- |
| `400` | `INVALID_ERROR_EXAM_REQUEST_ID` | requestid 为空或超过 64 个字符 |
| `400` | `INVALID_ERROR_EXAM_SCHEMA` | version、pages 或 error_exams 格式错误 |
| `400` | `ERROR_EXAM_IMAGES_CHANGED` | 试图通过排序接口增加或删除错题图片 |
| `401` | `AUTH_REQUIRED` | 查询 openid 无效，或未提供当前用户 openid |
| `404` | `ERROR_EXAM_COLLECTION_NOT_FOUND` | 记录不存在、已删除或不属于当前 openid |

## 6. 鉴权与会员校验

- `POST /api/file/error_collect` 由 `VipCheckMiddleware` 校验会员是否有效。
- 查询和更新错题集只校验 openid 归属，不要求会员仍在有效期内。
- 优先通过 `Authorization: Bearer <accessToken>` 识别用户，兼容现有 `x-user-id`。
- 首次 guest 用户默认 3 天，`available_end` 晚于当前时间即可通过；`infinity` 直接通过。
- 会员过期返回 HTTP 403、错误码 `VIP_REQUIRED`，不会继续调用第三方服务。
- `AppKey`、`AppSecret`、`AppCode` 配置在 `src/config/config.local.ts` 的 `errorCollect` 节点中。请求阿里云网关时使用 `AppCode`，不会把 `AppSecret` 返回给前端。

## 7. 注意事项

1. 图片 base64 会使请求体增大约 1/3，建议上传前压缩图片，并确保原图不超过 5MB。
2. 上游接口 QPS 为 3，前端不要并发批量提交大图。
3. `location` 是顺时针四点坐标，不一定是水平/竖直矩形；预览时应按四边形绘制。
4. 服务端超时为 30 秒，建议前端请求超时设置为 35 秒以上。
5. 接口不再扣减独立次数。
6. 错题图片上传或错题集落库失败时，接口不会返回成功结果。
