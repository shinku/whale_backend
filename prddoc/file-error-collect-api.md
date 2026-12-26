# error_collect 接口文档

本文档对应当前后端接口实现：

- Controller：`src/controller/error_collect.ts`
- Service：`src/service/ErrorCollectService.ts`、`src/service/ErrorExamCollectionService.ts`
- Model：`src/model/ErrorCollectsModel.ts`、`src/model/ErrorExamCollectionModel.ts`

所有接口统一使用 `/api` 前缀，并返回 JSON。

## 1. 认证与请求头

需要登录的接口至少携带当前用户 openid：

```http
Content-Type: application/json
x-user-id: <当前用户 openid>
```

启用会员校验的接口也支持 Bearer Token。存在 `Authorization` 时，服务端优先从 Token
解析 openid：

```http
Authorization: Bearer <access_token>
```

当会员校验开启时，非有效会员会被拒绝，返回 `403 VIP_REQUIRED`。

## 2. 接口列表

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/error_collect` | 图片矫正、手写擦除和题目检测 |
| `POST` | `/api/error_collect/collect` | 批量上传错题图片，生成图片 requestid |
| `POST` | `/api/error_collect/merge` | 按页面分组图片，新建或更新错题集 |
| `POST` | `/api/error_collect/images` | 根据 requestids 获取当前用户的图片 |
| `GET` | `/api/error_collect` | 按 openid 查询错题集列表 |
| `GET` | `/api/error_collect/:requestid` | 查询当前用户的一条错题集 |
| `DELETE` | `/api/error_collect/:requestid` | 删除当前用户的一条错题集 |
| `PUT` | `/api/error_collect/:requestid/pages` | 更新旧版 `{version,pages}` 错题集布局 |

## 3. 推荐调用流程

### 3.1 直接上传裁剪好的错题图片

1. 调用 `POST /api/error_collect/collect`，提交多张 Base64 图片；
2. 保存接口返回的图片 `requestid` 和 `exams_pic`；
3. 用户确定分页后，调用 `POST /api/error_collect/merge`；
4. 使用 merge 返回的错题集 `requestid` 查询错题集。

### 3.2 先检测再上传

需要题目坐标或错题检测结果时，先调用 `POST /api/error_collect`。检测结果中的
`wrong_question.location` 可用于前端裁剪，然后仍按 3.1 的流程上传和合并。

## 4. 核心数据结构

```ts
export interface ApiError {
  status: number;
  message: string;
  code?: string;
}

export interface DetectionItem {
  block_type: 'wrong_question' | 'question' | string;
  location: number[];
}

export interface ErrorCollectImage {
  requestid: string;
  exams_pic: string;
}

export interface CreatedErrorCollectImages {
  openid: string;
  count: number;
  requestids: string[];
  list: ErrorCollectImage[];
}

export interface ErrorCollectImageListData {
  openid: string;
  count: number;
  list: ErrorCollectImage[];
}

export interface ErrorCollectMergeItem {
  requestid: string;
  height: number;
}

/**
 * 外层数组表示页面，内层数组表示该页每道题使用的图片及显示高度。
 */
export type ErrorCollectMergeSchema = ErrorCollectMergeItem[][];

export interface ErrorCollectPageImage extends ErrorCollectImage {
  height: number;
}

/**
 * 旧版检测流程使用的页面结构。
 */
export interface ErrorExamPage {
  error_exams: string[];
}

