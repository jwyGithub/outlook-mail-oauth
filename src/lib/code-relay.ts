/**
 * /get_callback 中继的共享存储（GET/POST 路由 handler 与 Worker 入口共用）。
 *
 * POST  { state, code?, error?, error_description? } —— callback 页转发回调结果（60s TTL）
 * GET   ?state=xxx —— 注册脚本轮询领取，领取即删除（一次性）
 *
 * Worker 全局 Map 在同一隔离环境内可用，TTL 短 + 单次领取，不做持久化。
 */

const TTL_MS = 60_000;
const MAX_ENTRIES = 256;

type Entry = {
    code?: string;
    error?: string;
    errorDescription?: string;
    expiresAt: number;
};

// @ts-ignore: Worker 全局，跨请求存活于同一隔离环境
const store: Map<string, Entry> = (globalThis as any).__oauthCodeStore ?? new Map();
(globalThis as any).__oauthCodeStore = store;

function sweep() {
    const now = Date.now();
    for (const [k, v] of store) if (v.expiresAt < now) store.delete(k);
    while (store.size > MAX_ENTRIES) {
        const first = store.keys().next().value;
        if (first === undefined) break;
        store.delete(first);
    }
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, max-age=0'
        }
    });
}

/** 处理 /get_callback 的 GET（领取）与 POST（暂存）请求。 */
export async function handleCodeRelay(request: Request): Promise<Response> {
    sweep();
    const url = new URL(request.url);

    if (request.method === 'GET') {
        const state = url.searchParams.get('state') ?? '';
        if (!/^[a-f0-9]{16,64}$/i.test(state)) {
            return json({ error: 'invalid_state' }, 400);
        }
        const entry = store.get(state);
        if (!entry) {
            return json({ pending: true });
        }
        store.delete(state); // 一次性领取
        return json({
            pending: false,
            code: entry.code,
            error: entry.error,
            error_description: entry.errorDescription
        });
    }

    if (request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
            body = await request.json();
        } catch {
            return json({ error: 'invalid_body' }, 400);
        }

        const state = typeof body.state === 'string' ? body.state : '';
        if (!/^[a-f0-9]{16,64}$/i.test(state)) {
            return json({ error: 'invalid_state' }, 400);
        }

        const entry: Entry = { expiresAt: Date.now() + TTL_MS };
        if (typeof body.code === 'string') entry.code = body.code.slice(0, 8192);
        if (typeof body.error === 'string') entry.error = body.error.slice(0, 256);
        if (typeof body.error_description === 'string') {
            entry.errorDescription = body.error_description.slice(0, 2048);
        }

        if (!entry.code && !entry.error) {
            return json({ error: 'missing_code_or_error' }, 400);
        }

        store.set(state, entry);
        return json({ ok: true });
    }

    return json({ error: 'method_not_allowed' }, 405);
}
