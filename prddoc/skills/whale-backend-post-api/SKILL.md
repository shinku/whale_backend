---
name: whale-backend-post-api
description: Integrate or troubleshoot Whale backend POST APIs in browser/H5 or WeChat Mini Program clients, including authentication, JSON, multipart upload, SSE streaming, payments, admin-only routes, and callback boundaries.
metadata:
  short-description: Call Whale backend POST APIs from frontend clients
---

# Whale Backend POST API

Use this skill when adding or debugging browser/H5 or WeChat Mini Program calls to
this backend. The inventory below covers every `POST` route currently registered
under `src/controller`.

This skill is for client integration. It does not cover `GET`, `PUT`, or `DELETE`
routes, backend implementation, database migrations, or deployment.

## 1. Client Rules

### 1.1 Base URL and identity

- Keep the backend origin in client configuration such as `API_BASE_URL`; do not
  hardcode production or localhost URLs into shared request helpers.
- Use `x-user-id: <openid>` for normal user identity in AI, exam, and file APIs.
- Use `Authorization: Bearer <accessToken>` for `/api/vip/*` and
  `/api/virtual-pay/*`. These routes reject requests without a bearer token.
- `VipCheckMiddleware` accepts Bearer first and otherwise falls back to
  `x-user-id`. Its membership check is controlled by server-side
  `extra_config.json`; still check for `401 AUTH_REQUIRED` and
  `403 VIP_REQUIRED`.
- Send `x-lane` only when the product has a non-default business lane. The
  backend default is `whale`.
- Never trust a user-entered openid as real authorization. In production,
  `x-user-id` must be injected by a trusted gateway or accompanied by the
  appropriate token strategy.

### 1.2 Response handling

Most successful controller objects are wrapped as:

```json
{
  "status": 200,
  "data": {}
}
```

Controller fields outside `data` are preserved, for example:

```json
{
  "status": 200,
  "data": "generated content",
  "requestid": "uuid"
}
```

Always check both the HTTP response and the JSON `status`. Error bodies have this
shape when the backend handles the error as JSON:

```json
{
  "status": 400,
  "message": "参数错误",
  "code": "OPTIONAL_BUSINESS_CODE"
}
```

There are two important exceptions:

- `clear_hands_write` can return HTTP `200` and `status: 200` with
  `code: 40003`; treat that code as a business failure.
- SSE routes return raw `text/event-stream`, not the JSON envelope. Errors that
  happen after streaming starts arrive as an `event: error`.

Do not log authorization tokens, WeChat login codes, full Base64 images, payment
signatures, callback bodies, or phone decryption inputs.

### 1.3 File result semantics

- `/api/file/upload` returns a complete OSS URL in `data`.
- Most generated file endpoints return an OSS object path such as
  `pub/<openid>/<file>`, not a complete URL.
- Build the public URL as:

