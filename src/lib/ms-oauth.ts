import type { TokenResponse } from './oauth-types';

const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

type ExchangeCodeInput = {
    clientId: string;
    clientMode: 'public' | 'confidential';
    clientSecret?: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    scopes: string[];
};

export type ConfidentialExchangeInput = Omit<ExchangeCodeInput, 'clientMode'> & { clientSecret: string };

export function buildAuthorizeUrl(p: {
    clientId: string;
    redirectUri: string;
    scopes: string[];
    state: string;
    codeChallenge: string;
}): string {
    const q = new URLSearchParams({
        client_id: p.clientId,
        response_type: 'code',
        redirect_uri: p.redirectUri,
        scope: p.scopes.join(' '),
        response_mode: 'query',
        prompt: 'select_account',
        code_challenge: p.codeChallenge,
        code_challenge_method: 'S256',
        state: p.state
    });
    return `${AUTH}?${q.toString()}`;
}

export function buildTokenRequestBody(p: ExchangeCodeInput): URLSearchParams {
    const body = new URLSearchParams({
        client_id: p.clientId,
        code: p.code,
        redirect_uri: p.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: p.codeVerifier,
        scope: p.scopes.join(' ')
    });
    // Web / confidential apps: Azure requires client_secret
    if (p.clientMode === 'confidential') {
        if (!p.clientSecret) throw new Error('clientSecret is required');
        body.set('client_secret', p.clientSecret);
    }
    return body;
}

function requiredString(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
        throw new Error(`${name} is invalid`);
    }
    return value.trim();
}

export function normalizeConfidentialExchangeInput(value: unknown, expectedOrigin: string): ConfidentialExchangeInput {
    if (!value || typeof value !== 'object') throw new Error('input is invalid');
    const input = value as Record<string, unknown>;
    const clientId = requiredString(input.clientId, 'clientId', 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
        throw new Error('clientId is invalid');
    }

    const redirectUri = requiredString(input.redirectUri, 'redirectUri', 2048);
    let redirect: URL;
    try {
        redirect = new URL(redirectUri);
    } catch {
        throw new Error('redirectUri is invalid');
    }
    if (redirect.origin !== expectedOrigin || redirect.pathname !== '/callback' || redirect.search || redirect.hash) {
        throw new Error('redirectUri must use the same origin and /callback path');
    }

    const codeVerifier = requiredString(input.codeVerifier, 'codeVerifier', 128);
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
        throw new Error('codeVerifier is invalid');
    }

    if (!Array.isArray(input.scopes)) throw new Error('scopes are invalid');
    const scopes = input.scopes.map(scope => requiredString(scope, 'scope', 256));
    if (!scopes.length || scopes.length > 20 || scopes.join(' ').length > 2048) {
        throw new Error('scopes are invalid');
    }

    return {
        clientId,
        clientSecret: requiredString(input.clientSecret, 'clientSecret', 4096),
        code: requiredString(input.code, 'code', 8192),
        redirectUri,
        codeVerifier,
        scopes
    };
}

export async function exchangeCode(p: ExchangeCodeInput): Promise<TokenResponse> {
    const body = buildTokenRequestBody(p);
    const res = await fetch(TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
    });
    return (await res.json()) as TokenResponse;
}
