# Next.js H5 扫码登录开发文档

本文给出 Next.js App Router 的 SSR 接入方式。H5 服务负责生成 scene、获取小程序码、代理轮询、在 HttpOnly cookie 中保存后端 UUID token，并在后续 SSR/API 请求中用 token 换取 openid。

小程序端实现见 [admin-login-miniprogram.md](./admin-login-miniprogram.md)。

## 1. 数据流

1. Next.js layout 在服务端判断是否已经登录。
2. 未登录时，layout 生成 32 位 scene，并调用后端生成小程序码。
3. layout 把 `scene`、`image` 传给 client 组件。
4. client 每 3 秒调用一次 Next.js 的 `/api/admin/login/status` route。
5. route 代理后端 `GET /api/admin/login/status?scene=...`。
6. 后端返回 `state: "ready"` 后，route 把 token 写入 HttpOnly cookie，只把 openid 返回给 client。
7. 后续 SSR 或 route 从 cookie 读取 token，调用后端 `POST /api/admin/openid` 换取 openid。
8. token 超过 `expires_time` 后，后端返回 401，H5 清理登录态并重新生成二维码。

浏览器 JavaScript 不应读取 token。token 的写入和换取都应发生在 Next.js 服务端。

## 2. 环境变量

```bash
BACKEND_API_BASE_URL=https://api.example.com
ADMIN_SESSION_COOKIE=admin_login_token
```

生产环境 cookie 使用 `secure: true`。本地 HTTP 联调可设置
`ADMIN_COOKIE_SECURE=false`。

## 3. 服务层

创建 `lib/admin-login.ts`，并确保该文件只在服务端使用：

```ts
import 'server-only';
import { cookies } from 'next/headers';

const BACKEND_API_BASE_URL = process.env.BACKEND_API_BASE_URL!;
const SESSION_COOKIE =
  process.env.ADMIN_SESSION_COOKIE || 'admin_login_token';

interface BackendResponse<T> {
  status: number;
  data: T;
  message?: string;
}

export interface AdminLoginStatus {
  state: 'pending' | 'ready' | 'expired' | 'not_found';
  scene: string;
  token?: string;
  openid?: string;
  expires_time?: string;
}

export interface AdminSession {
  openid: string;
  expires_time: string;
}

async function backendRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${BACKEND_API_BASE_URL}${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  const body = (await response.json()) as BackendResponse<T>;
  if (!response.ok) {
    throw new Error(body?.message || '后端请求失败');
  }
  return body.data;
}

export async function createAdminLoginCode(scene: string) {
  return backendRequest<{
    scene: string;
    page: string;
    image: string;
    expires_time: string;
  }>('/api/admin/getwxacodeunlimit', {
    method: 'POST',
    body: JSON.stringify({
      scene,
      page: 'pages/welcome/welcome',
    }),
  });
}

export async function pollAdminLoginScene(scene: string) {
  return backendRequest<AdminLoginStatus>(
    `/api/admin/login/status?scene=${encodeURIComponent(scene)}`
  );
}

export async function exchangeAdminToken(token: string) {
  return backendRequest<AdminSession>('/api/admin/openid', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) {
    return null;
  }
  try {
    return await exchangeAdminToken(token);
  } catch {
    return null;
  }
}

export function getAdminSessionCookieName() {
  return SESSION_COOKIE;
}
```

> Next.js 14 及以前通常直接使用 `cookies()`；Next.js 15 及以后需要 `await cookies()`。修改后请运行 `next build` 确认 cookie API 与当前版本一致。

## 4. layout 中判断登录并生成 scene

`app/layout.tsx` 在服务端读取 cookie、校验 token，并为未登录请求生成新的 scene 和二维码：

```tsx
import { randomUUID } from 'crypto';
import type { ReactNode } from 'react';
import {
  createAdminLoginCode,
  getAdminSession,
} from '@/lib/admin-login';
import { AdminLoginProvider } from '@/components/admin-login-provider';

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getAdminSession();
  let initialLogin: {
    scene: string;
    image: string;
    expires_time: string;
  } | null = null;

  if (!session) {
    const scene = randomUUID().replace(/-/g, '');
    const code = await createAdminLoginCode(scene);
    initialLogin = {
      scene: code.scene,
      image: code.image,
      expires_time: code.expires_time,
    };
  }

  return (
    <html lang="zh-CN">
      <body>
        <AdminLoginProvider
          initialLogin={initialLogin}
          initialSession={session}
        >
          {children}
        </AdminLoginProvider>
      </body>
    </html>
  );
}
```

