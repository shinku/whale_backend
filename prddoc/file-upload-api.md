# 通用文件上传接口对接文档（/api/file/upload）

## 1. 接口说明

`POST /api/file/upload` 用于将前端选择的文件以 `multipart/form-data` 上传到 OSS。
服务端只做转存，不进行图片压缩、格式转换或其他业务处理。

> 实际路径是 `/api/file/upload`，不是 `/api/upload`。

| 项 | 说明 |
| --- | --- |
| 请求方式 | `POST` |
| 请求路径 | `/api/file/upload` |
| Content-Type | `multipart/form-data` |
| 鉴权 | 必须携带请求头 `x-user-id`（用户 openid） |
| 响应格式 | `application/json; charset=utf-8` |
| 返回内容 | OSS 文件完整 URL |

控制器源码：`src/controller/file.ts` 的 `uploadFile` 方法。控制器使用 `@Api('/file')`
和 `@Post('/upload')` 组合成实际路径。

## 2. 请求参数

### 2.1 请求头

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `x-user-id` | 是 | 当前用户 openid，用于生成 `pub/<openid>/` 上传目录 |
| `Content-Type` | 是 | 使用 `multipart/form-data`，不要手动设置 boundary |

当前接口通过 `x-user-id` 识别用户，不支持仅通过 Bearer Token 调用。

### 2.2 FormData

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `file` | File | 是 | 要上传的文件 |

服务端读取 `multipart` 中的文件部件，字段名建议固定使用 `file`。一次只处理第一个文件；
如果传入多个文件，后续文件不会上传。

允许的文件扩展名：

```text
.jpg .jpeg .png .gif .bmp .wbmp .webp .pdf .svg
```

文件大小上限为 `10MB`。

## 3. 请求示例

### 3.1 curl

```bash
curl -X POST 'http://localhost:7001/api/file/upload' \
  -H 'x-user-id: <用户openid>' \
  -F 'file=@./example.pdf'
```

### 3.2 浏览器 / H5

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
  return body.data;
}
```

不要手动设置 `Content-Type: multipart/form-data`，浏览器会自动追加 boundary。

### 3.3 微信小程序

```ts
function uploadFile(filePath: string, openid: string) {
  return new Promise((resolve, reject) => {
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

## 4. 成功响应

`OssService.uploadFile` 返回 `{ data: url }`，全局响应包装后为：

```json
{
  "status": 200,
  "data": "https://fms.whalepea.com/pub/openid-1/1761283200000_ab12cd.pdf"
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `status` | number | 成功固定为 `200` |
| `data` | string | 上传后的 OSS 完整访问 URL |

服务端会使用 `buildUserOssPath` 将文件放到当前用户目录：

```text
pub/<openid>/<安全文件名>
```

其中 openid 和文件名都会经过路径安全处理。上传时禁止覆盖同名 OSS 对象。

## 5. 异常情况

常见失败场景：

| 场景 | 说明 |
| --- | --- |
| 没有传入文件 | 服务端无法取得上传文件 |
| 没有 `x-user-id` | 无法确定用户上传目录 |
| 扩展名不在白名单 | multipart 上传中间件拒绝请求 |
| 文件超过 10MB | 上传中间件或网关拒绝请求 |
| OSS 上传失败 | 返回服务端错误 |

业务异常由全局中间件统一处理，前端应同时判断 HTTP 状态和响应体 `status`。

## 6. 与 myupload 列表的关系

`POST /api/file/upload` 只上传并返回 OSS URL，**不会自动写入**
`user_record_cleanpaper_image`，因此不会自动出现在 `GET /api/file/myupload` 列表中。

需要出现在 `myupload` 的业务，应调用带有 `FileRecordMiddleware` 的业务上传接口，
或者由对应业务在成功后显式写入文件记录。

## 7. 与其他上传接口的区别

| 接口 | 用途 |
| --- | --- |
| `POST /api/file/upload` | 通用 multipart 文件转存，返回 OSS URL |
| `POST /api/file/base64_to_image` | 单张图片 Base64 转存，返回 OSS 相对路径 |
| `POST /api/file/upload/clear_hands_write` | 上传图片并清除手写笔迹 |
| `POST /api/file/upload/convert_file` | 上传文件并执行格式转换 |
| `GET /api/file/myupload` | 查询当前用户的文件记录列表 |

相关文档：

- [文件上传（非转化）接口总览](./file-upload-non-conversion-api.md)
- [文件列表接口](./file-my-upload-api.md)
- [Base64 图片转存接口](./file-base64-to-image-api.md)
- [图片 Base64 转 PDF](./file-base64-to-pdf-api.md)
- [图片 Base64 转 Word](./file-base64-to-word-api.md)