export interface ErrorExamSchema {
  version: 1;
  pages: ErrorExamPage[];
}
```

### 4.1 两类 requestid 的区别

| 字段 | 来源 | 用途 |
| --- | --- | --- |
| 图片 `requestid` | `/collect` 返回 | 标识 `error_collects` 中一张已上传图片，供 merge 分组 |
| 错题集 `requestid` | `/merge` 返回 | 标识合并后的错题集，供详情查询和业务保存 |
| 检测 `requestId` | `POST /api/error_collect` 返回 | 第三方题目检测请求 ID，不能用于查询错题集 |

图片和错题集 requestid 均为 UUID，但属于不同层级。

## 5. 题目检测

```http
POST /api/error_collect
Content-Type: application/json
x-user-id: <当前用户 openid>
```

### 5.1 请求参数

```json
{
  "media_id": "data:image/jpeg;base64,..."
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `media_id` | `string` | 是 | JPG、JPEG 或 PNG 的纯 Base64，或 Data URL |

图片要求：

- 支持纯 Base64；
- 支持 `data:image/jpeg;base64,`、`data:image/png;base64,` 等 Data URL 前缀；
- 解码后不能超过 5 MB；
- 必须能识别为 JPG/JPEG 或 PNG。

### 5.2 成功响应

```json
{
  "status": 200,
  "code": 0,
  "message": "success",
  "requestId": "08a62fc6a82ff6e98c70f2954b4088f7",
  "data": {
    "correction": {
      "origin_width": 920,
      "origin_height": 1216,
      "cropped_width": 800,
      "cropped_height": 1100,
      "position": [10, 10, 790, 10, 790, 1090, 10, 1090],
      "angle": 0,
      "file": "https://fms.whalepea.com/pub/openid-1/error_collect_corrected_1763952000000_ab12cd34.jpg"
    },
    "eraser": {
      "code": 0,
      "message": "success",
      "result": {
        "image": "https://fms.whalepea.com/pub/openid-1/error_collect_erased_1763952000000_ef56gh78.jpg"
      }
    },
    "detection": {
      "elapsed_time": 0.0893,
      "model_elapsed_time": 0.0886,
      "width": 961,
      "height": 1280,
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
    }
  }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `code` | `number` | 题目检测状态，成功为 `0` |
| `message` | `string` | 成功时为 `success` |
| `requestId` | `string` | 第三方题目检测请求 ID，可能不存在 |
| `data.correction` | `object` | 切边矫正结果 |
| `data.correction.file` | `string` | 矫正后图片的 OSS 公网地址 |
| `data.correction.position` | `number[]` | 切边四边形坐标，共 8 个数字 |
| `data.eraser` | `object` | 手写擦除结果 |
| `data.eraser.result.image` | `string` | 擦除后图片的 OSS 公网地址 |
| `data.detection` | `object` | 题目检测结果 |
| `data.detection.structure_result` | `DetectionItem[]` | 题目和错题区域 |
| `DetectionItem.block_type` | `string` | `wrong_question` 表示错题 |
| `DetectionItem.location` | `number[]` | 四边形坐标，共 8 个数字 |

### 5.3 前端筛选错题

```ts
const wrongQuestions = result.data.detection.structure_result.filter(
  item => item.block_type === 'wrong_question'
);
```

## 6. 批量上传错题图片

```http
POST /api/error_collect/collect
Content-Type: application/json
x-user-id: <当前用户 openid>
```

### 6.1 请求参数

```json
{
  "base64_list": [
    "data:image/jpeg;base64,...",
    "data:image/png;base64,..."
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `base64_list` | `string[]` | 是 | 待上传错题图片，长度为 `1-200` |

每张图片的规则：

- 支持 JPG、JPEG、PNG；
- 支持纯 Base64 和 Data URL；
- 解码后不能超过 5 MB；
- 服务端会先校验完整数组，再开始上传。

### 6.2 处理逻辑

- 所有图片并发上传到 OSS；
- OSS 路径使用 `buildUserOssPath`，格式为：

```text
pub/<openid>/error_collect_<uuid>_<序号>.<jpg|png>
```

- 每张图片生成独立 UUID；
- `error_collects` 每张图片写入一行；
- 返回顺序与 `base64_list` 一致。

### 6.3 成功响应

```json
{
  "status": 200,
  "data": {
    "openid": "openid-1",
    "count": 2,
    "requestids": [
      "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
      "c4167d46-ec89-43d0-8ae2-9387fd76be16"
    ],
    "list": [
      {
        "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
        "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_6ed4b262-9827-40c5-8859-5a61a20eb9eb_1.jpg"
      },
      {
        "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
        "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_c4167d46-ec89-43d0-8ae2-9387fd76be16_2.png"
      }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `openid` | `string` | 当前用户 openid |
| `count` | `number` | 本次上传图片数量 |
| `requestids` | `string[]` | 按上传顺序返回的图片 UUID |
| `list[].requestid` | `string` | 单张图片 requestid |
| `list[].exams_pic` | `string` | 图片 OSS 公网地址 |

### 6.4 前端调用示例

```ts
async function collectErrorExams(
  base64List: string[],
  userId: string
): Promise<CreatedErrorCollectImages> {
  const response = await fetch('/api/error_collect/collect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': userId,
    },
    body: JSON.stringify({ base64_list: base64List }),
  });
  const body = (await response.json()) as
    | { status: 200; data: CreatedErrorCollectImages }
    | ApiError;

  if (!response.ok || body.status !== 200) {
    throw new Error(
      'message' in body ? body.message : '保存错题图片失败'
    );
  }
  return body.data;
}
```

## 7. 合并图片 requestid

```http
POST /api/error_collect/merge
Content-Type: application/json
x-user-id: <当前用户 openid>
```

### 7.1 请求参数

下面示例为更新已有错题集；新建时省略 `requestid`。

```json
{
  "requestid": "382e509f-283a-40c0-a02e-112cd976fe0b",
  "exam_name": "数学错题集",
  "exam_category": "高中数学",
  "schema_content": [
    [
      {
        "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
        "height": 100
      },
      {
        "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
        "height": 120
      }
    ],
    [
      {
        "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
        "height": 80
      }
    ]
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `requestid` | `string` | 否 | 要更新的错题集 requestid；不传时新建错题集 |
| `exam_name` | `string \| null` | 否 | 试卷名称，最长 128 个字符；传 `null` 或空字符串可清空 |
| `exam_category` | `string \| null` | 否 | 试卷分类，最长 128 个字符；传 `null` 或空字符串可清空 |
| `schema_content` | `ErrorCollectMergeSchema` | 是 | 外层数组表示页，内层数组表示该页每道题 |
| `schema_content[][].requestid` | `string` | 是 | 对应 `error_collects.requestid` |
| `schema_content[][].height` | `number` | 是 | 该题在当前页占用的显示高度，需大于 `0` 且不超过 `100000` |

示例表示：

- 第 1 页使用 `6ed4...`、`c416...` 两张图，高度分别为 `100`、`120`；
- 第 2 页使用 `55a4...` 一张图，高度为 `80`。

约束：

- 页数为 `1-100`；
- requestid 总数为 `1-200`；
- 每一页必须是对象数组；
- 每个题目必须包含字符串 `requestid` 和数字 `height`；
- `height` 必须大于 `0` 且不超过 `100000`；
- 同一个 requestid 不能重复出现；
- 每个 requestid 必须存在于 `error_collects`；
- 每个 requestid 必须属于当前 openid。
- 传入 `requestid` 时，该错题集必须存在且属于当前 openid。

### 7.2 保存位置

不传 `requestid` 时，merge 会创建一个新的错题集记录：

- 表：`error_exam_collection`；
- `schema_content`：原样保存请求中的 `{ requestid, height }[][]`；
- `exam_name`、`exam_category`：保存请求中的试卷名称和试卷分类，未传时为 `null`；
- `requestid`：新生成的错题集 UUID；
- `openid`：当前用户 openid。

传入 `requestid` 时，merge 会更新该错题集的 `schema_content`；传入
`exam_name` 或 `exam_category` 时同步修改对应字段，未传的字段保留原值。错题集
requestid 保持不变。目标错题集不存在或属于其他用户时返回
`ERROR_EXAM_COLLECTION_NOT_FOUND`。

`error_collects` 只保存单张图片记录，不保存页面分组。

### 7.3 前端调用示例

```ts
async function mergeErrorCollectImages(
  schemaContent: ErrorCollectMergeSchema,
  userId: string,
  requestid?: string,
  examName?: string | null,
  examCategory?: string | null
) {
  const response = await fetch('/api/error_collect/merge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': userId,
    },
    body: JSON.stringify({
      ...(requestid ? { requestid } : {}),
      ...(examName !== undefined ? { exam_name: examName } : {}),
      ...(examCategory !== undefined ? { exam_category: examCategory } : {}),
      schema_content: schemaContent,
    }),
  });
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '合并错题图片失败');
  }
  return body.data;
}
```

`requestid` 是错题集 requestid，不是 `schema_content` 中单张图片的 requestid。

### 7.4 成功响应

```json
{
  "status": 200,
  "data": {
    "requestid": "382e509f-283a-40c0-a02e-112cd976fe0b",
    "exam_name": "数学错题集",
    "exam_category": "高中数学",
    "schema_content": [
      [
        {
          "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
          "height": 100
        },
        {
          "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
          "height": 120
        }
      ],
      [
        {
          "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
          "height": 80
        }
      ]
    ],
    "pages": [
      [
        {
          "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
          "height": 100,
          "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_6ed4b262-9827-40c5-8859-5a61a20eb9eb_1.jpg"
        },
        {
          "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
          "height": 120,
          "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_c4167d46-ec89-43d0-8ae2-9387fd76be16_2.png"
        }
      ],
      [
        {
          "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
          "height": 80,
          "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_55a42f51-7a1e-4a1c-9f6a-778a188c8f31_3.jpg"
        }
      ]
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `requestid` | `string` | 合并后的错题集 UUID |
| `exam_name` | `string \| null` | 试卷名称 |
| `exam_category` | `string \| null` | 试卷分类 |
| `schema_content` | `ErrorCollectMergeSchema` | 已保存的页面、每题 requestid 和高度 |
| `pages` | `ErrorCollectPageImage[][]` | 按页面展开的图片地址、高度，便于前端直接渲染 |

## 8. 根据 requestids 获取图片

```http
POST /api/error_collect/images
Content-Type: application/json
x-user-id: <当前用户 openid>
```

该接口用于在只保存了图片 requestid 的情况下重新获取图片地址。

### 8.1 请求参数

```json
{
  "requestids": [
    "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
    "c4167d46-ec89-43d0-8ae2-9387fd76be16"
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `requestids` | `string[]` | 是 | 图片 requestid 数组，长度为 `1-200` |

约束：

- 每个元素必须是非空字符串，长度不超过 64；
- 不允许重复 requestid；
- 所有 requestid 必须存在于 `error_collects`；
- 所有图片必须属于当前 `openid`；
- 任意一条不存在或属于其他用户时，整个请求失败，不会返回部分结果。

### 8.2 前端调用示例

```ts
async function getErrorCollectImages(
  requestids: string[],
  userId: string
): Promise<ErrorCollectImageListData> {
  const response = await fetch('/api/error_collect/images', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': userId,
    },
    body: JSON.stringify({ requestids }),
  });
  const body = (await response.json()) as
    | { status: 200; data: ErrorCollectImageListData }
    | ApiError;

  if (!response.ok || body.status !== 200) {
    throw new Error(
      'message' in body ? body.message : '获取错题图片失败'
    );
  }
  return body.data;
}
```

### 8.3 成功响应

```json
{
  "status": 200,
  "data": {
    "openid": "openid-1",
    "count": 2,
    "list": [
      {
        "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
        "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_6ed4b262-9827-40c5-8859-5a61a20eb9eb_1.jpg"
      },
      {
        "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
        "exams_pic": "https://fms.whalepea.com/pub/openid-1/error_collect_c4167d46-ec89-43d0-8ae2-9387fd76be16_2.png"
      }
    ]
  }
}
```

返回的 `list` 顺序与请求中的 `requestids` 顺序一致。

## 9. 查询错题集列表

```http
GET /api/error_collect?openid=<openid>&page=1&limit=20
```

### 9.1 查询参数

| 参数 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `openid` | Query | 是 | 用户 openid |
| `page` | Query | 否 | 页码，从 `1` 开始 |
| `limit` | Query | 否 | 每页数量，默认 `20`，最大 `100` |

不传 `page` 和 `limit`：

- 返回该 openid 的全部错题集；
- `page`、`limit` 为 `null`；
- `offset` 为 `0`；
- `hasMore` 为 `false`。

只传其中一个时，另一个使用默认值，并按分页方式返回。

### 9.2 成功响应

```json
{
  "status": 200,
  "data": {
    "openid": "openid-1",
    "count": 1,
    "list": [
      {
        "requestid": "382e509f-283a-40c0-a02e-112cd976fe0b",
        "exam_name": "数学错题集",
        "exam_category": "高中数学",
        "schema": [
          [
            {
              "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
              "height": 100
            },
            {
              "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
              "height": 120
            }
          ],
          [
            {
              "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
              "height": 80
            }
          ]
        ],
        "schema_content": [
          [
            {
              "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
              "height": 100
            },
            {
              "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
              "height": 120
            }
          ],
          [
            {
              "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
              "height": 80
            }
          ]
        ],
        "created_at": "2026-12-12T08:00:00.000Z",
        "updated_at": "2026-12-12T08:00:00.000Z"
      }
    ],
    "page": 1,
    "limit": 20,
    "offset": 0,
    "hasMore": false
  }
}
```

当前接口同时返回 `schema` 和 `schema_content`，两者值相同：

- `schema` 为兼容旧前端保留；
- 新前端建议直接读取 `schema_content`。

### 9.3 新旧数据格式区分

列表可能包含三类数据格式，前端应先判断是否为数组，再判断数组元素的类型：

```ts
if (Array.isArray(collection.schema_content)) {
  const firstItem = collection.schema_content[0]?.[0];
  if (typeof firstItem === 'string') {
    // 历史 merge 数据：string[][]
    const pages = collection.schema_content;
  } else {
    // 当前 merge 数据：{ requestid, height }[][]
    const pages = collection.schema_content;
  }
} else {
  // 旧检测流程：{ version: 1, pages: [{ error_exams: string[] }] }
  const pages = collection.schema_content.pages;
}
```

## 10. 查询错题集详情

```http
GET /api/error_collect/:requestid
x-user-id: <当前用户 openid>
```

只能查询当前用户自己的错题集。merge 后的详情响应示例：

```json
{
  "status": 200,
  "data": {
    "requestid": "382e509f-283a-40c0-a02e-112cd976fe0b",
    "exam_name": "数学错题集",
    "exam_category": "高中数学",
    "schema": [
      [
        {
          "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
          "height": 100
        },
        {
          "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
          "height": 120
        }
      ],
      [
        {
          "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
          "height": 80
        }
      ]
    ],
    "schema_content": [
      [
        {
          "requestid": "6ed4b262-9827-40c5-8859-5a61a20eb9eb",
          "height": 100
        },
        {
          "requestid": "c4167d46-ec89-43d0-8ae2-9387fd76be16",
          "height": 120
        }
      ],
      [
        {
          "requestid": "55a42f51-7a1e-4a1c-9f6a-778a188c8f31",
          "height": 80
        }
      ]
    ],
    "created_at": "2026-12-12T08:00:00.000Z",
    "updated_at": "2026-12-12T08:00:00.000Z"
  }
}
```

详情接口返回错题集结构和图片 requestid，不会自动展开 `exams_pic`。图片地址可从
`/collect` 的响应中保存，或使用 merge 响应中的 `pages` 获取。

## 11. 删除错题集

```http
DELETE /api/error_collect/:requestid
x-user-id: <当前用户 openid>
```

只删除属于当前用户的一条 `error_exam_collection` 记录：

- 必须同时匹配 `requestid` 和当前用户 openid；
- 不删除 `error_collects` 中的原始错题图片，也不删除 OSS 图片文件；
- 错题集不存在或属于其他用户时返回 `404 ERROR_EXAM_COLLECTION_NOT_FOUND`；
- 重复删除同一 requestid 时，后续请求返回 404。

成功响应：

```json
{
  "status": 200,
  "data": {
    "requestid": "382e509f-283a-40c0-a02e-112cd976fe0b",
    "deleted": true
  }
}
```

## 12. 更新旧版错题集页面布局

```http
PUT /api/error_collect/:requestid/pages
Content-Type: application/json
x-user-id: <当前用户 openid>
```

该接口用于旧版 `{version,pages}` 错题集，在已有页面之间移动 OSS 图片地址。

```json
{
  "schema": {
    "version": 1,
    "pages": [
      {
        "error_exams": [
          "https://fms.whalepea.com/pub/openid-1/error_exam_1.jpg"
        ]
      },
      {
        "error_exams": [
          "https://fms.whalepea.com/pub/openid-1/error_exam_2.jpg"
        ]
      }
    ]
  }
}
```

约束：

- `pages` 数量为 `1-100`；
- 图片总数不能超过 `200`；
- 只能移动已有图片；
- 不能增加、删除或替换图片；
- 同一图片地址不能重复。

merge 生成的 `{ requestid, height }[][]` 错题集不支持调用该接口。需要调整分页时，重新调用
`POST /api/error_collect/merge`。

## 13. 数据库结构

### 13.1 `error_collects`

单张错题图片上传记录。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `bigint unsigned` | 自增主键 |
| `requestid` | `varchar(64)` | 图片 UUID，唯一索引 |
| `openid` | `varchar(128)` | 当前用户 openid，普通索引 |
| `exams_pic` | `varchar(1024)` | OSS 图片地址 |
| `created_at` | `datetime` | 创建时间 |
| `updated_at` | `datetime` | 更新时间 |

索引：

- `uk_error_collects_requestid(requestid)`：唯一；
- `idx_error_collects_openid(openid)`：普通索引。

### 13.2 `error_exam_collection`

保存 merge 后的错题集。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `bigint unsigned` | 自增主键 |
| `requestid` | `varchar(64)` | 错题集 UUID，唯一索引 |
| `openid` | `varchar(128)` | 当前用户 openid，普通索引 |
| `exam_name` | `varchar(128)` | 试卷名称，可为 `NULL` |
| `exam_category` | `varchar(128)` | 试卷分类，可为 `NULL` |
| `schema_content` | `json` | merge 后为 `{ requestid, height }[][]` |
| `created_at` | `datetime` | 创建时间 |
| `updated_at` | `datetime` | 更新时间 |

迁移文件：

- `prddoc/migrations/20261214-add-error-exam-collection-metadata.sql`
- `prddoc/migrations/20261212-create-error-collects.sql`
- `prddoc/prod-schema-update.sql`

## 14. 错误响应

错误统一返回：

```json
{
  "status": 400,
  "message": "schema_content 必须是 { requestid, height }[][]",
  "code": "INVALID_ERROR_COLLECT_MERGE_SCHEMA"
}
```

调用方应同时检查 HTTP 状态和响应体 `status`。

| 业务码 | HTTP 状态 | 说明 |
| --- | --- | --- |
| `AUTH_REQUIRED` | `401` | 缺少当前用户身份 |
| `VIP_REQUIRED` | `403` | 会员无效或已过期 |
| `CROP_ENHANCE_IMAGE_FAILED` | `502` | 文档切边矫正失败 |
| `CROP_ENHANCE_IMAGE_EMPTY` | `502` | 切边矫正未返回图片 |
| `INVALID_ERROR_EXAM_IMAGES` | `400` | `base64_list` 为空、不是数组或数量超限 |
| `INVALID_ERROR_EXAM_IMAGE` | `400` | 某张图片格式、大小或内容无效 |
| `ERROR_COLLECT_IMAGE_UPLOAD_FAILED` | `502` | 单张错题图片上传 OSS 失败 |
| `INVALID_ERROR_COLLECT_MERGE_SCHEMA` | `400` | `schema_content` 结构或 `height` 无效，或页数/数量超限 |
| `INVALID_ERROR_EXAM_COLLECTION_METADATA` | `400` | `exam_name` 或 `exam_category` 类型错误或长度超过 128 |
| `INVALID_ERROR_COLLECT_REQUEST_IDS` | `400` | `requestids` 为空、类型错误、包含无效值或数量超限 |
| `DUPLICATE_ERROR_COLLECT_REQUEST_ID` | `400` | merge 或图片查询中同一个 requestid 重复出现 |
| `INVALID_ERROR_COLLECT_REQUEST_ID` | `400` | requestid 不存在或不属于当前用户 |
| `INVALID_ERROR_EXAM_REQUEST_ID` | `400` | 查询错题集的 requestid 格式无效 |
| `ERROR_EXAM_COLLECTION_NOT_FOUND` | `404` | 错题集不存在或无权访问 |
| `INVALID_ERROR_EXAM_SCHEMA` | `400` | 更新旧版错题集时 schema 无效 |
| `ERROR_EXAM_IMAGES_CHANGED` | `400` | 更新旧版错题集时增加、删除或替换了图片 |
| `ERROR_EXAM_IMAGE_UPLOAD_FAILED` | `502` | 旧版检测流程裁剪图片上传 OSS 失败 |
