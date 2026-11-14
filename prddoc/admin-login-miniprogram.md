# 小程序扫码登录开发文档

本文描述 H5 管理员扫码登录中的小程序端实现。当前流程使用已有首页
`pages/welcome/welcome` 承接二维码 `scene`，用户确认后把 `scene` 和当前用户
`openid` 提交给后端完成登录。

原登录页 `pages/validlogin/validlogin` 继续保留，可继续用于直接扫码登录；新生成的
小程序码默认进入首页。

H5 侧实现见 [admin-login-h5-nextjs.md](./admin-login-h5-nextjs.md)。

## 1. 登录流程

1. H5 服务调用后端 `POST /api/admin/getwxacodeunlimit`。
2. H5 传入固定页面 `pages/welcome/welcome`，后端用 `token_store` 中的小程序
   `access_token` 调用微信 `getwxacodeunlimit`。
3. 用户扫码进入小程序首页，微信把 `scene` 放在 `onLoad(options.scene)` 中。
4. 首页检测到 scene 后暂停原有的自动跳转，展示“确认登录”按钮。
5. 用户点击按钮，小程序调用 `wx.login()`，通过现有 `/api/auth/wechat-login`
   获取最新 openid。
6. 小程序调用后端 `POST /api/admin/login`，提交 `scene` 和 `openid`。
7. 后端生成 UUID token，并把 `adminlogin_table.expires_time` 设置为当前时间加
   24 小时。
8. H5 轮询到登录成功后，把 token 写入 HttpOnly cookie。

## 2. 后端接口

### 2.1 生成小程序码

```http
POST /api/admin/getwxacodeunlimit
Content-Type: application/json

{
  "scene": "可选，1-32 位字母、数字、下划线或短横线",
  "page": "可选，默认 pages/welcome/welcome"
}
```

成功响应：

```json
{
  "status": 200,
  "data": {
    "scene": "4d7f9653a93f45b684479ceb2bc69070",
    "page": "pages/welcome/welcome",
    "image": "data:image/png;base64,...",
    "expires_time": "2026-11-14T10:05:00.000Z"
  }
}
```

后端默认页面由 `ADMIN_LOGIN_MINIPROGRAM_PAGE` 控制，当前默认值为
`pages/welcome/welcome`。

### 2.2 微信登录换 openid

```http
POST /api/auth/wechat-login
Content-Type: application/json

{
  "code": "wx.login 返回的 code"
}
```

响应中的 `data.user.openid` 是当前小程序用户身份。

### 2.3 提交扫码登录

```http
POST /api/admin/login
Content-Type: application/json

{
  "scene": "H5 生成的小程序码 scene",
  "openid": "当前小程序用户的 openid"
}
```

成功响应：

```json
{
  "status": 200,
  "data": {
    "scene": "4d7f9653a93f45b684479ceb2bc69070",
    "openid": "oX...",
    "expires_time": "2026-11-15T10:00:00.000Z"
  }
}
```

可能的业务错误：

| code | 说明 |
| --- | --- |
| `LOGIN_SCENE_NOT_FOUND` | scene 不存在，通常是 H5 缓存了旧二维码 |
| `LOGIN_SCENE_EXPIRED` | 二维码超过待扫码有效期 |
| `LOGIN_SCENE_ALREADY_USED` | scene 已被另一个 openid 完成登录 |
| `INVALID_LOGIN_SCENE` | scene 格式不合法 |
| `INVALID_OPENID` | openid 为空或过长 |

## 3. 小程序首页接入

首页 `pages/welcome/welcome` 已存在于 `app.json`，不需要新增页面注册。首页正常打开
时仍保持原来的 2 秒自动跳转；只有带二维码 `scene` 打开时，才展示登录确认界面。

### 3.1 增加接口配置

在 `miniprogram/config/config.default.ts` 的 `API_TYPE` 增加：

```ts
adminLogin = "adminLogin",
```