```ts
const fileUrl = `https://fms.whalepea.com/${file.replace(/^\/+/, '')}`;
```

- A complete URL can be passed directly to later file-processing APIs that accept
  `file_url` or `file_urls`.
- Only upload-related routes parse `multipart/form-data`. Do not manually set the
  multipart `Content-Type` header; let `fetch`, `wx.uploadFile`, or `curl -F`
  generate its boundary.

### 1.4 JSON browser helper

```ts
async function postJson<T>(
  path: string,
  body: unknown,
  options: { openid?: string; accessToken?: string; signal?: AbortSignal } = {}
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options.openid ? { 'x-user-id': options.openid } : {}),
      ...(options.accessToken
        ? { Authorization: `Bearer ${options.accessToken}` }
        : {}),
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  const json = await response.json().catch(() => null);
  if (!response.ok || json?.status !== 200) {
    throw new Error(json?.message || `HTTP ${response.status}`);
  }
  return json as T;
}
```

### 1.5 Mini Program JSON helper

```ts
function postJson<T>(
  path: string,
  data: unknown,
  options: { openid?: string; accessToken?: string } = {}
): Promise<T> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method: 'POST',
      data,
      header: {
        'Content-Type': 'application/json',
        ...(options.openid ? { 'x-user-id': options.openid } : {}),
        ...(options.accessToken
          ? { Authorization: `Bearer ${options.accessToken}` }
          : {}),
      },
      success({ statusCode, data: body }) {
        if (statusCode < 200 || statusCode >= 300 || body?.status !== 200) {
          reject(new Error(body?.message || `HTTP ${statusCode}`));
          return;
        }
        resolve(body as T);
      },
      fail(error) {
        reject(new Error(error.errMsg || '网络请求失败'));
      },
    });
  });
}
```

### 1.6 SSE client rules

- Do not use browser `EventSource` for these APIs: it only performs `GET` and
  cannot send a JSON request body or custom headers.
- Browser/H5: use `fetch()` with `response.body.getReader()`.
- Mini Program: use `wx.request({ enableChunked: true })` and
  `task.onChunkReceived()`.
- A chunk boundary is not an event boundary. Buffer text until `\n\n`, then parse
  `event:` and `data:` lines.
- For `answer` and `delta` events, append content before rendering Markdown.

## 2. Complete POST Endpoint Index

Audience tags:

- `H5/小程序`: normal client-facing route.
- `H5`: primarily browser/admin web.
- `小程序`: primarily WeChat Mini Program.
- `后台`: admin/operator route; never build it into the end-user client.
- `回调`: server-to-server route; clients must not call it.
- `遗留`: compatibility or no-op route; do not use in new code.

| Audience | Method and path | Purpose | Body / transport |
| --- | --- | --- | --- |
| H5/小程序 | `POST /api/auth/wechat-login` | Exchange `wx.login` code for access token | JSON `code` |
| H5/小程序 | `POST /api/user/feed_back` | Submit user feedback | JSON `message`, `x-user-id` |
| 遗留 | `POST /api/operate/leaveMessage` | Echo message and image; no persistence | JSON `message`, `image` |
| H5 | `POST /api/screen/capture` | Capture URL as HTML and PNG Base64 | JSON `url` and capture options |
| H5/小程序 | `POST /api/ai/activity` | Legacy prompt-file AI generation | JSON `actId` or `prompt`, plus `config` |
| H5/小程序 | `POST /api/ai/subjects` | Generate content with custom system prompt | JSON `config`, `prompt` |
| H5/小程序 | `POST /api/ai/subject/translate` | Translate image text | JSON Base64 image, optional direction |
| H5/小程序 | `POST /api/ai/agent/chat` | Streaming learning-agent chat | JSON request, SSE response |
| H5/小程序 | `POST /api/exam/help_check` | Grade homework image | JSON image/URL or multipart file, SSE response |
| H5/小程序 | `POST /api/file/upload` | Upload file to OSS | multipart `file` |
| H5/小程序 | `POST /api/file/upload/clear_hands_write` | Remove handwriting | multipart image `file` |
| H5/小程序 | `POST /api/file/upload/convert_file` | Convert PDF to Word | multipart `file` or form `file_url`; query `type` |
| H5/小程序 | `POST /api/file/error_collect` | Auto-rectify, erase handwriting, and return wrong-question coordinates | JSON `media_id` Base64 |
| H5/小程序 | `POST /api/file/expend_2_file` | Combine image URLs into PDF/DOCX | JSON `file_urls`, `to_type` |
| H5/小程序 | `POST /api/file/base64_to_pdf` | Combine Base64 images into PDF | JSON `base64_list` |
| H5/小程序 | `POST /api/file/base64_to_word` | OCR one image into Word | JSON `base64` |
| H5/小程序 | `POST /api/file/base64_to_image` | Store one Base64 image as-is | JSON `base64` |
| H5/小程序 | `POST /api/file/html_to_pdf` | Render HTML to PDF | JSON `html` and print options |
| H5/小程序 | `POST /api/file/html_to_doc` | Convert HTML to DOCX | JSON `html`, `toStrategy` |
| H5/小程序 | `POST /api/file/text_2_word` | Convert plain text to Word | JSON `text` |
| H5/小程序 | `POST /api/vip/orders` | Create WeChat JSAPI VIP order | Bearer token, JSON plan |
| 小程序 | `POST /api/virtual-pay/before_pay_valid` | Create virtual-payment signatures | Bearer token, JSON payment data |
| 回调 | `POST /api/pay/wechat/notify/vip` | WeChat payment callback | Raw signed callback body |
| 回调 | `POST /api/pay/wechat/notify/refund` | WeChat refund callback | Raw signed callback body |
| H5 | `POST /api/admin/getwxacodeunlimit` | Generate admin-login Mini Program code | JSON optional `scene`, `page` |
| 小程序 | `POST /api/admin/login` | Confirm admin scan login | JSON `scene`, `openid` |
| H5 | `POST /api/admin/openid` | Exchange admin login token for openid | JSON `token` |
| 遗留 | `POST /api/wx/decrype_info` | Decrypt phone data with supplied session key | JSON encrypted fields |
| 回调 | `POST /api/wx_message` | WeChat message-push callback | Signed/encrypted query and body |
| 遗留 | `POST /api/convert/clear_hand_write` | Empty compatibility route | No usable contract |
| 后台 | `POST /admin/user/:userid/vip/infinity` | Grant permanent VIP | Path parameter |
| 后台 | `POST /admin/banner/` | Add banner | JSON banner fields |
| 后台 | `POST /admin/banner/sort` | Update one banner-column order | JSON `type`, `sort[]` |
| 后台 | `POST /admin/operator/` | Add App operation entry | JSON operator fields |
| 后台 | `POST /admin/vip/refund/:openid` | Refund latest paid VIP order | JSON `orderNo`, optional `reason` |

## 3. Authentication and User APIs

### 3.1 `POST /api/auth/wechat-login`

Mini Program login entry:

```json
{
  "code": "wx.login returned code"
}
```

Response:

```json
{
  "status": 200,
  "data": {
    "accessToken": "signed-token",
    "tokenType": "Bearer",
    "expiresIn": 7200,
    "user": {
      "openid": "openid"
    }
  }
}
```

Use `data.user.openid` for non-payment APIs and `data.accessToken` for strict
Bearer APIs. Re-login on `401`, invalid token, or token expiry.

### 3.2 `POST /api/user/feed_back`

Headers: `x-user-id`. Body:

```json
{
  "message": "反馈内容"
}
```

Response `data` is `"done"`. Missing `message` is an error.

### 3.3 `POST /api/operate/leaveMessage`

Legacy echo route:

```json
{
  "message": "text",
  "image": "base64 or URL"
}
```

It returns the same values and does not persist feedback. Use
`/api/user/feed_back` for real feedback.

### 3.4 `POST /api/wx/decrype_info`

Legacy phone-number decryption route:

```json
{
  "encrypted_data": "base64",
  "iv": "base64",
  "session_key": "base64"
}
```

It returns the phone number as `data`. Do not use this design in new clients:
passing a session key from the client is security-sensitive. Prefer server-side
WeChat APIs or a dedicated trusted backend flow.

## 4. AI and Exam APIs

### 4.1 `POST /api/ai/activity`

Legacy AI generation route. Supply either `prompt` or an existing `actId`.

```json
{
  "actId": "idiom_practice",
  "config": {
    "level": "medium",
    "type": ["fill_blank"],
    "count": 10
  }
}
```

Custom prompt form:

```json
{
  "prompt": "Only return the requested content",
  "config": {}
}
```

Response `data` is a string or a JSON string depending on the activity. The route
does not verify login or VIP.

### 4.2 `POST /api/ai/subjects`

Use the newer route for custom prompts:

```json
{
  "config": {
    "grade": "二年级上册",
    "count": 5
  },
  "prompt": "You are a teacher. Output only the exercise."
}
```

Response:

```json
{
  "status": 200,
  "data": "generated text",
  "requestid": "uuid"
}
```

The result is retained for 24 hours. Parse `data` only according to the contract
specified by the prompt; the backend does not guarantee structured JSON.

### 4.3 `POST /api/ai/subject/translate`

Accepts Base64 only, not multipart or a public image URL:

```json
{
  "source": "data:image/png;base64,iVBORw0KGgo...",
  "direction": "en_to_zh"
}
```

- `source` also accepts legacy aliases `imageBase64` and `image`.
- Decoded image limit: 10 MB.
- `direction`: `en_to_zh` by default, or `zh_to_pinyin`.
- Response `data.source` is an OSS relative path; `data.result[]` contains
  translated text plus `rect`, `color`, `background`, and `fontSize`.
- Response `id` can be used with AI subject record management APIs for 24 hours.

### 4.4 `POST /api/ai/agent/chat`

Browser/H5 JSON:

```json
{
  "message": "帮我制定一周复习计划",
  "imageBase64": "data:image/jpeg;base64,...",
  "history": [
    { "role": "user", "content": "previous message" },
    { "role": "assistant", "content": "previous answer" }
  ]
}
```

Rules:

- `message` is required and limited to 8000 characters.
- `imageBase64` is optional, one image only, max 10 MB, JPG/PNG/GIF/WebP.
- `history` uses only the last 20 valid messages and truncates each to 8000
  characters.
- Response is SSE with events `session`, `execution`, `answer`, `done`, `error`.
- Concatenate all `answer.content` values before rendering Markdown.
- Timeout risk is up to roughly five minutes; provide an explicit stop button
  using `AbortController` in H5.

### 4.5 `POST /api/exam/help_check`

Two transports:

JSON / URL:

```json
{
  "image": "https://fms.whalepea.com/pub/<openid>/exam.jpg"
}
```

Multipart:

```ts
const form = new FormData();
form.append('file', imageFile);
await fetch(`${API_BASE_URL}/api/exam/help_check`, {
  method: 'POST',
  headers: { 'x-user-id': openid },
  body: form,
});
```

- One image per request, maximum 10 MB.
- Multipart MIME must start with `image/`.
- JSON `image` may be a public URL, Data URL, bare Base64, or aliases
  `imageBase64` / `image_url`.
- Response is SSE with `delta`, `done`, `error`.
- Daily quota defaults to 5 and is controlled by `examCheckDailyLimit`.
- Mini Program chunked receiving cannot be combined with `wx.uploadFile`.
  Upload the image first, then call this endpoint with JSON and
  `wx.request({ enableChunked: true })`.

## 5. File APIs

For complete browser, Mini Program, and `curl` examples for the two general upload
routes, read [references/upload.md](references/upload.md).

### 5.1 Common file endpoints

| Path | Auth | Body | Success result |
| --- | --- | --- | --- |
| `/api/file/upload` | `x-user-id` | multipart `file` | `data` is complete OSS URL |
| `/api/file/upload/clear_hands_write` | VIP check; use `x-user-id` | multipart image `file` | `file` is relative OSS path |
| `/api/file/upload/convert_file` | VIP check; use `x-user-id` | multipart `file` or form `file_url` | `file` is converted DOCX path |
| `/api/file/base64_to_image` | `x-user-id` | `{ "base64": string }` | relative image path |

Multipart routes accept only the first file. Global limit is 10 MB and the
extension whitelist is:

```text
.jpg .jpeg .png .gif .bmp .wbmp .webp .pdf .svg
```

`clear_hands_write` example:

```ts
const form = new FormData();
form.append('file', homeworkImage);
const response = await fetch(
  `${API_BASE_URL}/api/file/upload/clear_hands_write`,
  {
    method: 'POST',
    headers: { 'x-user-id': openid },
    body: form,
  }
);
const json = await response.json();
if (json.code === 40003) {
  throw new Error(json.message || '上游余额不足');
}
```

It returns `file` as a relative path. With `x-user-id`, successful output is
recorded asynchronously and appears in `/api/file/myupload`.

`clear_hands_write` also accepts optional multipart or query parameters:
`crop`, `crop_position`, `doc_direction`, `mask_position`, `dewarp`,
`binarization`, and `image_type`. The server keeps `doc_direction=4` as the
default for backward compatibility; send `doc_direction=0` to disable automatic
orientation correction. `crop_position` requires `crop=1`.

`convert_file` currently only has implemented behavior for:

```text
POST /api/file/upload/convert_file?type=pdf2doc_textin
```

Although the controller defaults the query to `pdf2doc`, the service only
implements `pdf2doc_textin`. Always pass the explicit query value in clients.

### 5.2 Wrong-question detection

`POST /api/file/error_collect`

```json
{
  "media_id": "data:image/jpeg;base64,..."
}
```

- Image must decode to JPG/JPEG/PNG and be no larger than 5 MB.
- The caller does not provide corner coordinates. The server automatically
  detects the largest document quadrilateral.
- VIP check applies.
- The server rectifies the image with TextIn `crop_enhance_image`, then uses that
  same corrected image in parallel for handwriting erasure and Base64
  wrong-question detection.
- Returns detection information (`code`, `message`, `data`) plus
  `eraser_result`, containing the handwriting-erasure upstream response body.
- The server does not crop wrong-question images, upload them to OSS, persist a
  collection, or return `requestid` / `error_exam_collection`.
- Detection dimensions and `location` coordinates refer to the rectified and
  detected image, not the original uploaded image.
- Use `moveTo` / `lineTo` / `closePath`; the eight values are four quadrilateral
  vertices, not an axis-aligned rectangle.
- Existing GET/PUT wrong-question collection routes are for historical records
  only and are not populated by this POST.

### 5.3 Combine images into PDF/DOCX

`POST /api/file/expend_2_file`

```json
{
  "file_urls": [
    "https://fms.whalepea.com/pub/<openid>/page-1.jpg",
    "https://fms.whalepea.com/pub/<openid>/page-2.jpg"
  ],
  "to_type": "pdf"
}
```

- `file_urls` is required and must be a non-empty string array.
- `to_type`: `pdf` or `docx`, default `pdf`.
- VIP check applies.
- Response `data` is the generated relative file path.

`POST /api/file/base64_to_pdf`

```json
{
  "base64_list": [
    "data:image/png;base64,...",
    "data:image/jpeg;base64,..."
  ]
}
```

- Array order is PDF page order.
- VIP check applies.
- Response `data` is a relative PDF path.

### 5.4 Image to Word

`POST /api/file/base64_to_word`

```json
{
  "base64": "data:image/png;base64,..."
}
```

- One image per request.
- Supports Data URL or bare Base64.
- VIP check applies.
- Response `data` is a relative DOCX path.
- OCR output may differ from the original layout.

### 5.5 HTML and text exports

`POST /api/file/html_to_pdf`

```json
{
  "html": "<h1>标题</h1><p>正文</p>",
  "width": "120mm",
  "height": "180mm",
  "landscape": false,
  "print_background": true
}
```

- `html` is required.
- `width` / `height`: optional custom paper size with units; when omitted, `format` is used.
- `format`: `A4`, `A3`, or `Letter`; defaults to `A4` when `width` / `height` are omitted.
- Response `data` is a relative PDF path.

`POST /api/file/html_to_doc`

```json
{
  "html": "<h1>标题</h1><p>正文</p>",
  "toStrategy": "regural"
}
```

- `regural`: editable DOCX elements, more stable.
- `pdfkit-convert`: higher visual fidelity, page images inside DOCX, larger and
  not fully editable.
- Response `data` is a relative DOCX path.

`POST /api/file/text_2_word`

```json
{
  "text": "第一行\n第二行"
}
```

- VIP check applies.
- Response `data` is a relative DOCX path.

The HTML and text export routes require `x-user-id`. HTML/file conversion can
take several seconds; set a client timeout of at least 30 seconds.

## 6. VIP and Payment APIs

### 6.1 `POST /api/vip/orders`

Requires `Authorization: Bearer <accessToken>`.

```json
{
  "planId": "quarter",
  "quantity": 1
}
```

- Current plans: `month`, `quarter`, `year`.
- `quantity` currently must be 1.
- Price comes from the backend; client-supplied amounts are ignored.
- Response `data.payment` can be passed directly to `wx.requestPayment`.
- `wx.requestPayment` success does not mean VIP entitlement has been applied.
  Poll the existing order GET endpoint until status becomes `paid`.
- Strict payment routes are rate limited to 10 POST requests per user per minute.

### 6.2 `POST /api/virtual-pay/before_pay_valid`

Requires `Authorization: Bearer <accessToken>`.

```json
{
  "code": "fresh wx.login code",
  "env": 1,
  "productId": "vip_9_9",
  "price": 990
}
```

- `env`: `0` production, `1` sandbox.
- `price` is a positive integer in cents, not yuan and not a string.
- `productId` uses 1-64 letters, digits, `_`, or `-`.
- The backend compares the openid from `code` with the bearer token openid.
- Response includes `signData`, `paySig`, `signature`, and `mode`.
- Pass `signData` to `wx.requestVirtualPayment` without re-serializing it.
- Payment success is not entitlement delivery; the backend waits for WeChat
  delivery notification or verified order query.

### 6.3 Payment callbacks

`POST /api/pay/wechat/notify/vip` and
`POST /api/pay/wechat/notify/refund` are strictly server-to-server. They read the
raw body and verify WeChat signature headers. Client applications must never call
or emulate these endpoints.

## 7. Admin Login and Admin APIs

### 7.1 Admin scan-login flow

1. H5 calls `POST /api/admin/getwxacodeunlimit`.
2. Mini Program scans the code, calls `/api/auth/wechat-login`, then calls
   `POST /api/admin/login` with `scene` and `openid`.
3. H5 receives the login token, calls `POST /api/admin/openid`, and keeps the
   resulting session in an HttpOnly cookie.

Generate code:

```json
{
  "scene": "optional-alphanumeric-scene",
  "page": "pages/welcome/welcome"
}
```

Response `data` includes `scene`, `page`, `image` Data URL, and
`expires_time`.

Confirm login:

```json
{
  "scene": "scene-from-clipboard",
  "openid": "openid-from-token"
}
```

Exchange token:

```json
{
  "token": "admin-login-token"
}
```

Admin login token lifetime defaults to 24 hours. Reject and restart the flow on
`LOGIN_SCENE_EXPIRED`, `LOGIN_SCENE_ALREADY_USED`, or
`LOGIN_TOKEN_EXPIRED`.

### 7.2 Operator-only POST routes

These routes currently have no controller-level authentication. They must be
protected by the admin gateway and must never be bundled into end-user H5 or
Mini Program code.

| Path | Required body |
| --- | --- |
| `POST /admin/user/:userid/vip/infinity` | No body; user id is in path |
| `POST /admin/banner/` | `banner_image` or `action`; optional `lane`, `name`, `desc`, `iconIndex`, `innerPageIndex`, `bannerIndex`, `type`, `status` |
| `POST /admin/banner/sort` | `type` and `sort: [{ id, index }]` |
| `POST /admin/operator/` | `icon`, `name`, `available_start`, `config`; optional `available_end` |
| `POST /admin/vip/refund/:openid` | `orderNo`; optional `reason`; optional `x-operator-id` |

The banner sort route updates the column selected by `type`:

```json
{
  "type": "icon",
  "sort": [
    { "id": 3, "index": 0 },
    { "id": 1, "index": 1 }
  ]
}
```

Use `type=icon`, `type=innerPage`, or `type=banner`. IDs and indexes must be
unique integers. The update is transactional.

For banner and operator routes, use a JSON request body. The refund route only
accepts the user's latest still-active paid order.

## 8. Server Callback and Legacy Boundaries

### 8.1 `POST /api/wx_message`

This is the WeChat Mini Program message-push callback. It validates
`msg_signature`, decrypts the payload, verifies the App ID, writes a push record,
and returns plain text `success`. Do not call it from client applications.

### 8.2 `POST /api/convert/clear_hand_write`

This route is currently a no-op compatibility stub. Use
`/api/file/upload/clear_hands_write` instead.

## 9. Client Implementation Checklist

- Select the exact route from the endpoint index and preserve HTTP `POST`.
- Use JSON unless the route explicitly says multipart, callback, or SSE.
- Use `x-user-id` for normal user APIs; use Bearer tokens for strict payment
  routes.
- Check HTTP status and body `status`; also inspect special `code` values.
- Process SSE incrementally and buffer by `\n\n`.
- Convert returned relative file paths into the file-domain URL before preview.
- Poll the relevant GET order/status endpoint after launching a payment; do not
  grant entitlements from a client success callback.
- Keep admin and callback routes out of end-user clients.
- When backend routes or body fields change, update this inventory and validate
  it against the route decorators in `src/controller`.
