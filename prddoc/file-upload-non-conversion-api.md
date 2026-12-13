# 文件上传（非转化）接口对接文档

本文汇总当前以 `multipart/form-data` 文件部件作为入口、且不执行文件格式转换的接口。
格式转换接口 `POST /api/file/upload/convert_file` 不在本文范围内。

## 1. 接口选型

| 接口 | 用途 | 上传后结果 | 典型场景 |
| --- | --- | --- | --- |
| `POST /api/file/upload` | 原样上传到 OSS | OSS 完整 URL | 只需保存文件，再由其他接口使用 |
| `POST /api/file/upload/clear_hands_write` | 清除图片中的手写笔迹 | OSS 相对路径 | 上传作业图片，得到干净题目图 |
| `POST /api/exam/help_check` | 检查并批改作业图片 | SSE 批改结果，不保存原图 | 上传作业图片后实时接收批改结果 |

三个接口都只处理本次 multipart 请求中的第一个文件，多文件请求中的后续文件会被忽略。

### 1.1 通用上传限制

上传中间件 `@midwayjs/upload` 只对以下路径解析 multipart：

```text
/api/file/upload
/api/file/upload/*
/api/exam/help_check
```

通用限制：

- 单个文件最大 `10MB`；
- 扩展名白名单：`.jpg`、`.jpeg`、`.png`、`.gif`、`.bmp`、`.wbmp`、
  `.webp`、`.pdf`、`.svg`；
- 推荐文件字段名固定使用 `file`；
- 客户端不要手动设置 `Content-Type: multipart/form-data`，浏览器、小程序和
  `curl -F` 会自动生成带 boundary 的请求头；
- `@Files()` 读取的是服务端临时文件，上传请求结束后由服务端清理。

### 1.2 鉴权

推荐统一携带：

```http
x-user-id: <用户 openid>
```

`/api/exam/help_check` 也支持：

```http
Authorization: Bearer <accessToken>
```

带手写擦除和作业检查接口挂了 `VipCheckMiddleware`。是否额外校验会员由服务端
`extra_config.json` 的 `vipCheckEnabled` 控制。

## 2. 通用文件上传

### 2.1 请求

| 项 | 值 |
| --- | --- |
| 方法 | `POST` |
| 路径 | `/api/file/upload` |
| Content-Type | `multipart/form-data` |
| 必填文件字段 | `file` |
| 鉴权 | 必须提供 `x-user-id` |

该接口只将文件转存到 OSS，不压缩、不转换、不写入 `myupload` 文件记录。

### 2.2 curl

```bash
curl -X POST 'http://127.0.0.1:7001/api/file/upload' \
  -H 'x-user-id: <用户openid>' \
  -F 'file=@./example.pdf'
```

### 2.3 浏览器 / H5

```ts
async function uploadFile(file: File, openid: string) {
  const form = new FormData();
  form.append('file', file);

  const response = await fetch('/api/file/upload', {
    method: 'POST',
    headers: {
      'x-user-id': openid,
    },
    body: form,
  });
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '文件上传失败');
  }
  return body.data as string;
}
```

### 2.4 微信小程序

```ts
function uploadFile(filePath: string, openid: string) {
  return new Promise<string>((resolve, reject) => {
    wx.uploadFile({
      url: 'https://<后端域名>/api/file/upload',
      filePath,
      name: 'file',
      header: {
        'x-user-id': openid,
      },
      success(response) {
        const body = JSON.parse(response.data);
        if (response.statusCode !== 200 || body.status !== 200) {
          reject(new Error(body.message || '文件上传失败'));
          return;
        }
        resolve(body.data);
      },
      fail: reject,
    });
  });
}
```

### 2.5 成功响应

```json
{
  "status": 200,
  "data": "https://fms.whalepea.com/pub/openid-1/1761283200000_ab12cd.pdf"
}
```

`data` 是可直接访问的完整 URL。OSS 对象路径格式为：

```text
pub/<安全处理后的openid>/<安全处理后的文件名>
```

详细说明见 [`file-upload-api.md`](./file-upload-api.md)。

## 3. 上传图片并清除手写笔迹

### 3.1 请求

| 项 | 值 |
| --- | --- |
| 方法 | `POST` |
| 路径 | `/api/file/upload/clear_hands_write` |
| Content-Type | `multipart/form-data` |
| 必填文件字段 | `file` |
| 文件类型 | 图片，建议使用 JPG / PNG / WEBP |
| 鉴权 | 推荐 `x-user-id`；会员校验开启时还需有效会员 |

服务端读取第一个上传文件的字节内容，调用手写擦除服务，将处理后的 JPG 上传到
当前用户的 OSS 目录。

可选入参可放在 multipart 字段或 URL query 中：

