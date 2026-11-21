# 文件上传接口

本文只包含两个非转化上传接口：

- `POST /api/file/upload`：上传 `multipart/form-data` 文件，原样转存到 OSS；
- `POST /api/file/base64_to_image`：上传 JSON 中的单张图片 Base64，解码后原样转存到 OSS。

两者都需要 `x-user-id: <openid>`，都不做压缩或格式转换。通用文件上传返回完整
OSS URL；Base64 图片转存返回 OSS 相对路径。

## 1. 通用文件上传

```http
POST /api/file/upload
Content-Type: multipart/form-data
x-user-id: <openid>
```

FormData 字段：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `file` | File | 是 | 要转存的文件 |

服务端只处理第一个文件。文件最大 `10MB`，扩展名白名单为：

```text
.jpg .jpeg .png .gif .bmp .wbmp .webp .pdf .svg
```

### 1.1 浏览器 / H5

```ts
async function uploadFile(file: File, openid: string) {
  const form = new FormData();
  form.append('file', file);

  const response = await fetch(`${API_BASE_URL}/api/file/upload`, {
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

不要手动设置 `Content-Type: multipart/form-data`，浏览器会自动添加 boundary。

### 1.2 微信小程序

```ts
function uploadFile(filePath: string, openid: string) {
  return new Promise<string>((resolve, reject) => {
    wx.uploadFile({
      url: `${API_BASE_URL}/api/file/upload`,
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
      fail(error) {
        reject(new Error(error.errMsg || '文件上传失败'));
      },
    });
  });
}
```

### 1.3 curl

```bash
curl -X POST "$API_BASE_URL/api/file/upload" \
  -H 'x-user-id: <openid>' \
  -F 'file=@./example.pdf'
```

### 1.4 成功响应

```json
{
  "status": 200,
  "data": "https://fms.whalepea.com/pub/openid-1/1761283200000_ab12cd.pdf"
}
```

`data` 已经是完整可访问 URL，可直接保存或传给其他接口。该接口不自动写入
`myupload` 文件记录。

## 2. Base64 图片转存

```http
POST /api/file/base64_to_image
Content-Type: application/json
x-user-id: <openid>
```

请求体：

```json
{
  "base64": "data:image/png;base64,iVBORw0KGgo..."
}
```

`base64` 支持完整 Data URL 或裸 Base64。服务端会去掉 Data URL 前缀，并原样上传
解码后的字节。

### 2.1 浏览器 / H5

```ts
async function uploadBase64Image(base64: string, openid: string) {
  const response = await fetch(
    `${API_BASE_URL}/api/file/base64_to_image`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': openid,
      },
      body: JSON.stringify({ base64 }),
    }
  );
  const body = await response.json();
  if (!response.ok || body.status !== 200) {
    throw new Error(body.message || '图片上传失败');
  }
  return body.data as string;
}
```

从 `File` 读取 Base64：

```ts
function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const base64 = await fileToBase64(file);
const filePath = await uploadBase64Image(base64, openid);
```

### 2.2 微信小程序

```ts
function uploadBase64Image(base64: string, openid: string) {
  return new Promise<string>((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}/api/file/base64_to_image`,
      method: 'POST',
      header: {
        'Content-Type': 'application/json',
        'x-user-id': openid,
      },
      data: { base64 },
      success({ statusCode, data: body }) {
        if (statusCode !== 200 || body.status !== 200) {
          reject(new Error(body.message || '图片上传失败'));
          return;
        }
        resolve(body.data);
      },
      fail(error) {
        reject(new Error(error.errMsg || '图片上传失败'));
      },
    });
  });
}
```

### 2.3 curl

```bash
curl -X POST "$API_BASE_URL/api/file/base64_to_image" \
  -H 'Content-Type: application/json' \
  -H 'x-user-id: <openid>' \
  -d '{"base64":"data:image/png;base64,iVBORw0KGgo..."}'
```

### 2.4 成功响应

```json
{
  "status": 200,
  "data": "pub/openid-1/1761283200000_ab12cd.png"
}
```

`data` 是 OSS 相对路径，不是完整 URL。访问地址为：

```ts
const fileUrl = `https://fms.whalepea.com/${data.replace(/^\/+/, '')}`;
```

服务端生成的文件名固定以 `.png` 结尾，但不会改变图片实际字节或格式。该接口也不
自动写入 `myupload`。

## 3. 如何选择

| 场景 | 使用接口 |
| --- | --- |
| 已有 `File`、`Blob` 或小程序临时文件 | `/api/file/upload` |
| 只有 Canvas Data URL 或 Base64 字符串 | `/api/file/base64_to_image` |
| 需要完整 OSS URL | `/api/file/upload` |
| 只需内部相对路径，后续统一拼文件域名 | `/api/file/base64_to_image` |
| 文件超过 10MB 或扩展名不在白名单 | 先压缩或转换，再调用 |

