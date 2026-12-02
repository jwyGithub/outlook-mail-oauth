# Relay · OAuth Redirect Workbench

[English](./README_EN.md)

一个部署在 Cloudflare Workers 上的 Microsoft OAuth 2.0 授权调试工作台。它使用浏览器 PKCE 和同源回调通信完成授权码流程，设计目标是**不在应用中持久化用户的授权码、Token 或 Client Secret**。

## 功能与边界

- 支持 Microsoft Entra ID v2.0 授权码流程及 PKCE S256。
- 支持两种 Azure 应用平台注册类型：`Public · SPA` 与 `Confidential · Web`。
- 授权回调由 `/callback` 页面通过同源 `BroadcastChannel` 传回原工作台标签页。
- 不使用 Cloudflare KV、数据库、`localStorage` 或 `sessionStorage` 保存 OAuth 数据。
- Token 仅在当前工作台页面内存中显示；刷新或关闭原页面即丢失。
- 这是授权流程工具，不是 Token 存储、刷新或业务 API 代理服务。

## 运行要求

- Node.js 与项目依赖兼容的运行环境
- pnpm 10（项目通过 `packageManager` 字段固定版本）
- Cloudflare 账户及 Wrangler 部署权限，仅在部署时需要
- 已创建的 Microsoft Entra ID 应用注册

## 快速开始

```bash
pnpm install
pnpm dev
```

本地启动后访问 `http://localhost:3000`。在 Azure 应用注册中，必须为当前应用类型配置完全一致的重定向地址：

```text
http://localhost:3000/callback
```

## Azure 应用注册配置