layout 应只把已登录标记或二维码数据传给 client；不要把 cookie 内容或后端 token 作为普通 props 传入浏览器。

## 5. 轮询状态并写入 HttpOnly cookie

创建 `app/api/admin/login/status/route.ts`：

```ts
import { NextRequest, NextResponse } from 'next/server';
import {
  getAdminSessionCookieName,
  pollAdminLoginScene,
} from '@/lib/admin-login';

export async function GET(request: NextRequest) {
  const scene = request.nextUrl.searchParams.get('scene');
  if (!scene) {
    return NextResponse.json(
      { state: 'not_found', message: 'scene is required' },
      { status: 400 }
    );
  }

  try {
    const status = await pollAdminLoginScene(scene);
    const headers = {
      'Cache-Control': 'no-store, max-age=0',
    };
    if (status.state !== 'ready' || !status.token || !status.openid) {
      return NextResponse.json(status, { headers });
    }

    const maxAge = Math.max(
      1,
      Math.floor(
        (new Date(status.expires_time!).getTime() - Date.now()) / 1000
      )
    );
    const response = NextResponse.json(
      {
        state: 'ready',
        openid: status.openid,
        expires_time: status.expires_time,
      },
      { headers }
    );
    response.cookies.set(getAdminSessionCookieName(), status.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge,
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      {
        state: 'error',
        message: error instanceof Error ? error.message : '轮询失败',
      },
      {
        status: 502,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }
}
```

这个 route 是 token 唯一进入浏览器 cookie 的位置。client 只收到 openid，不接收后端 UUID token。

## 6. client 组件每 3 秒轮询

`components/admin-login-provider.tsx`：

```tsx
'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import type { AdminSession } from '@/lib/admin-login';

interface LoginCode {
  scene: string;
  image: string;
  expires_time: string;
}

interface AdminLoginContextValue {
  isLogin: boolean;
  openid: string | null;
  loginCode: LoginCode | null;
  pollState: 'idle' | 'pending' | 'ready' | 'expired' | 'error';
}

const AdminLoginContext =
  createContext<AdminLoginContextValue | null>(null);

export function AdminLoginProvider({
  initialLogin,
  initialSession,
  children,
}: {
  initialLogin: LoginCode | null;
  initialSession: AdminSession | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [openid, setOpenid] = useState(initialSession?.openid || null);
  const [pollState, setPollState] = useState<
    'idle' | 'pending' | 'ready' | 'expired' | 'error'
  >(initialSession ? 'ready' : initialLogin ? 'pending' : 'idle');
  const stoppedRef = useRef(false);

  useEffect(() => {
    if (!initialLogin || initialSession) {
      return;
    }
    stoppedRef.current = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      if (stoppedRef.current) {
        return;
      }
      try {
        const response = await fetch(
          `/api/admin/login/status?scene=${encodeURIComponent(
            initialLogin!.scene
          )}`,
          {
            cache: 'no-store',
          }
        );
        const result = await response.json();
        if (result.state === 'ready') {
          setOpenid(result.openid);
          setPollState('ready');
          stoppedRef.current = true;
          router.refresh();
          return;
        }
        if (result.state === 'expired' || result.state === 'not_found') {
          setPollState('expired');
          stoppedRef.current = true;
          return;
        }
        setPollState('pending');
      } catch {
        setPollState('error');
      }
      if (!stoppedRef.current) {
        timer = setTimeout(poll, 3000);
      }
    }

    poll();
    return () => {
      stoppedRef.current = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [initialLogin, initialSession, router]);

  return (
    <AdminLoginContext.Provider
      value={{
        isLogin: Boolean(openid),
        openid,
        loginCode: initialLogin,
        pollState,
      }}
    >
      {children}
    </AdminLoginContext.Provider>
  );
}

export function useAdminLogin() {
  const value = useContext(AdminLoginContext);
  if (!value) {
    throw new Error('useAdminLogin must be used inside AdminLoginProvider');
  }
  return value;
}
```

这里使用串行的 `setTimeout`，上一次接口返回后才安排下一次轮询，避免网络较慢时多个请求堆叠。

