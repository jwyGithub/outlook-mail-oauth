/**
 * Microsoft Graph / OAuth token 端点封装（openapi，供其他服务调用）。
 * 全部面向个人 MSA（consumers 租户），与 get_token.py 的租户选择保持一致。
 *
 * 端点一览（均为 POST / JSON body）：
 * - /check_token     { access_token }
 * - /refresh_token   { refresh_token, client_id, scopes?, origin? }
 * - /get_mails       { access_token, top?, unread_only?, folder? }
 * - /get_mail_detail { access_token, message_id }
 * - /send_mail       { access_token, to, subject, body?, html?, cc?, bcc?, reply_to? }
 * - /mark_read       { access_token, message_id, is_read? }
 * - /delete_mail     { access_token, message_id }
 * - /refresh_batch   { items: [{ refresh_token, client_id, scopes?, origin? }], concurrency? }
 *
 * Microsoft 响应原样透传（含错误码），refresh_batch 除外（见下）。
 */

const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const GRAPH_ME = `${GRAPH_BASE}/me`;

const DEFAULT_SCOPES = [
    'offline_access',
    'https://graph.microsoft.com/User.Read',
    'https://graph.microsoft.com/Mail.ReadWrite'
];

function badRequest(message: string): Response {
    return new Response(JSON.stringify({ error: 'invalid_request', error_description: message }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
}

function bounded(value: unknown, maxLength: number): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLength) : undefined;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
    try {
        return (await request.json()) as Record<string, unknown>;
    } catch {
        return null;
    }
}

/**
 * SPA client-type 的 token 请求必须带 CORS Origin（AADSTS90023），
 * 且 Origin 必须匹配 Azure 注册的 redirect origin。
 * 优先级：请求头 Origin > body 显式 origin > 不带（由调用方保证）。
 */
function buildTokenHeaders(request: Request, bodyOrigin?: string): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    let origin: string | undefined;
    try {
        const reqOrigin = request.headers.get('Origin');
        if (reqOrigin && new URL(reqOrigin).origin === reqOrigin) origin = reqOrigin;
    } catch {
        // 非法 Origin 头，忽略
    }
    if (!origin && bodyOrigin) {
        try {
            if (new URL(bodyOrigin).origin === bodyOrigin) origin = bodyOrigin;
        } catch {
            // 非法 body origin，忽略
        }
    }
    if (origin) headers.Origin = origin;
    return headers;
}

/** 统一调 Graph/token 端点并把响应透传成 JSON Response（错误信息原样带回，便于排查） */
async function callUpstream(input: string, init: RequestInit): Promise<Response> {
    let status = 502;
    let body: unknown = { error: 'upstream_error', error_description: 'Microsoft endpoint did not respond.' };
    try {
        const res = await fetch(input, init);
        status = res.status;
        body = await res.json().catch(() => ({ raw: 'non-json response' }));
    } catch (e) {
        body = { error: 'network_error', error_description: e instanceof Error ? e.message : String(e) };
    }
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
}

function authHeaders(accessToken: string): Record<string, string> {
    return { Authorization: `Bearer ${accessToken}` };
}

/** 解析并校验 access_token；失败时返回 null（调用方转 badRequest） */
function requireAccessToken(data: Record<string, unknown>): string | null {
    return bounded(data.access_token, 8192) ?? null;
}

function requireMessageId(data: Record<string, unknown>): string | null {
    // Graph message id 是 URL-safe base64（含 - 和 _），可能很长
    const id = bounded(data.message_id, 256);
    return id && /^[A-Za-z0-9\-_.=+/:]+$/.test(id) ? id : null;
}

// POST /check_token  { access_token }
// 用 GET /v1.0/me 验证 access_token 是否有效；响应带 sub（账号唯一标识，改名不变）与 mail
export async function handleCheckToken(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');

    return callUpstream(GRAPH_ME, { headers: authHeaders(accessToken) });
}

// POST /refresh_token  { refresh_token, client_id, scopes?, origin? }
// 用 refresh_token 换新的 access_token（MSA 的 refresh token 无需 client_secret）
// client_id 必传：refresh 必须与原授权的 Azure 应用一致，服务端不代填
export async function handleRefreshToken(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    return refreshTokenCore(request, data);
}

