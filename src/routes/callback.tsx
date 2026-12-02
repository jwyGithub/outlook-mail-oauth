import { createFileRoute } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';
import { useEffect, useMemo } from 'react';
import { OAUTH_CALLBACK_CHANNEL, parseOAuthCallback } from '~/lib/oauth-types';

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
        if (!message || typeof BroadcastChannel === 'undefined') return;
        const channel = new BroadcastChannel(OAUTH_CALLBACK_CHANNEL);
        channel.postMessage(message);
        const timer = window.setTimeout(() => {
            channel.close();
            window.close();
        }, 300);

        return () => {
            window.clearTimeout(timer);
            channel.close();
        };
    }, [message]);

    const failed = !message || Boolean(message.error);
    const detail = !message
        ? '缺少有效的 OAuth state，无法返回结果。'
        : message.errorDescription || message.error || '授权码已返回工作台。';

    return (
        <main className='callback-fallback'>
            <div>
                <h1>{failed ? '授权失败' : '授权完成'}</h1>
                <p>{detail}</p>
                <p>可关闭此标签页，结果会显示在原工作台页面。</p>
            </div>
        </main>
    );
}