## 7. 登录页

`app/validlogin/page.tsx`：

```tsx
'use client';

import { useAdminLogin } from '@/components/admin-login-provider';

export default function ValidLoginPage() {
  const { isLogin, openid, loginCode, pollState } = useAdminLogin();

  if (isLogin) {
    return (
      <main>
        <h1>登录成功</h1>
        <p>当前用户：{openid}</p>
      </main>
    );
  }

  return (
    <main>
      <h1>管理员扫码登录</h1>
      <p>请使用微信扫描二维码，并在小程序中点击“确认登录”。</p>
      {loginCode ? (
        <img src={loginCode.image} alt="管理员登录小程序码" width={240} />
      ) : null}
      {pollState === 'pending' ? <p>等待扫码确认...</p> : null}
      {pollState === 'expired' ? (
        <p>二维码已过期，请刷新页面重新获取。</p>
      ) : null}
      {pollState === 'error' ? <p>网络异常，正在重试...</p> : null}
    </main>
  );
}
```

二维码不包含 token。client 只使用 scene 轮询；登录成功后的 HttpOnly cookie 由 Next.js route 设置。

## 8. 用 token 换取 openid

任何需要登录态的服务端页面都可以：

```ts
import { redirect } from 'next/navigation';
import { getAdminSession } from '@/lib/admin-login';

export default async function AdminPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect('/validlogin');
  }
  return <div>openid: {session.openid}</div>;
}
```

`getAdminSession()` 读取 HttpOnly cookie 中的 token，并调用后端
`POST /api/admin/openid` 校验数据库中的过期时间。后端成功响应：

```json
{
  "status": 200,
  "data": {
    "openid": "oX...",
    "expires_time": "2026-11-15T10:00:00.000Z"
  }
}
```

token 不存在或超过 24 小时时，后端返回 HTTP 401：

```json
{
  "status": 401,
  "message": "登录已过期，请重新扫码"
}
```

## 9. 后端接口汇总

| 方法 | 路径 | 用途 | 鉴权 |
| --- | --- | --- | --- |
| `POST` | `/api/admin/getwxacodeunlimit` | 生成带 scene 的小程序码 | 服务端调用 |
| `GET` | `/api/admin/login/status?scene=...` | H5 轮询登录状态 | scene 即凭证 |
| `POST` | `/api/auth/wechat-login` | 小程序 code 换 openid | 小程序 code |
| `POST` | `/api/admin/login` | 提交 scene 和 openid | scene 即凭证 |
| `POST` | `/api/admin/openid` | UUID token 换 openid | 数据库 token |

## 10. 配置、安全与测试

后端环境变量：

```bash
WX_APP_ID=小程序 AppID
WX_APP_SECRET=小程序 AppSecret
ADMIN_LOGIN_PENDING_TTL_SECONDS=300
ADMIN_LOGIN_SESSION_TTL_SECONDS=86400
ADMIN_LOGIN_MINIPROGRAM_PAGE=pages/welcome/welcome
```

注意事项：

- H5 和 Next.js 只应通过 HTTPS 传输 token；生产 cookie 必须启用 `secure`。
- 不要把后端 UUID token 放进 URL、`localStorage`、日志或 React 普通 props。
- scene 由服务端生成，使用 32 位随机值；不要使用递增数字或用户可控短串。
- `ADMIN_LOGIN_SESSION_TTL_SECONDS` 默认严格为 24 小时。除非产品明确要求，不要延长。
- `getwxacodeunlimit` 接口未做业务登录鉴权，生产环境应结合网关限流，防止二维码生成被滥用。
- `adminlogin_table` 中过期的待扫码记录可以定期清理；清理条件建议为
  `expires_time < NOW() - INTERVAL 1 DAY`。

验证建议：

1. 创建一个 scene 并确认 `adminlogin_table` 出现待登录记录。
2. 小程序提交后确认 `token`、`openid`、`expires_time` 被写入。
3. 调用 Next.js 轮询 route，确认响应带 `Set-Cookie` 且 cookie 为 HttpOnly。
4. 读取 cookie 调用 `getAdminSession()`，确认能换取 openid。
5. 把 `expires_time` 手工改为过去时间，确认换取接口返回 401，H5 回到二维码页面。