/** refresh 核心逻辑，refresh_batch 复用 */
async function refreshTokenCore(request: Request, data: Record<string, unknown>): Promise<Response> {
    const refreshToken = bounded(data.refresh_token, 8192);
    if (!refreshToken) return badRequest('refresh_token is required');

    const clientId = bounded(data.client_id, 64);
    if (!clientId) return badRequest('client_id is required');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
        return badRequest('client_id is invalid');
    }

    const scopesInput = Array.isArray(data.scopes)
        ? data.scopes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
    const scopes = scopesInput.length ? scopesInput.slice(0, 20) : DEFAULT_SCOPES;

    const body = new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: scopes.join(' ')
    });

    return callUpstream(TOKEN_URL, {
        method: 'POST',
        headers: buildTokenHeaders(request, bounded(data.origin, 2048)),
        body
    });
}

// POST /get_mails  { access_token, top?, unread_only?, folder? }
// 获取邮件列表；unread_only=true 时只返回未读（$filter=isRead eq false）
// folder 可选 inbox/junkemail/sentitems/drafts/deleteditems/archive，默认 inbox
const FOLDERS = new Set(['inbox', 'junkemail', 'sentitems', 'drafts', 'deleteditems', 'archive']);

export async function handleGetMails(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');

    const topRaw = Number(data.top);
    const top = Number.isFinite(topRaw) ? Math.min(Math.max(Math.floor(topRaw), 1), 50) : 25;

    const folder = (bounded(data.folder, 32)?.toLowerCase() ?? 'inbox');
    if (!FOLDERS.has(folder)) return badRequest(`folder must be one of: ${[...FOLDERS].join(', ')}`);

    const q = new URLSearchParams({
        $top: String(top),
        $orderby: 'receivedDateTime desc',
        $select: 'id,subject,from,receivedDateTime,bodyPreview,isRead'
    });
    if (data.unread_only === true) q.set('$filter', 'isRead eq false');

    return callUpstream(`${GRAPH_BASE}/me/mailFolders/${folder}/messages?${q.toString()}`, {
        headers: authHeaders(accessToken)
    });
}

// POST /get_mail_detail  { access_token, message_id, include_body? }
// 按 id 取单封邮件完整内容；include_body=false 时只取元数据（默认取全文含 html body）
export async function handleGetMailDetail(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');
    const messageId = requireMessageId(data);
    if (!messageId) return badRequest('message_id is invalid');

    const select =
        data.include_body === false
            ? 'id,subject,from,toRecipients,receivedDateTime,isRead,hasAttachments,importance'
            : 'id,subject,from,toRecipients,receivedDateTime,isRead,hasAttachments,body,importance';
    const q = new URLSearchParams({ $select: select });

    return callUpstream(`${GRAPH_BASE}/me/messages/${encodeURIComponent(messageId)}?${q.toString()}`, {
        headers: authHeaders(accessToken)
    });
}

// POST /send_mail  { access_token, to, subject, body?, html?, cc?, bcc?, reply_to? }
// 需要 Azure 应用有 Mail.Send 权限（当前 SPA 授权未含此 scope 时 Microsoft 会回 403）
export async function handleSendMail(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');

    const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const parseRecipients = (v: unknown, field: string): string[] | null => {
        const list = Array.isArray(v) ? v : v == null ? [] : [v];
        const out: string[] = [];
        for (const item of list) {
            const addr = bounded(item, 256);
            if (!addr || !EMAIL.test(addr)) return null;
            out.push(addr);
        }
        if (field === 'to' && !out.length) return null;
        return out.slice(0, 50);
    };

    const to = parseRecipients(data.to, 'to');
    if (!to) return badRequest('to is required and must contain valid email addresses');
    const cc = parseRecipients(data.cc, 'cc');
    const bcc = parseRecipients(data.bcc, 'bcc');
    const replyTo = parseRecipients(data.reply_to, 'reply_to');
    if (!cc || !bcc || !replyTo) return badRequest('cc/bcc/reply_to must be valid email addresses');

    const subject = bounded(data.subject, 256);
    if (!subject) return badRequest('subject is required');

    const html = data.html === true;
    const content = bounded(data.body, 1024 * 1024);
    if (!content) return badRequest('body is required');

    const message: Record<string, unknown> = {
        subject,
        body: { contentType: html ? 'HTML' : 'Text', content },
        toRecipients: to.map(a => ({ emailAddress: { address: a } }))
    };
    if (cc?.length) message.ccRecipients = cc.map(a => ({ emailAddress: { address: a } }));
    if (bcc?.length) message.bccRecipients = bcc.map(a => ({ emailAddress: { address: a } }));
    if (replyTo?.length) message.replyTo = replyTo.map(a => ({ emailAddress: { address: a } }));

    return callUpstream(`${GRAPH_BASE}/me/sendMail`, {
        method: 'POST',
        headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, saveToSentItems: true })
    });
}

