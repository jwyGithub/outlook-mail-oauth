/// <reference types="vite/client" />
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools';
import * as React from 'react';
import { DefaultCatchBoundary } from '~/components/DefaultCatchBoundary';
import { NotFound } from '~/components/NotFound';
import {
    handleCheckToken,
    handleDeleteMail,
    handleGetMailDetail,
    handleGetMails,
    handleMarkRead,
    handleRefreshBatch,
    handleRefreshToken,
    handleSendMail
} from '~/server/graph';
import workbenchCss from '~/styles/workbench.css?url';
import { seo } from '~/utils/seo';

// API 端点：当前版本的 tanstack-start 没有 API file route，
// 用 root middleware 短路 /check_token /refresh_token /get_mails，直接返回 Graph 结果
const apiMiddleware = createMiddleware().server(async ({ request, next }) => {
    const url = new URL(request.url);
    if (request.method !== 'POST') return next();
    switch (url.pathname) {
        case '/check_token':
            return handleCheckToken(request);
        case '/refresh_token':
            return handleRefreshToken(request);
        case '/refresh_batch':
            return handleRefreshBatch(request);
        case '/get_mails':
            return handleGetMails(request);
        case '/get_mail_detail':
            return handleGetMailDetail(request);
        case '/send_mail':
            return handleSendMail(request);
        case '/mark_read':
            return handleMarkRead(request);
        case '/delete_mail':
            return handleDeleteMail(request);
        default:
            return next();
    }
});

export const Route = createRootRoute({
    server: { middleware: [apiMiddleware] },
    head: () => ({
        meta: [
            { charSet: 'utf-8' },
            {
                name: 'viewport',
                content: 'width=device-width, initial-scale=1'
            },
            ...seo({
                title: 'Relay · OAuth Redirect Workbench',
                description: 'Microsoft OAuth 2.0 redirect relay on Cloudflare Workers with PKCE.'
            })
        ],
        links: [
            { rel: 'stylesheet', href: workbenchCss },
            {
                rel: 'stylesheet',
                href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Outfit:wght@400;500;600;700&display=swap'
            },
            { rel: 'icon', href: '/favicon.ico' }
        ]
    }),
    errorComponent: DefaultCatchBoundary,
    notFoundComponent: () => <NotFound />,
    shellComponent: RootDocument
});

function RootDocument({ children }: { children: React.ReactNode }) {
    return (
        <html lang='zh-CN'>
            <head>
                <HeadContent />
            </head>
            <body>
                {children}
                <TanStackRouterDevtools position='bottom-right' />
                <Scripts />
            </body>
        </html>
    );
}
