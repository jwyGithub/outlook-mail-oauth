# Relay · OAuth Redirect Workbench & Mail API

[English](./README_EN.md)

一个部署在 Cloudflare Workers 上的 Microsoft OAuth 2.0 授权工作台 + 邮箱 openapi 服务。授权流程使用浏览器 PKCE 完成授权码兑换；同时提供一套面向其他服务调用的邮箱 token / 邮件代理接口。

## 功能与边界

- Microsoft Entra ID v2.0 授权码流程，PKCE S256，仅支持 SPA（public client）模式。
- 授权回调由 `/callback` 页面按 `state` 写入 localStorage 回调存储，工作台页面每 200ms 轮询领取（取一次即删，互不串号），成功后回调页自动关闭。
- 授权成功后浏览器直接向 Microsoft token 端点兑换，无需 client_secret。
- 另提供 8 个 openapi 接口（`/check_token`、`/refresh_token`、`/refresh_batch`、`/get_mails` 等），供其他服务调用，Microsoft 响应原样透传。
- 本服务不存储任何凭证；openapi 调用方的 `client_id` 由调用方显式传入，服务端不代填。
- 工作台 token 仅在当前页面内存中显示；刷新或关闭原页面即丢失。

## 运行要求

- Node.js 与项目依赖兼容的运行环境
- pnpm 10（项目通过 `packageManager` 字段固定版本）
- Cloudflare 账户及 Wrangler 部署权限，仅在部署时需要
- 已创建的 Microsoft Entra ID 应用注册（**Single-page application** 平台类型）

## 快速开始

```bash
pnpm install
pnpm dev
```

本地启动后访问 `http://localhost:5000`。在 Azure 应用注册中配置完全一致的重定向地址：

```text
http://localhost:5000/callback
```

## Azure 应用注册配置