在 `config` 映射中增加：

```ts
[API_TYPE.adminLogin]: "/api/admin/login",
```

### 3.2 增加共享登录工具

新建 `miniprogram/utils/adminLogin.ts`，首页和原 `validlogin` 页面共用这段逻辑：

```ts
import { API_TYPE, getApiUrl } from "../config/config.default";
import { pureRequest } from "./request";
import { ensureWechatAccessToken } from "./user";

interface IAdminLoginResponse {
  status?: number;
  message?: string;
  data?: {
    scene: string;
    openid: string;
    expires_time: string;
  };
}

export const normalizeLoginScene = (scene?: string) => {
  if (!scene) {
    return "";
  }
  let decoded = scene;
  try {
    decoded = decodeURIComponent(scene);
  } catch {
    decoded = scene;
  }
  return decoded.trim();
};

export const submitAdminLoginScene = async (scene: string) => {
  const normalizedScene = normalizeLoginScene(scene);
  if (!normalizedScene) {
    throw new Error("登录二维码参数无效，请重新扫码");
  }

  // 强制走一次 wx.login，确保提交的是当前微信用户的最新 openid。
  await ensureWechatAccessToken(true);
  const openid = getApp().globalData.userInfo?.openid || "";
  if (!openid) {
    throw new Error("获取用户 openid 失败，请重试");
  }

  const response = await pureRequest<IAdminLoginResponse>(
    getApiUrl(API_TYPE.adminLogin),
    "POST",
    {
      scene: normalizedScene,
      openid
    }
  );
  if (response.data.status !== 200) {
    throw new Error(response.data.message || "扫码登录失败，请重试");
  }
  return response.data.data;
};
```

### 3.3 修改首页逻辑

`miniprogram/pages/welcome/welcome.ts` 调整为：

```ts
import {
  normalizeLoginScene,
  submitAdminLoginScene
} from "../../utils/adminLogin";

let redirectTimer: number | undefined;

Page({
  data: {
    scene: "",
    submitting: false,
    loginError: ""
  },

  onLoad(options: Record<string, string | undefined>) {
    const scene = normalizeLoginScene(options.scene);
    if (scene) {
      this.setData({ scene });
      return;
    }
    redirectTimer = setTimeout(() => {
      wx.redirectTo({
        url: "/pages/index/index"
      });
    }, 2000);
  },

  async sendAdminLogin() {
    if (!this.data.scene || this.data.submitting) {
      return;
    }
    this.setData({
      submitting: true,
      loginError: ""
    });
    try {
      await submitAdminLoginScene(this.data.scene);
      wx.showToast({
        title: "登录成功，请返回网页",
        icon: "success",
        duration: 1500
      });
      setTimeout(() => {
        wx.redirectTo({
          url: "/pages/index/index"
        });
      }, 600);
    } catch (error) {
      this.setData({
        loginError:
          error instanceof Error ? error.message : "登录失败，请重试"
      });
    } finally {
      this.setData({ submitting: false });
    }
  },

  onUnload() {
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = undefined;
    }
  }
});
```

### 3.4 修改首页模板

`miniprogram/pages/welcome/welcome.wxml`：

```xml
<view class="welcome">
  <image src="../../assets/logo.svg" class="welcome-icon-img" />
  <text class="welcome-icon-text">鲸鱼擦除君</text>

  <view wx:if="{{scene}}" class="login-card">
    <view class="login-title">确认登录</view>
    <view class="login-description">
      登录后，当前小程序账号将授权网页端进入管理后台。
    </view>
    <button
      class="login-button"
      loading="{{submitting}}"
      disabled="{{submitting}}"
      bindtap="sendAdminLogin"
    >
      {{submitting ? "登录中" : "确认登录"}}
    </button>
    <view wx:if="{{loginError}}" class="login-error">{{loginError}}</view>
  </view>
</view>
```

### 3.5 修改首页样式

