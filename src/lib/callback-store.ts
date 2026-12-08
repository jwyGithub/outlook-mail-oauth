/**
 * 对齐 callback_server.py 的 code 分发语义：
 * - callback 页把 code/error 按 state 写入（对应 _codes/_errors 字典）
 * - 工作台按 state 轮询领取（对应 wait_for_code 的 poll_interval=0.2 + pop）
 * - 同一 state 只能领取一次，互不串号
 *
 * 用 localStorage 实现，跨标签页共享（callback 在另一个 tab 打开）。
 */

const KEY_PREFIX = 'oauth_callback:';

function keyFor(state: string): string {
    return KEY_PREFIX + state;
}

/** callback 页调用：按 state 存入 code 或 error（幂等，先到先得） */
export function storeCallbackResult(state: string, payload: { code?: string; error?: string; errorDescription?: string }): void {
    try {
        const key = keyFor(state);
        if (localStorage.getItem(key) != null) return; // 已领取过/已写入，不覆盖
        localStorage.setItem(
            key,
            JSON.stringify({
                code: payload.code ?? null,
                error: payload.error ?? null,
                errorDescription: payload.errorDescription ?? null,
                storedAt: Date.now()
            })
        );
    } catch {
        // localStorage 不可用时静默失败，callback 页仍会展示结果
    }
}

type StoredPayload = { code: string | null; error: string | null; errorDescription: string | null; storedAt: number };

/** 工作台调用：按 state 轮询领取，取到即删除（对应 _codes.pop(state)） */
export function takeCallbackResult(state: string): { code?: string; error?: string; errorDescription?: string } | null {
    try {
        const key = keyFor(state);
        const raw = localStorage.getItem(key);
        if (raw == null) return null;
        localStorage.removeItem(key);
        const data = JSON.parse(raw) as StoredPayload;
        if (data.code) return { code: data.code };
        if (data.error) return { error: data.error, errorDescription: data.errorDescription ?? undefined };
        return null;
    } catch {
        return null;
    }
}

/** 清理过期条目（超过 30 分钟的残留），防止 localStorage 堆积 */
export function pruneCallbackResults(maxAgeMs = 30 * 60 * 1000): void {
    try {
        const now = Date.now();
        const dead: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith(KEY_PREFIX)) continue;
            try {
                const raw = localStorage.getItem(key);
                if (!raw) continue;
                const data = JSON.parse(raw) as StoredPayload;
                if (now - data.storedAt > maxAgeMs) dead.push(key);
            } catch {
                dead.push(key);
            }
        }
        for (const key of dead) localStorage.removeItem(key);
    } catch {
        // ignore
    }
}