1. 打开 [Azure 门户](https://portal.azure.com/)，创建或选择一个应用注册。
2. 进入 **Authentication**，按所选客户端模式添加平台和重定向 URI：

| 工作台模式           | Azure 平台类型          | 本地重定向 URI                   |
| -------------------- | ----------------------- | -------------------------------- |
| `Public · SPA`       | Single-page application | `http://localhost:3000/callback` |
| `Confidential · Web` | Web                     | `http://localhost:3000/callback` |

3. 在 **Overview** 复制 **Application (client) ID**，填入工作台。
4. 在 **API permissions** 按实际用途授予委托权限。界面默认提供 `offline_access`、`User.Read`、`Mail.ReadWrite`，可选 `Mail.Send`。
5. 仅在 `Confidential · Web` 模式下，于 **Certificates & secrets** 创建 Client Secret，并只在运行时粘贴到工作台。

部署后，将表中的 URI 替换为实际 Worker 地址，例如：

```text
https://<worker-name>.<account-subdomain>.workers.dev/callback
```

重定向 URI 必须与 Azure 中登记的值逐字符匹配。工作台会锁定为当前站点的 `/callback`，避免将授权码发送到任意地址。

## 使用方法

1. 选择与 Azure 平台类型相同的客户端模式。
2. 填写 Application (client) ID；在 Confidential 模式再填写 Client Secret。
3. 按需选择 Microsoft Graph scopes。至少保留一个 scope。
4. 确认只读的 Redirect URI 已在 Azure 登记。
5. 点击 **Run OAuth Job**，在新开的 Microsoft 授权页完成登录和同意授权。
6. 回调页会把结果发回原页面，原页面展示成功结果或错误信息。

若浏览器拦截弹窗，工作台会在日志中输出授权地址；允许本站弹窗后重新发起即可。

## 授权流程

```text
原工作台标签页
  ├─ 在内存生成 state、code_verifier 和 S256 code_challenge
  ├─ 打开 Microsoft 授权页
  └─ 等待同源 BroadcastChannel 消息（最多 10 分钟）
                 │
Microsoft 登录与授权
                 │
                 ▼
/callback?code=...&state=...
  └─ 校验回调参数后，发送给原工作台标签页
                 │
                 ▼
Public · SPA：浏览器直接请求 Microsoft token endpoint
Confidential · Web：Worker 单次转发 token 请求
                 │
                 ▼
Token 仅保留在当前页面内存
```

## 两种客户端模式

| 项目            | `Public · SPA`           | `Confidential · Web`        |
| --------------- | ------------------------ | --------------------------- |
| 对应 Azure 平台 | Single-page application  | Web                         |
| Client Secret   | 不需要，也不会发送       | 必填，仅随单次兑换请求发送  |
| Token 兑换位置  | 浏览器直接请求 Microsoft | Worker 无状态请求 Microsoft |
| 应用持久化      | 无                       | 无                          |
| 适合场景        | SPA / 原生公开客户端     | 服务端 Web 应用的授权调试   |

请勿为了“更安全”而把 SPA 注册成 Web 后在浏览器中填写 Secret。浏览器环境无法保护 Secret，应根据 Azure 的应用平台类型选择模式。

## 隐私与安全说明

### 项目不保存什么

本项目代码不会把授权码、Client Secret 或 Token 写入 KV、数据库、浏览器持久化存储或应用日志。`state`、PKCE verifier、Client Secret 和 Token 仅在一次流程所需的内存或请求中存在。

| 数据                          | 所在位置                            | 生命周期                         |
| ----------------------------- | ----------------------------------- | -------------------------------- |
| `state`、PKCE verifier、scope | 原工作台页面内存                    | 完成、超时、刷新或关闭页面后消失 |
| 授权码                        | 回调 URL 与 `BroadcastChannel` 消息 | 仅用于当前次兑换，不写入存储     |
| Public 模式 Token             | 原工作台页面内存                    | 刷新或关闭页面后消失             |
| Confidential 模式 Secret      | 原工作台页面内存与单次 Worker 请求  | 完成、超时、刷新或关闭页面后消失 |
| Confidential 模式 Token       | 单次 Worker 响应与原工作台页面内存  | 刷新或关闭页面后消失             |

### 仍需知悉的边界

- `/callback` 请求仍会经过 Cloudflare 和 Microsoft。应用不持久化，不代表云平台、浏览器扩展、企业网络或终端安全产品绝不会记录请求元数据。
- 该项目不能替代组织的隐私评估、日志保留策略、密钥管理或合规要求。公开部署前请审查 Cloudflare、Microsoft Entra ID 和自身网络环境的相关策略。
- 任何能读取当前浏览器页面、开发者工具或被注入的脚本，都可能读取内存中的 Token。仅在可信设备和可信站点上使用。
- `Confidential · Web` 模式会让 Client Secret 与授权码经过 Worker 的单次请求；如服务需要最小暴露面，优先使用 `Public · SPA`。

### 已实现的防护

- 使用 `crypto.getRandomValues` 生成 256 位 `state`，并校验回调 `state`。
- 使用 PKCE `S256`，Public 模式不含 Client Secret。
- Confidential 模式限制兑换请求使用当前源的 `/callback`，并校验 Client ID、verifier、scope 和输入长度。
- 回调响应设置 `Cache-Control: no-store`、`Pragma: no-cache`、`Referrer-Policy: no-referrer` 和 `X-Content-Type-Options: nosniff`。
- 回调错误信息作为 React 文本渲染，不作为 HTML 注入。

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

4. 从 Wrangler 输出获取 Worker 域名，并在 Azure 应用注册中登记：

    ```text
    https://<实际域名>/callback
    ```

当前 `wrangler.jsonc` 没有 KV、D1、R2 或 Secret 绑定。Client Secret 不应写入 Worker 配置、环境变量或仓库；仅由操作者在 Confidential 模式的页面中临时输入。

## 常用命令

```bash
pnpm test        # OAuth 参数与无状态边界测试
pnpm dev         # 本地开发服务器，默认 http://localhost:3000
pnpm build       # 生产构建与 TypeScript 检查
pnpm preview     # 预览构建产物
pnpm deploy      # 构建并部署到 Cloudflare Workers
pnpm cf-typegen  # 重新生成 Worker 环境类型
```

## 常见问题

### Azure 提示 redirect URI 不匹配

确认 Azure 平台类型、协议、域名、端口、路径和末尾斜杠均与工作台只读字段完全一致。`/callback` 后不要额外添加查询参数或片段。

### 页面一直等待回调

确认回调页与原工作台页面是同一源（协议、域名、端口都相同），并且浏览器支持 `BroadcastChannel`。授权必须在 10 分钟内完成。

### 弹窗没有打开

浏览器阻止了弹窗。允许当前站点打开弹窗后重试；工作台日志会显示可手动打开的授权 URL。

### 没有收到 refresh token

保留 `offline_access`，并确认对应应用注册和租户策略允许签发 refresh token。Token 签发由 Microsoft Entra ID 决定。

## 开发与验证

```bash
pnpm test
pnpm build
```

测试覆盖回调参数限制、Public/Confidential 兑换请求差异，以及 Confidential 模式的同源重定向校验。

## 目录说明

```text
src/lib/pkce.ts          PKCE 与 state 生成
src/lib/ms-oauth.ts      Microsoft 授权地址和 token 兑换
src/lib/oauth-types.ts   回调解析与 OAuth 数据类型
src/routes/index.tsx     工作台页面与浏览器端授权流程
src/routes/callback.tsx  回调页、消息转发与安全响应头
src/server/oauth.ts      Confidential 模式无状态兑换接口
wrangler.jsonc           Cloudflare Worker 配置（无存储绑定）
```
