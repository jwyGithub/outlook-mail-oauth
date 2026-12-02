/** public = SPA / no secret · confidential = Web app + client_secret */
export type ClientMode = 'public' | 'confidential';

export const OAUTH_CALLBACK_CHANNEL = 'relay:oauth-callback:v1';

export type OAuthCallbackMessage = {
    type: 'oauth-callback';
    state: string;
    code?: string;
    error?: string;
    errorDescription?: string;
};

function boundedString(value: unknown, maxLength: number): string | undefined {
    return typeof value === 'string' && value.length <= maxLength ? value : undefined;
}

export function parseOAuthCallback(search: Record<string, unknown>): OAuthCallbackMessage | null {
    const state = boundedString(search.state, 64);
    if (!state || !/^[a-f0-9]{64}$/i.test(state)) return null;

    const code = boundedString(search.code, 8192);
    const error = boundedString(search.error, 256);
    const errorDescription = boundedString(search.error_description, 2048);

    if (error) {
        return {
            type: 'oauth-callback',
            state,
            error,
            ...(errorDescription ? { errorDescription } : {})
        };
    }
    if (code) return { type: 'oauth-callback', state, code };
    return {
        type: 'oauth-callback',
        state,
        error: 'missing_code',
        errorDescription: 'Authorization code was not returned.'
    };
}

export type PendingOAuth = {
    state: string;
    clientId: string;
    clientMode: ClientMode;
    clientSecret?: string;
    codeVerifier: string;
    scopes: string[];
    redirectUri: string;
};

export type TokenResponse = {
    token_type?: string;
    scope?: string;
    expires_in?: number;
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
};

export type OAuthResult =
    | {
          status: 'complete';
          tokens: TokenResponse;
          completedAt: number;
      }
    | {
          status: 'error';
          error: string;
          errorDescription?: string;
          completedAt: number;
      };