| 参数 | 允许值 | 作用 |
| --- | --- | --- |
| `crop` | `0`、`1` | 控制是否执行切边 |
| `crop_position` | `x1,y1,x2,y2,x3,y3,x4,y4` | 指定原图中的切边区域 |
| `doc_direction` | `0`、`1`、`2`、`3`、`4` | 控制方向转正；`0` 关闭转正，`4` 自动转正 |
| `mask_position` | `x1,y1,x2,y2,x3,y3,x4,y4` | 指定原图中的擦除区域 |
| `dewarp` | `0`、`1` | 控制是否执行弯曲矫正 |
| `binarization` | `0`、`1` | 控制是否执行锐化增强 |
| `image_type` | `0`、`1` | 控制输出黑白图或彩色图 |

`doc_direction` 不传时默认为 `4`，其他字段不传时保持原有默认行为。

### 3.2 curl

```bash
curl -X POST 'http://127.0.0.1:7001/api/file/upload/clear_hands_write' \
  -H 'x-user-id: <用户openid>' \
  -F 'file=@./homework.jpg'
```

### 3.3 浏览器 / H5

```ts
async function clearHandwriting(file: File, openid: string) {
  const form = new FormData();
  form.append('file', file);

  const response = await fetch('/api/file/upload/clear_hands_write', {
    method: 'POST',
    headers: {
      'x-user-id': openid,
    },
    body: form,
  });
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '清除手写笔迹失败');
  }
  if (body.code === 40003) {
    throw new Error(body.message || '上游服务余额不足');
  }

  const filePath = body.file as string;
  return {
    file: filePath,
    url: `https://fms.whalepea.com/${filePath.replace(/^\/+/, '')}`,
  };
}
```

### 3.4 微信小程序

```ts
function clearHandwriting(filePath: string, openid: string) {
  return new Promise<{ file: string; url: string }>((resolve, reject) => {
    wx.uploadFile({
      url: 'https://<后端域名>/api/file/upload/clear_hands_write',
      filePath,
      name: 'file',
      header: {
        'x-user-id': openid,
      },
      success(response) {
        const body = JSON.parse(response.data);
        if (response.statusCode !== 200 || body.status !== 200) {
          reject(new Error(body.message || '清除手写笔迹失败'));
          return;
        }
        if (body.code === 40003) {
          reject(new Error(body.message || '上游服务余额不足'));
          return;
        }

        const file = body.file as string;
        resolve({
          file,
          url: `https://fms.whalepea.com/${file.replace(/^\/+/, '')}`,
        });
      },
      fail: reject,
    });
  });
}
```

### 3.5 成功响应

```json
{
  "status": 200,
  "file": "pub/openid-1/1761283200000_ab12cd_after.jpg"
}
```

`file` 是 OSS 相对路径，不是完整 URL。访问地址为：

```text
https://fms.whalepea.com/pub/openid-1/1761283200000_ab12cd_after.jpg
```

当前接口挂了 `FileRecordMiddleware`：请求带 `x-user-id` 时，成功产物会异步写入
文件记录，可在 `GET /api/file/myupload` 中查询。仅使用 Bearer Token 能完成用户识别，
但当前文件记录中间件仍以 `x-user-id` 为准；需要出现在 `myupload` 时请同时携带
`x-user-id`。

上游余额不足时，接口仍返回 HTTP `200` 和 `status: 200`，但会带业务失败码：

```json
{
  "status": 200,
  "code": 40003,
  "message": "当前主账户余额不足，请联系官方充值"
}
```

调用方必须额外判断 `code`。

## 4. 上传作业图片并检查

### 4.1 请求

`POST /api/exam/help_check` 支持两种图片入口：

| 调用方式 | Content-Type | 图片位置 |
| --- | --- | --- |
| multipart 上传 | `multipart/form-data` | 文件字段 `file` |
| JSON / URL | `application/json` | `image`、`imageBase64` 或 `image_url` |

multipart 模式要求：

- 字段名使用 `file`；
- 文件 MIME 类型必须以 `image/` 开头；
- 文件最大 `10MB`；
- 只提交一张完整作业图片，多页作业逐页调用；
- 只处理第一个上传文件。

接口每日次数默认上限为 5 次，可通过 `extra_config.json` 的
`examCheckDailyLimit` 调整。该接口返回 SSE，不返回普通 JSON。

### 4.2 curl

```bash
curl -N -X POST 'http://127.0.0.1:7001/api/exam/help_check' \
  -H 'x-user-id: <用户openid>' \
  -F 'file=@./exam.jpg'
```

如果服务端开启会员校验，也可使用登录 token：

```bash
curl -N -X POST 'http://127.0.0.1:7001/api/exam/help_check' \
  -H 'Authorization: Bearer <accessToken>' \
  -H 'x-user-id: <用户openid>' \
  -F 'file=@./exam.jpg'
