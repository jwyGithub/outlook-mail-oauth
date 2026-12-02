import { createServerFn } from '@tanstack/react-start';
import { getRequest, setResponseHeader } from '@tanstack/react-start/server';
import { exchangeCode, normalizeConfidentialExchangeInput } from '~/lib/ms-oauth';
import type { TokenResponse } from '~/lib/oauth-types';

export const exchangeConfidentialCode = createServerFn({ method: 'POST' })
    .validator((data: unknown) => {
        const origin = new URL(getRequest().url).origin;
        return normalizeConfidentialExchangeInput(data, origin);
    })
    .handler(async ({ data }): Promise<TokenResponse> => {
        setResponseHeader('Cache-Control', 'no-store, max-age=0');
        setResponseHeader('Pragma', 'no-cache');
        setResponseHeader('Referrer-Policy', 'no-referrer');
        setResponseHeader('X-Content-Type-Options', 'nosniff');
        return exchangeCode({ ...data, clientMode: 'confidential' });
    });
