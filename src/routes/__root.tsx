/// <reference types="vite/client" />
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router';
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools';
import * as React from 'react';
import { DefaultCatchBoundary } from '~/components/DefaultCatchBoundary';
import { NotFound } from '~/components/NotFound';
import workbenchCss from '~/styles/workbench.css?url';
import { seo } from '~/utils/seo';

export const Route = createRootRoute({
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