// POST /mark_read  { access_token, message_id, is_read? }
// 标记已读/未读，默认 is_read=true
export async function handleMarkRead(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');
    const messageId = requireMessageId(data);
    if (!messageId) return badRequest('message_id is invalid');

    const isRead = data.is_read !== false;

    return callUpstream(`${GRAPH_BASE}/me/messages/${encodeURIComponent(messageId)}`, {
        method: 'PATCH',
        headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ isRead })
    });
}

// POST /delete_mail  { access_token, message_id }
// 删除邮件（移入 Deleted Items；要永久删除调用方拿 id 再调 deleteMail 换 permanent 即可，此处保持简单）
export async function handleDeleteMail(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    const accessToken = requireAccessToken(data);
    if (!accessToken) return badRequest('access_token is required');
    const messageId = requireMessageId(data);
    if (!messageId) return badRequest('message_id is invalid');

    return callUpstream(`${GRAPH_BASE}/me/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
        headers: authHeaders(accessToken)
    });
}

// POST /refresh_batch  { items: [{ refresh_token, client_id, scopes?, origin? }], concurrency? }
// 批量刷新；每项独立成败，响应不透传 Microsoft 原始结构而是汇总：
// { results: [{ index, ok, expires_in?, access_token?, refresh_token?, scope?, error?, error_description? }] }
// invalid_grant 即死号，直接从错误码筛出
const MAX_BATCH = 50;

export async function handleRefreshBatch(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (!data) return badRequest('request body must be JSON');
    if (!Array.isArray(data.items) || !data.items.length) return badRequest('items is required');
    if (data.items.length > MAX_BATCH) return badRequest(`items is limited to ${MAX_BATCH}`);

    const concRaw = Number(data.concurrency);
    const concurrency = Number.isFinite(concRaw) ? Math.min(Math.max(Math.floor(concRaw), 1), 10) : 5;

    const items = data.items.slice(0, MAX_BATCH) as Record<string, unknown>[];

    async function refreshOne(index: number, item: Record<string, unknown>) {
        // batch 内复用 refreshTokenCore：把外层请求的 Origin 作为兜底传下去
        const res = await refreshTokenCore(request, item);
        const body = (await res.json()) as Record<string, unknown>;
        if (res.status >= 200 && res.status < 300 && body.access_token) {
            return {
                index,
                ok: true,
                access_token: body.access_token,
                ...(body.refresh_token ? { refresh_token: body.refresh_token } : {}),
                ...(body.expires_in != null ? { expires_in: body.expires_in } : {}),
                ...(typeof body.scope === 'string' ? { scope: body.scope } : {})
            };
        }
        return {
            index,
            ok: false,
            error: typeof body.error === 'string' ? body.error : 'unknown_error',
            error_description:
                typeof body.error_description === 'string' ? body.error_description : undefined
        };
    }

    // 简单并发池：分片并发执行
    const results: Awaited<ReturnType<typeof refreshOne>>[] = new Array(items.length);
    let cursor = 0;
    async function worker() {
        while (cursor < items.length) {
            const idx = cursor++;
            const item = items[idx];
            results[idx] =
                item && typeof item === 'object'
                    ? await refreshOne(idx, item)
                    : { index: idx, ok: false, error: 'invalid_request', error_description: 'item must be an object' };
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));

    return new Response(JSON.stringify({ results }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
}
