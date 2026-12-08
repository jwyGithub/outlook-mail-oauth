# Relay OAuth Mail API

基于 Microsoft Graph / OAuth2 的邮箱服务代理接口，面向个人 MSA（consumers 租户）。

- 除 `/callback` 外，所有接口均为 **POST + JSON body**，作为 openapi 供其他服务调用。
- Microsoft 响应原样透传（含错误码与错误结构），便于按 Graph 官方文档排查。
- 本服务不存储任何凭证；`client_id` 由调用方显式传入，服务端不代填。
- 配套的机器可读规范：[openapi.yaml](./openapi.yaml)。

## 通用约定

### 请求地址

| 环境 | Base URL |
|---|---|
| 本地开发 | `http://localhost:5000` |

完整请求地址 = Base URL + 接口路径，如 `http://localhost:5000/refresh_token`。

### 请求头

所有接口统一：

```
Content-Type: application/json
```

可选（推荐，SPA 类型应用刷新 token 时必需）：

```
Origin: <你在 Azure 注册的 redirect origin>
```

`Origin` 说明：Azure SPA 类型的应用兑换/刷新 token 时，Microsoft 强制要求请求携带 CORS Origin
且必须与 Azure 注册的 redirect URI 域名一致（错误码 `AADSTS90023`）。
若不便设置请求头，可在 body 里传 `origin` 字段，优先级：**请求头 Origin > body.origin > 不带**。

### 响应格式

- 统一 `application/json`，响应头含 `Cache-Control: no-store`。
- 除 `/refresh_batch` 外，Microsoft 响应**原样透传**（成功与错误结构一致）。
- `502` 表示 Microsoft 端点不可达（本机网络抖动），**可重试**。

### 错误类型速查

| 错误 | 含义 | 处理 |
|---|---|---|
| `invalid_request`（400） | 服务端参数校验失败 | 按 `error_description` 修正参数 |
| `invalid_grant`（400） | refresh_token 已失效 | 死号，无法恢复，清理出池 |
| `unauthorized_client` / AADSTS700016 | client_id 与原授权应用不一致 | 换正确的 client_id |
| `invalid_request` / AADSTS90023 | 缺 Origin | 补 Origin 头或 body.origin |
| `InvalidAuthenticationToken`（401） | access_token 无效/过期 | 走 `/refresh_token` |
| `ErrorItemNotFound`（404） | 邮件不存在 | 忽略或换 id |
| `network_error`（502） | Microsoft 不可达 | 重试 |

---

## 1. 校验 access_token — `POST /check_token`

调用 Graph `GET /v1.0/me` 验证 access_token 有效性。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/check_token` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | 待校验的 access_token，≤8192 字符 |

**请求示例**

```bash
curl -X POST http://localhost:5000/check_token \
  -H "Content-Type: application/json" \
  -d '{"access_token":"M.C557_xxxxxxxx.xxxxx..."}'
```

**响应（200，token 有效）** — Graph 账号档案（节选）

| 字段 | 类型 | 说明 |
|---|---|---|
| sub | string | 账号唯一标识，邮箱改名后不变，可作账号主键 |
| mail | string | 主 SMTP 地址 |
| userPrincipalName | string | UPN |
| displayName | string | 显示名 |
| givenName / surname | string | 名 / 姓 |
| id | string | 对象 id |

```json
{
  "sub": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACKE",
  "mail": "user123@outlook.com",
  "userPrincipalName": "user123@outlook.com",
  "displayName": "User",
  "givenName": "User",
  "surname": "123",
  "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
}
```

**响应（401，token 无效/过期）**

```json
{
  "error": {
    "code": "InvalidAuthenticationToken",
    "message": "Protocol 'Bearer' failed to validate because The token could not be read.",
    "innerError": {
      "date": "2026-12-08T10:06:51",
      "request-id": "1858b2ba-ac8b-4b6f-bb4b-6ff6d1c58a48",
      "client-request-id": "1858b2ba-ac8b-4b6f-bb4b-6ff6d1c58a48"
    }
  }
}
```

---

## 2. 刷新 access_token — `POST /refresh_token`

用 refresh_token 换新的 access_token（grant_type=refresh_token）。MSA 的 refresh_token 无需 client_secret。

> ⚠️ **Microsoft 会轮换 refresh_token**：响应里的 `refresh_token` 是最新值，必须持久化覆盖旧值，旧值随即失效。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/refresh_token` |
| 方法 | POST |
| Content-Type | `application/json` |
| Origin 头 | 推荐（SPA 应用必需，见通用约定） |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| refresh_token | string | ✅ | 原授权获得的 refresh_token，≤8192 字符 |
| client_id | string (uuid) | ✅ | 原授权的 Azure 应用 ID；refresh 必须与原授权应用一致 |
| scopes | string[] | ❌ | 请求的 scope 列表，≤20 项；缺省 `offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadWrite` |
| origin | string (uri) | ❌ | 不便设 Origin 头时从 body 传入，须匹配 Azure 注册的 redirect origin |