1. 打开 [Azure 门户](https://portal.azure.com/)，创建或选择一个应用注册。
2. 进入 **Authentication**，添加 **Single-page application** 平台，重定向 URI：

   ```text
   http://localhost:5000/callback
   ```

3. 在 **Overview** 复制 **Application (client) ID**，填入工作台。
4. 在 **API permissions** 按实际用途授予委托权限。界面默认提供 `offline_access`、`User.Read`、`Mail.ReadWrite`，可选 `Mail.Send`。

部署后，将 URI 替换为实际 Worker 地址，例如：

```text
https://<worker-name>.<account-subdomain>.workers.dev/callback
```

重定向 URI 必须与 Azure 中登记的值逐字符匹配。工作台会锁定为当前站点的 `/callback`，避免将授权码发送到任意地址。

## 工作台使用方法

1. 填写 Application (client) ID。
2. 按需选择 Microsoft Graph scopes。至少保留一个 scope。
3. 确认只读的 Redirect URI 已在 Azure 登记（SPA 平台）。
4. 点击 **Run OAuth Job**，在新开的 Microsoft 授权页完成登录和同意授权。
5. 授权成功后回调页自动关闭，原页面弹出 Token 结果或错误信息。

若浏览器拦截弹窗，工作台会在日志中输出授权地址；允许本站弹窗后重新发起即可。

## 授权流程

```text
原工作台标签页
  ├─ 在内存生成 state、code_verifier 和 S256 code_challenge
  ├─ 打开 Microsoft 授权页
  └─ 每 200ms 轮询 localStorage 回调存储，按 state 领取（最多 10 分钟）
                 │
Microsoft 登录与授权
                 │
                 ▼
/callback?code=...&state=...
  ├─ 校验回调参数（state 接受 16-64 位 hex）
  ├─ 按 state 写入 localStorage（只写一次）
  └─ 300ms 后自动关闭标签页
                 │
                 ▼
浏览器直接请求 Microsoft token 端点兑换（SPA，无 secret）
                 │
                 ▼
Token 仅保留在当前页面内存
```

### state 兼容性

回调校验接受 16-64 位 hex 的 `state`，与 `get_token.py` 的 `token_hex(16)` 生成值兼容；工作台自身生成 256 位 state。

## openapi 接口

除 `/callback` 外，以下接口均为 POST + JSON body，供其他服务调用，Microsoft 响应原样透传。完整参数与响应结构见 [API.md](./API.md)（人读版）与 [openapi.yaml](./openapi.yaml)（OpenAPI 3.1 规范）。

| 接口 | 用途 |
| --- | --- |
| `POST /check_token` | 校验 access_token 有效性（GET /v1.0/me），响应含 `sub` 账号唯一标识 |
| `POST /refresh_token` | 刷新 access_token；`client_id` 必传，响应含轮换后的新 refresh_token |
| `POST /refresh_batch` | 批量刷新（≤50 条，并发 1-10），单条独立成败，`invalid_grant` 即死号 |
| `POST /get_mails` | 邮件列表；支持 `unread_only`、`folder`（inbox/junkemail/...）、`top` |
| `POST /get_mail_detail` | 单封邮件全文（HTML body）或仅元数据 |
| `POST /send_mail` | 发送邮件（需 Mail.Send 权限） |
| `POST /mark_read` | 标记已读/未读 |
| `POST /delete_mail` | 删除邮件（软删除） |

### SPA 应用的 Origin 要求

Azure SPA 类型的应用兑换/刷新 token 时，Microsoft 强制要求请求携带 CORS `Origin` 头
且匹配注册的 redirect origin（错误码 `AADSTS90023`）。本服务在 `/refresh_token`
中自动透传调用方的 Origin（请求头优先，body `origin` 字段兜底）。

### 典型调用流程

```text
收验证码闭环：
refresh_token → get_mails(unread_only) → get_mail_detail(提取验证码)
  → mark_read → delete_mail（可选）

池子维护：
refresh_batch（一次 ≤50）→ ok=true 持久化新 refresh_token
  → error=invalid_grant 的死号清出池子
```

## 隐私与安全说明

### 项目不保存什么

- 工作台：`state`、PKCE verifier 与 token 仅存在于页面内存；回调结果通过 localStorage
  中转，领取即删（`takeCallbackResult` 为 pop 语义），残留条目 30 分钟后自动清理。
- openapi：服务端无状态，不落任何凭证；所有 Microsoft 响应透传，不做二次存储。
- 回调响应与 openapi 响应均设置 `Cache-Control: no-store` 等安全响应头。

### 仍需知悉的边界

- `/callback` 请求仍会经过 Cloudflare 和 Microsoft。应用不持久化，不代表云平台、浏览器扩展、企业网络或终端安全产品绝不会记录请求元数据。
- 任何能读取当前浏览器页面、开发者工具或被注入的脚本，都可能读取内存中的 Token。仅在可信设备和可信站点上使用。
- openapi 无鉴权：部署后请勿公开暴露，建议通过 Cloudflare Access / WAF 限制来源，或仅在可信内网使用。

## 部署到 Cloudflare Workers

1. 登录 Wrangler：

    ```bash
    pnpm exec wrangler login
    ```

2. 按需修改 [wrangler.jsonc](./wrangler.jsonc) 中的 `name`。
3. 部署：

    ```bash
    pnpm deploy
    ```

4. 从 Wrangler 输出获取 Worker 域名，并在 Azure 应用注册中登记 SPA 重定向 URI：

    ```text
    https://<实际域名>/callback
    ```

当前 `wrangler.jsonc` 没有 KV、D1、R2 或 Secret 绑定。

## 常用命令

```bash
pnpm test        # OAuth 参数测试
pnpm dev         # 本地开发服务器，端口 5000
pnpm build       # 生产构建与 TypeScript 检查
pnpm preview     # 预览构建产物
pnpm deploy      # 构建并部署到 Cloudflare Workers
pnpm cf-typegen  # 重新生成 Worker 环境类型
```

## 常见问题

### Azure 提示 redirect URI 不匹配

确认 Azure 平台类型为 **Single-page application**，协议、域名、端口、路径和末尾斜杠均与工作台只读字段完全一致。`/callback` 后不要额外添加查询参数或片段。

### 提示 AADSTS90023 / 需要 Origin

SPA 应用刷新 token 必须携带 Origin。浏览器场景自动满足；脚本调用 `/refresh_token` 时带 `Origin` 请求头或在 body 传 `origin` 字段。

### 页面一直等待回调

回调页与工作台必须同源。回调页会在写入结果后自动关闭；若被浏览器拦截了 `window.close()`（非脚本打开的标签页），手动关闭即可，不影响结果领取。

### 弹窗没有打开

允许当前站点打开弹窗后重试；工作台日志会显示可手动打开的授权 URL。

### 没有收到 refresh token

保留 `offline_access`，并确认对应应用注册和租户策略允许签发 refresh token。Token 签发由 Microsoft Entra ID 决定。

### /refresh_token 返回 invalid_grant

refresh_token 已失效（被轮换、过期或应用不一致），无法恢复，按死号处理。

## 开发与验证

```bash
pnpm test
pnpm build
```

测试覆盖回调参数限制与 token 请求体构造。

## 目录说明

```text
src/lib/pkce.ts             PKCE 与 state 生成
src/lib/ms-oauth.ts         Microsoft 授权地址和 token 兑换（SPA）
src/lib/oauth-types.ts      回调解析与 OAuth 数据类型
src/lib/callback-store.ts   localStorage 回调存储（store/pop/prune）
src/routes/index.tsx        工作台页面与浏览器端授权流程
src/routes/callback.tsx     回调页：写入存储、自动关窗、安全响应头
src/routes/__root.tsx       root middleware 挂载 openapi 路由
src/server/graph.ts         Microsoft Graph / token 端点封装（8 个接口）
openapi.yaml                OpenAPI 3.1 规范
API.md                      接口文档（人读版）
wrangler.jsonc              Cloudflare Worker 配置（无存储绑定）
```