在 `miniprogram/pages/welcome/welcome.scss` 的 `.welcome` 中增加：

```scss
  .login-card {
    width: calc(100% - 72rpx);
    box-sizing: border-box;
    margin-top: 48rpx;
    padding: 40rpx 32rpx;
    border-radius: 24rpx;
    background: #ffffff;
    box-shadow: 0 12rpx 48rpx rgba(15, 23, 42, 0.12);
  }

  .login-title {
    color: #17233d;
    font-size: 38rpx;
    font-weight: 600;
    text-align: center;
  }

  .login-description {
    margin-top: 20rpx;
    color: #667085;
    font-size: 27rpx;
    line-height: 1.6;
    text-align: center;
  }

  .login-button {
    margin-top: 36rpx;
    color: #ffffff;
    background: #1677ff;
  }

  .login-error {
    margin-top: 24rpx;
    color: #d92d20;
    font-size: 26rpx;
    text-align: center;
  }
```

## 4. 保留原 validlogin 页面

原页面继续保留，不需要删除，也不需要从 `app.json` 移除。建议将原页面的登录提交逻辑改为
复用 `submitAdminLoginScene()`，避免首页和登录页各自维护一份 code/openid 流程：

```ts
import {
  normalizeLoginScene,
  submitAdminLoginScene
} from "../../utils/adminLogin";

Page({
  data: {
    scene: "",
    loading: false,
    error: ""
  },

  onLoad(options: Record<string, string | undefined>) {
    const scene = normalizeLoginScene(options.scene);
    this.setData({
      scene,
      error: scene ? "" : "登录参数无效，请重新扫码"
    });
  },

  async onLoginTap() {
    if (!this.data.scene || this.data.loading) {
      return;
    }
    this.setData({ loading: true, error: "" });
    try {
      await submitAdminLoginScene(this.data.scene);
      wx.showToast({
        title: "登录成功，请返回网页",
        icon: "success"
      });
    } catch (error) {
      this.setData({
        error: error instanceof Error ? error.message : "登录失败，请重试"
      });
    } finally {
      this.setData({ loading: false });
    }
  }
});
```

只有在新二维码需要兼容旧入口时，才显式传：

```json
{
  "scene": "4d7f9653a93f45b684479ceb2bc69070",
  "page": "pages/validlogin/validlogin"
}
```

默认 H5 流程不应再传该页面。

## 5. 配置和联调

后端和小程序需要确认：

- 后端配置 `WX_APP_ID`、`WX_APP_SECRET`。
- `getwxacodeunlimit` 的 `page` 必须是 `app.json` 中实际存在的页面路径，不带前导 `/`。
- 默认页面为 `pages/welcome/welcome`。如环境变量已设置为旧页面，请同步修改
  `ADMIN_LOGIN_MINIPROGRAM_PAGE`。
- `pages/welcome/welcome` 和 `pages/validlogin/validlogin` 都必须上传到对应小程序版本。
- 小程序后台已配置 `request` 合法域名。
- 二维码待扫码有效期由 `ADMIN_LOGIN_PENDING_TTL_SECONDS` 控制，默认 5 分钟。
- 登录成功后的 token 有效期默认是 24 小时。
- `token_store` 中已经过期的微信 `access_token`，以及 `adminlogin_table`
  中已经过期的扫码/登录会话，每天凌晨 3 点由 `TokenStoreCleanupTask` 清理。

如果二维码接口返回：

```json
{
  "status": 422,
  "message": "小程序页面 pages/welcome/welcome 不存在或未发布"
}
```

说明微信 `getwxacodeunlimit` 返回了 `41030`，需要检查页面路径、页面所在版本和是否已经发布。

联调时可以检查：

```sql
SELECT scene, openid, token, expires_time
FROM adminlogin_table
WHERE scene = '<scene>';
```

登录前 `token` 和 `openid` 为 `NULL`；登录后两者写入，`expires_time` 应比当前时间晚
24 小时。