**请求示例**

```bash
curl -X POST http://localhost:5000/refresh_token \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:5000" \
  -d '{
    "refresh_token": "M.C552_xxxxxxxx.xxxxx...",
    "client_id": "00000000-0000-0000-0000-000000000000",
    "scopes": ["offline_access", "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.ReadWrite"]
  }'
```

**响应（200）**

| 字段 | 类型 | 说明 |
|---|---|---|
| token_type | string | 一般为 `Bearer` |
| scope | string | 实际授予的 scope，空格分隔 |
| expires_in | integer | access_token 有效期（秒），MSA 一般 3599（约 1 小时） |
| access_token | string | 新的 access_token |
| refresh_token | string | **轮换后的新 refresh_token，必须持久化** |
| id_token | string | OIDC id token（可能缺失） |

```json
{
  "token_type": "Bearer",
  "scope": "https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadWrite",
  "expires_in": 3599,
  "access_token": "M.C557_xxxxxxxx.xxxxx...",
  "refresh_token": "M.C552_xxxxxxxx.xxxxx..."
}
```

**响应（400，Microsoft 拒绝）**

```json
{
  "error": "invalid_grant",
  "error_description": "AADSTS70000: The provided value for the input parameter 'refresh_token' is not valid.",
  "error_codes": [70000],
  "timestamp": "2026-12-08 10:07:30Z",
  "trace_id": "7b2e139a-0fb7-4874-b4af-c3cf6ff85100",
  "correlation_id": "3d42b82b-7a0c-4793-947d-8900a4dff7d3"
}
```

常见 400 错误：`invalid_grant`（死号）· `AADSTS90023`（缺 Origin）· `AADSTS700016`（client_id 不一致）。

---

## 3. 批量刷新 — `POST /refresh_batch`

并发刷新一批账号（并发池 1-10，默认 5），每项独立成败互不影响。
**响应是服务端汇总结构，不是 Microsoft 原始透传。** `ok=false` 且 `error=invalid_grant` 即死号，直接筛出。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/refresh_batch` |
| 方法 | POST |
| Content-Type | `application/json` |
| Origin 头 | 推荐（会被透传给每项的 token 兑换） |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| items | object[] | ✅ | 刷新项列表，≤50 条；每项结构同 [`/refresh_token`](#2-刷新-access_token--post-refresh_token) 的 body |
| concurrency | integer | ❌ | 并发数，1-10，默认 5 |

**请求示例**

```bash
curl -X POST http://localhost:5000/refresh_batch \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:5000" \
  -d '{
    "concurrency": 3,
    "items": [
      { "refresh_token": "M.C552_xxx...", "client_id": "00000000-0000-0000-0000-000000000000" },
      { "refresh_token": "M.C552_yyy...", "client_id": "00000000-0000-0000-0000-000000000000" }
    ]
  }'
