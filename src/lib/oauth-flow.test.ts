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

    const body = microsoft.buildTokenRequestBody({
        clientId: '11112222-bbbb-3333-cccc-4444dddd5555',
        code: 'authorization-code',
        redirectUri: 'https://relay.example.com/callback',
        codeVerifier: verifier,
        scopes: ['offline_access', 'https://graph.microsoft.com/User.Read']
    });

    assert.equal(body.get('client_id'), '11112222-bbbb-3333-cccc-4444dddd5555');
    assert.equal(body.get('client_secret'), null);
    assert.equal(body.get('code_verifier'), verifier);
    assert.equal(body.get('grant_type'), 'authorization_code');
});
