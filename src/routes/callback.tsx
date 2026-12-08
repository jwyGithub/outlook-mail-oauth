import { createFileRoute } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';
import { useEffect, useMemo } from 'react';
import { storeCallbackResult } from '~/lib/callback-store';
import { parseOAuthCallback } from '~/lib/oauth-types';

type CallbackSearch = {
    code?: string;
    state?: string;
    error?: string;
    error_description?: string;
};

const noStore = createMiddleware().server(async ({ next }) => {
    const result = await next();
    result.response.headers.set('Cache-Control', 'no-store, max-age=0');
    result.response.headers.set('Pragma', 'no-cache');
    result.response.headers.set('Referrer-Policy', 'no-referrer');
    result.response.headers.set('X-Content-Type-Options', 'nosniff');
    return result;
});

function stringValue(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

export const Route = createFileRoute('/callback')({
    validateSearch: (search: Record<string, unknown>): CallbackSearch => ({
        code: stringValue(search.code),
        state: stringValue(search.state),
        error: stringValue(search.error),
        error_description: stringValue(search.error_description)
    }),
    server: { middleware: [noStore] },
    component: CallbackPage
});

function CallbackPage() {
    const search = Route.useSearch();
    const message = useMemo(() => parseOAuthCallback(search), [search.code, search.error, search.error_description, search.state]);

    useEffect(() => {
        if (!message) return;
        // 按 state 存入 code/error，供工作台轮询领取，然后自动关闭授权标签页
        storeCallbackResult(message.state, {
            code: message.code,
            error: message.error,
            errorDescription: message.errorDescription
        });
        const timer = window.setTimeout(() => window.close(), 300);
        return () => window.clearTimeout(timer);
    }, [message]);

    // 脚本流程：转发到 /get_callback 中继，供注册脚本按 state 领取。
    // 独立于工作台流程——工作台打开时两条通道都能收到，互不影响。
    useEffect(() => {
        if (!message) return;
        fetch('/get_callback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                state: message.state,
                code: message.code,
                error: message.error,
                error_description: message.errorDescription
            })
        }).catch(() => {});
    }, [message]);

    // 标题对齐 callback_server.py 的响应文案；失败时正文展示具体错误
    const failed = !message || Boolean(message.error);
    const detail = !message
        ? '缺少有效的 OAuth state，无法返回结果。'
        : message.errorDescription || message.error || '授权码已返回工作台。';

    return (
        <main className='callback-fallback'>
            <div>
                <h1>{failed ? '授权失败' : '授权成功，本页面可以关闭。'}</h1>
                <p>{detail}</p>
            </div>
        </main>
    );
}