```

**响应（200）**

| 字段 | 类型 | 说明 |
|---|---|---|
| results | object[] | 汇总结果，顺序与 items 一致 |
| results[].index | integer | 对应 items 下标 |
| results[].ok | boolean | 该项是否成功 |
| results[].access_token | string | ok=true 时存在 |
| results[].refresh_token | string | ok=true 时存在（**新值，需持久化**） |
| results[].expires_in | integer | ok=true 时存在 |
| results[].scope | string | ok=true 时存在 |
| results[].error | string | ok=false 时存在；`invalid_grant` 即死号 |
| results[].error_description | string | ok=false 时存在 |

```json
{
  "results": [
    {
      "index": 0,
      "ok": true,
      "access_token": "M.C557_xxxxxxxx.xxxxx...",
      "refresh_token": "M.C552_xxxxxxxx.xxxxx...",
      "expires_in": 3599,
      "scope": "https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadWrite"
    },
    {
      "index": 1,
      "ok": false,
      "error": "invalid_grant",
      "error_description": "AADSTS70000: The provided value for the input parameter 'refresh_token' is not valid."
    }
  ]
}
```

---

## 4. 获取邮件列表 — `POST /get_mails`

读取指定文件夹最新邮件，按 `receivedDateTime` 倒序。默认收件箱前 25 封。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/get_mails` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | ≤8192 字符 |
| top | integer | ❌ | 返回条数 1-50，默认 25 |
| unread_only | boolean | ❌ | true 时只返回未读（`$filter=isRead eq false`），默认 false |
| folder | string | ❌ | `inbox`（默认）/ `junkemail` / `sentitems` / `drafts` / `deleteditems` / `archive` |

**请求示例**

```bash
curl -X POST http://localhost:5000/get_mails \
  -H "Content-Type: application/json" \
  -d '{"access_token":"M.C557_xxxxxxxx.xxxxx...", "top": 10, "unread_only": true}'
```

**响应（200）** — Graph messages 集合（节选）

| 字段 | 类型 | 说明 |
|---|---|---|
| value[].id | string | Graph message id，供 detail/mark_read/delete 使用 |
| value[].subject | string\|null | 主题 |
| value[].from.emailAddress | object | `{name, address}` 发件人 |
| value[].receivedDateTime | string (date-time) | 收到时间，UTC |
| value[].bodyPreview | string | 正文预览（前 255 字符左右） |
| value[].isRead | boolean | 是否已读 |

```json
{
  "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users('user123%40outlook.com')/mailFolders('inbox')/messages(id,subject,from,receivedDateTime,bodyPreview,isRead)",
  "value": [
    {
      "id": "AQMkADAwATM3ZmYBLWMwMABjLWM5YzYtMDACLTAwCgBGAAAD...",
      "subject": "你的验证码",
      "from": { "emailAddress": { "name": "Service", "address": "noreply@example.com" } },
      "receivedDateTime": "2026-12-08T09:39:23Z",
      "bodyPreview": "您的验证码是 123456，10 分钟内有效。",
      "isRead": false
    }
  ]
}
```

---

## 5. 获取单封邮件详情 — `POST /get_mail_detail`

按 message_id 取单封邮件，默认含 HTML 全文。message_id 来自 `/get_mails` 的 `id`。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/get_mail_detail` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | ≤8192 字符 |
| message_id | string | ✅ | Graph message id（URL-safe base64），≤256 字符 |
| include_body | boolean | ❌ | false 时只取元数据不取 body，默认 true |

**请求示例**

```bash
curl -X POST http://localhost:5000/get_mail_detail \
  -H "Content-Type: application/json" \
  -d '{"access_token":"M.C557_xxxxxxxx.xxxxx...", "message_id":"AQMkADAwATM3ZmYBLWMwMABjLWM5YzYtMDACLTAwCgBGAAAD..."}'
```

**响应（200）** — 在列表字段基础上增加：

| 字段 | 类型 | 说明 |
|---|---|---|
| toRecipients | object[] | 收件人列表 |
| hasAttachments | boolean | 是否有附件 |
| importance | string | `low` / `normal` / `high` |
| body.contentType | string | `html` / `text` |
| body.content | string | 正文全文（HTML 或纯文本）；`include_body=false` 时缺失 |

```json
{
  "id": "AQMkADAwATM3ZmYBLWMwMABjLWM5YzYtMDACLTAwCgBGAAAD...",
  "subject": "你的验证码",
  "from": { "emailAddress": { "name": "Service", "address": "noreply@example.com" } },
  "toRecipients": [{ "emailAddress": { "name": null, "address": "user123@outlook.com" } }],
  "receivedDateTime": "2026-12-08T09:39:23Z",
  "isRead": false,
  "hasAttachments": false,
  "importance": "normal",
  "body": {
    "contentType": "html",
    "content": "<html><body style=\"...\">您的验证码是 <b>123456</b>...</body></html>"
  }
}
```

**响应（404）**

```json
{ "error": { "code": "ErrorItemNotFound", "message": "The specified object was not found in the store." } }
```

---

## 6. 发送邮件 — `POST /send_mail`

调用 Graph `POST /v1.0/me/sendMail`。要求 Azure 应用有 **Mail.Send** 权限且授权 scope 含
`https://graph.microsoft.com/Mail.Send`，否则返回 403。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/send_mail` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | ≤8192 字符 |
| to | string[] | ✅ | 收件人邮箱列表，1-50 个，格式校验 |
| subject | string | ✅ | 主题，≤256 字符 |
| body | string | ✅ | 正文，≤1MB |
| html | boolean | ❌ | true 按 HTML 发送，默认 false（纯文本） |
| cc | string[] | ❌ | 抄送，≤50 个 |
| bcc | string[] | ❌ | 密送，≤50 个 |
| reply_to | string[] | ❌ | 回复地址，≤50 个 |