```

### 4.3 浏览器 / H5

```ts
async function parseSse(response: Response) {
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: unknown = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');

      const event = /^event:\s*(.+)$/m.exec(block)?.[1] || 'message';
      const dataLine = /^data:\s*(.+)$/m.exec(block)?.[1];
      if (!dataLine) continue;
      const data = JSON.parse(dataLine);

      if (event === 'delta') {
        console.log(data.content);
      } else if (event === 'done') {
        result = data.data;
      } else if (event === 'error') {
        throw new Error(data.message || '作业检查失败');
      }
    }
  }

  if (!result) {
    throw new Error('流结束但没有收到 done 事件');
  }
  return result;
}

async function checkExam(file: File, openid: string) {
  const form = new FormData();
  form.append('file', file);

  const response = await fetch('/api/exam/help_check', {
    method: 'POST',
    headers: {
      'x-user-id': openid,
    },
    body: form,
  });
  return parseSse(response);
}
```

### 4.4 微信小程序

`wx.uploadFile` 不能通过 `onChunkReceived` 接收 SSE 分块。小程序内需要实时处理
`delta` 时，应先通过 `/api/file/upload` 上传图片，再使用
`wx.request({ enableChunked: true })` 给 `/api/exam/help_check` 传图片 URL。

```ts
async function checkExamInMiniProgram(localFilePath: string, openid: string) {
  const imageUrl = await uploadFile(localFilePath, openid);

  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let result: unknown = null;
    let streamError: any = null;

    const feed = (text: string) => {
      buffer += text;
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');

        const event = /^event:\s*(.+)$/m.exec(block)?.[1] || 'message';
        const dataLine = /^data:\s*(.+)$/m.exec(block)?.[1];
        if (!dataLine) continue;
        const data = JSON.parse(dataLine);

        if (event === 'done') {
          result = data.data;
        } else if (event === 'error') {
          streamError = data;
        }
      }
    };

    const task = wx.request({
      url: 'https://<后端域名>/api/exam/help_check',
      method: 'POST',
      enableChunked: true,
      responseType: 'arraybuffer',
      header: {
        'Content-Type': 'application/json',
        'x-user-id': openid,
      },
      data: { image: imageUrl },
      success({ statusCode }) {
        if (statusCode < 200 || statusCode >= 300) {
          reject(new Error(`HTTP ${statusCode}`));
        } else if (streamError) {
          reject(streamError);
        } else if (result) {
          resolve(result);
        } else {
          reject(new Error('流结束但没有收到 done 事件'));
        }
      },
      fail: reject,
    });

    task.onChunkReceived(({ data }) => {
      feed(decoder.decode(new Uint8Array(data), { stream: true }));
    });
  });
}
```

完整的小程序分块解析示例见
[`exam-help-check-api.md`](./exam-help-check-api.md#31-小程序流式请求)。

### 4.5 响应

响应类型为：

```http
Content-Type: text/event-stream; charset=utf-8
```

典型事件：

```text
event: delta
data: {"content":"{\"subject\":\"数学\","}

event: done
data: {"data":{"subject":"数学","questions":[]}}

event: error
data: {"status":502,"message":"Qwen 模型调用失败","code":"QWEN_REQUEST_FAILED"}
```

建流前的参数、鉴权或次数错误仍返回普通 JSON；建流后的模型错误通过 `event: error`
返回，调用方不能只看 HTTP 状态。

## 5. 文件记录与其他非转化接口

### 5.1 是否进入 `myupload`

| 接口 | 是否自动写入 `myupload` |
| --- | --- |
| `POST /api/file/upload` | 否 |
| `POST /api/file/upload/clear_hands_write` | 带 `x-user-id` 且成功时是 |
| `POST /api/exam/help_check` | 否 |

### 5.2 base64 图片直接转存

如果调用方拿到的是 Base64，而不是 File、Blob 或小程序临时文件，可以使用：

```http
POST /api/file/base64_to_image
Content-Type: application/json
x-user-id: <用户openid>
```

```json
{
  "base64": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg..."
}
```

该接口同样只做转存、不做格式转换，但入口是 JSON 而不是 multipart，因此在本文的
“multipart 上传接口”统计之外。详见
[`file-base64-to-image-api.md`](./file-base64-to-image-api.md)。

### 5.3 不在本文范围的接口

- `POST /api/file/upload/convert_file`：文件格式转换；
- `POST /api/file/base64_to_pdf`、`/api/file/base64_to_word`：图片内容生成或转换；
- `POST /api/file/expend_2_file`、`/api/file/html_to_pdf`、
  `/api/file/html_to_doc`、`/api/file/text_2_word`：生成目标文件；
- `POST /api/ai/subject/translate`：图片翻译。
