import assert from 'node:assert/strict';
import test from 'node:test';

const oauthTypes = await import('./oauth-types.ts');
const microsoft = await import('./ms-oauth.ts');

const state = 'a'.repeat(64);
const verifier = 'v'.repeat(64);

test('parses a bounded OAuth callback as data', () => {
    assert.equal(typeof oauthTypes.parseOAuthCallback, 'function');

    const message = oauthTypes.parseOAuthCallback({
        state,
        error: 'access_denied',
        error_description: '<script>document.title="xss"</script>'
    });

    assert.deepEqual(message, {
        type: 'oauth-callback',
        state,
        error: 'access_denied',
        errorDescription: '<script>document.title="xss"</script>'
    });
    assert.equal(oauthTypes.parseOAuthCallback({ state: 'invalid', code: 'x' }), null);
});

test('builds token bodies without persisting credentials', () => {
    assert.equal(typeof microsoft.buildTokenRequestBody, 'function');

    const base = {
        clientId: '11112222-bbbb-3333-cccc-4444dddd5555',
        code: 'authorization-code',
        redirectUri: 'https://relay.example.com/callback',
        codeVerifier: verifier,
        scopes: ['offline_access', 'https://graph.microsoft.com/User.Read']
    };
    const publicBody = microsoft.buildTokenRequestBody({
        ...base,
        clientMode: 'public'
    });
    const confidentialBody = microsoft.buildTokenRequestBody({
        ...base,
        clientMode: 'confidential',
        clientSecret: 'secret-value'
    });

    assert.equal(publicBody.get('client_secret'), null);
    assert.equal(confidentialBody.get('client_secret'), 'secret-value');
    assert.equal(confidentialBody.get('code_verifier'), verifier);
});

test('accepts only same-origin confidential exchanges', () => {
    assert.equal(typeof microsoft.normalizeConfidentialExchangeInput, 'function');

    const input = {
        clientId: '11112222-bbbb-3333-cccc-4444dddd5555',
        clientSecret: 'secret-value',
        code: 'authorization-code',
        redirectUri: 'https://relay.example.com/callback',
        codeVerifier: verifier,
        scopes: ['offline_access']
    };

    assert.deepEqual(microsoft.normalizeConfidentialExchangeInput(input, 'https://relay.example.com'), input);
    assert.throws(
        () =>
            microsoft.normalizeConfidentialExchangeInput(
                { ...input, redirectUri: 'https://attacker.example/callback' },
                'https://relay.example.com'
            ),
        /same origin/
    );
    assert.throws(
        () => microsoft.normalizeConfidentialExchangeInput({ ...input, codeVerifier: 'short' }, 'https://relay.example.com'),
        /codeVerifier/
    );
});