**请求示例**

```bash
curl -X POST http://localhost:5000/send_mail \
  -H "Content-Type: application/json" \
  -d '{
    "access_token": "M.C557_xxxxxxxx.xxxxx...",
    "to": ["target@example.com"],
    "subject": "验证码转发",
    "body": "<p>你的验证码是 <b>123456</b></p>",
    "html": true
  }'
```

**响应（202，发送成功）**

Graph `sendMail` 返回 `202 Accepted`（空 body），本服务透传为 202 + `{}`。

**响应（403，无权限）**

```json
{ "error": { "code": "ErrorAccessDenied", "message": "Access is denied. Check credentials and try again." } }
```

---

## 7. 标记已读/未读 — `POST /mark_read`

PATCH `/v1.0/me/messages/{id}`，默认标记为已读。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/mark_read` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | ≤8192 字符 |
| message_id | string | ✅ | Graph message id |
| is_read | boolean | ❌ | true=已读（默认），false=未读 |

**请求示例**

```bash
curl -X POST http://localhost:5000/mark_read \
  -H "Content-Type: application/json" \
  -d '{"access_token":"M.C557_xxxxxxxx.xxxxx...", "message_id":"AQMkADAw..."}'
```

**响应（200）** — 返回更新后的邮件元数据：

```json
{
  "id": "AQMkADAwATM3ZmYBLWMwMABjLWM5YzYtMDACLTAwCgBGAAAD...",
  "subject": "你的验证码",
  "isRead": true,
  "receivedDateTime": "2026-12-08T09:39:23Z"
}
```

---

## 8. 删除邮件 — `POST /delete_mail`

DELETE `/v1.0/me/messages/{id}`，邮件移入 Deleted Items（软删除）。已删除的邮件再删返回 404。

**请求**

| 项 | 值 |
|---|---|
| 地址 | `http://localhost:5000/delete_mail` |
| 方法 | POST |
| Content-Type | `application/json` |

**请求参数（body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| access_token | string | ✅ | ≤8192 字符 |
| message_id | string | ✅ | Graph message id |

**请求示例**

```bash
curl -X POST http://localhost:5000/delete_mail \
  -H "Content-Type: application/json" \
  -d '{"access_token":"M.C557_xxxxxxxx.xxxxx...", "message_id":"AQMkADAw..."}'
```

**响应（200，删除成功）**

Graph 返回 `204 No Content`，本服务透传为 200 + 空 JSON：`{}`。

**响应（404）**

```json
{ "error": { "code": "ErrorItemNotFound", "message": "The specified object was not found in the store." } }
```

---

## 典型调用流程

收验证码的完整闭环：

```
1. POST /refresh_token   → 用 refresh_token 换新 access_token（保存返回的新 refresh_token！）
2. POST /get_mails       → unread_only=true 拉未读列表
3. POST /get_mail_detail → 按 id 取全文，从 body 里提取验证码
4. POST /mark_read       → 标记已读，防止重复处理
5. POST /delete_mail     → （可选）清理痕迹
```

批量存活的池子维护：

```
1. POST /refresh_batch   → 一次最多 50 条，concurrency=5
2. results 里 ok=true    → 持久化返回的新 refresh_token
3. results 里 error=invalid_grant → 死号，清出池子
4. 超过 50 条分批调用
```

## 部署说明

- 部署到 Cloudflare Workers 后，把 Base URL 换成 Worker 域名即可，接口路径不变。
- 本机开发时到 `graph.microsoft.com` 的连接偶发重置（502 network_error），重试即可；线上无此问题。
