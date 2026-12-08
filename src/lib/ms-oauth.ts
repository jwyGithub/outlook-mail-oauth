import type { TokenResponse } from './oauth-types';

const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

type ExchangeCodeInput = {
    clientId: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    scopes: string[];
};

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
    return new URLSearchParams({
        client_id: p.clientId,
        code: p.code,
        redirect_uri: p.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: p.codeVerifier,
        scope: p.scopes.join(' ')
    });
}

function requiredString(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
        throw new Error(`${name} is invalid`);
    }
    return value.trim();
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
