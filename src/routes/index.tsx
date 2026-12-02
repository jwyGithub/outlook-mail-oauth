import { createFileRoute } from '@tanstack/react-router';
import gsap from 'gsap';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildAuthorizeUrl, exchangeCode } from '~/lib/ms-oauth';
import { OAUTH_CALLBACK_CHANNEL, parseOAuthCallback } from '~/lib/oauth-types';
import type { ClientMode, OAuthCallbackMessage, OAuthResult, PendingOAuth } from '~/lib/oauth-types';
import { generateCodeChallenge, generateCodeVerifier, generateState } from '~/lib/pkce';
import { exchangeConfidentialCode } from '~/server/oauth';

const DEFAULT_SCOPES = [
    { id: 'offline_access', label: 'offline_access', on: true },
    {
        id: 'https://graph.microsoft.com/User.Read',
        label: 'User.Read',
        on: true
    },
    {
        id: 'https://graph.microsoft.com/Mail.ReadWrite',
        label: 'Mail.ReadWrite',
        on: true
    },
    {
        id: 'https://graph.microsoft.com/Mail.Send',
        label: 'Mail.Send',
        on: false
    }
];

const STEPS = [
    { title: 'Authorize', desc: 'Build PKCE challenge & auth URL' },
    { title: 'Consent', desc: 'Microsoft login + redirect callback' },
    { title: 'Exchange', desc: 'Code → tokens at /oauth2/v2.0/token' },
    { title: 'Deliver', desc: 'Surface access & refresh tokens' }
];

type LogLevel = 'info' | 'ok' | 'warn' | 'err';
type LogItem = { id: number; time: string; level: LogLevel; msg: string };

function stamp() {
    return new Date().toTimeString().slice(0, 8);
}

function defaultRedirectUri() {
    if (typeof window === 'undefined') return 'http://localhost:3000/callback';
    return `${window.location.origin}/callback`;
}

export const Route = createFileRoute('/')({
    component: Workbench
});

function Workbench() {
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const [clientId, setClientId] = useState('');
    const [clientMode, setClientMode] = useState<ClientMode>('public');
    const [clientSecret, setClientSecret] = useState('');
    const [redirectUri, setRedirectUri] = useState(defaultRedirectUri);
    const [scopes, setScopes] = useState(DEFAULT_SCOPES);
    const [running, setRunning] = useState(false);
    const [statusMode, setStatusMode] = useState<'idle' | 'run'>('idle');
    const [statusText, setStatusText] = useState('idle');
    const [stepIndex, setStepIndex] = useState(-1);
    const [logs, setLogs] = useState<LogItem[]>([]);
    const [result, setResult] = useState<OAuthResult | null>(null);
    const [resultOpen, setResultOpen] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const logId = useRef(0);
    const consoleRef = useRef<HTMLDivElement>(null);
    const topbarRef = useRef<HTMLElement>(null);
    const configRef = useRef<HTMLElement>(null);
    const traceRef = useRef<HTMLElement>(null);
    const shineRef = useRef<HTMLSpanElement>(null);
    const pendingRef = useRef<PendingOAuth | null>(null);
    const timeoutRef = useRef<number | null>(null);
    const entered = useRef(false);

    const addLog = useCallback((level: LogLevel, msg: string) => {
        logId.current += 1;
        setLogs(prev => [...prev, { id: logId.current, time: stamp(), level, msg }]);
    }, []);

    useEffect(() => {
        setRedirectUri(defaultRedirectUri());
    }, []);

    useEffect(() => {
        if (entered.current || reduceMotion) return;
        entered.current = true;
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        if (topbarRef.current) tl.from(topbarRef.current, { y: -16, autoAlpha: 0, duration: 0.7 });
        if (configRef.current) tl.from(configRef.current, { x: -24, autoAlpha: 0, duration: 0.75 }, '-=0.4');
        if (traceRef.current) tl.from(traceRef.current, { y: 18, autoAlpha: 0, duration: 0.7 }, '-=0.55');
        gsap.to('.orb-a', {
            x: 40,
            y: 30,
            duration: 12,
            yoyo: true,
            repeat: -1,
            ease: 'sine.inOut'
        });
        gsap.to('.orb-b', {
            x: -30,
            y: -40,
            duration: 14,
            yoyo: true,
            repeat: -1,
            ease: 'sine.inOut'
        });
    }, [reduceMotion]);

    useEffect(() => {
        if (consoleRef.current) {
            consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
        }
        if (!reduceMotion && consoleRef.current) {
            const lines = consoleRef.current.querySelectorAll('.log-line');
            const last = lines[lines.length - 1];
            if (last) {
                gsap.fromTo(last, { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: 0.28, ease: 'power2.out' });
            }
        }
    }, [logs, reduceMotion]);

    const stopTimeout = useCallback(() => {
        if (timeoutRef.current != null) {
            window.clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
        }
    }, []);

    useEffect(
        () => () => {
            pendingRef.current = null;
            stopTimeout();
        },
        [stopTimeout]
    );

    const applyResult = useCallback(
        (r: OAuthResult) => {
            setResult(r);
            if (r.status === 'complete') {
                setStepIndex(4);
                setStatusMode('idle');
                setStatusText('idle');
                setRunning(false);
                addLog('ok', 'access_token + refresh_token received');
                if (r.tokens.expires_in != null) {
                    addLog('info', `expires_in=${r.tokens.expires_in}`);
                }
                addLog('ok', 'job complete');
                stopTimeout();
                pendingRef.current = null;
                setResultOpen(true);
            } else if (r.status === 'error') {
                setStatusMode('idle');
                setStatusText('idle');
                setRunning(false);
                addLog('err', `${r.error}${r.errorDescription ? ` — ${r.errorDescription}` : ''}`);
                stopTimeout();
                pendingRef.current = null;
                setResultOpen(true);
            }
        },
        [addLog, stopTimeout]
    );

    useEffect(() => {
        if (!resultOpen || !modalRef.current || reduceMotion) return;
        gsap.fromTo(
            modalRef.current,
            { autoAlpha: 0, y: 18, scale: 0.97 },
            { autoAlpha: 1, y: 0, scale: 1, duration: 0.4, ease: 'power3.out' }
        );
    }, [resultOpen, reduceMotion]);

    useEffect(() => {
        if (!resultOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setResultOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [resultOpen]);

    const finishOAuth = useCallback(
        async (message: OAuthCallbackMessage) => {
            const pending = pendingRef.current;
            if (!pending || message.state !== pending.state) return;
            pendingRef.current = null;
            stopTimeout();

            if (message.error || !message.code) {
                applyResult({
                    status: 'error',
                    error: message.error || 'missing_code',
                    errorDescription: message.errorDescription,
                    completedAt: Date.now()
                });
                return;
            }

            setStepIndex(2);
            addLog(
                'info',
                pending.clientMode === 'public'
                    ? 'exchanging code directly in this browser…'
                    : 'exchanging code through stateless Worker request…'
            );

            try {
                const input = {
                    clientId: pending.clientId,
                    clientSecret: pending.clientSecret,
                    code: message.code,
                    redirectUri: pending.redirectUri,
                    codeVerifier: pending.codeVerifier,
                    scopes: pending.scopes
                };
                const tokens =
                    pending.clientMode === 'public'
                        ? await exchangeCode({ ...input, clientMode: 'public' })
                        : await exchangeConfidentialCode({
                              data: {
                                  ...input,
                                  clientSecret: pending.clientSecret || ''
                              }
                          });

                applyResult(
                    tokens.error || !tokens.access_token
                        ? {
                              status: 'error',
                              error: tokens.error || 'token_exchange_failed',
                              errorDescription: tokens.error_description,
                              completedAt: Date.now()
                          }
                        : { status: 'complete', tokens, completedAt: Date.now() }
                );
            } catch (e) {
                applyResult({
                    status: 'error',
                    error: 'exchange_exception',
                    errorDescription: e instanceof Error ? e.message : String(e),
                    completedAt: Date.now()
                });
            }
        },
        [addLog, applyResult, stopTimeout]
    );

    useEffect(() => {
        if (typeof BroadcastChannel === 'undefined') return;
        const channel = new BroadcastChannel(OAUTH_CALLBACK_CHANNEL);
        channel.onmessage = ({ data }: MessageEvent<unknown>) => {
            if (!data || typeof data !== 'object') return;
            const raw = data as Record<string, unknown>;
            if (raw.type !== 'oauth-callback') return;
            const message = parseOAuthCallback({
                state: raw.state,
                code: raw.code,
                error: raw.error,
                error_description: raw.errorDescription
            });
            if (message) void finishOAuth(message);
        };
        return () => channel.close();
    }, [finishOAuth]);

    const toggleScope = (id: string) => {
        setScopes(prev => prev.map(s => (s.id === id ? { ...s, on: !s.on } : s)));
    };

    const clearConsole = () => {
        pendingRef.current = null;
        stopTimeout();
        setLogs([]);
        setResult(null);
        setResultOpen(false);
        setStepIndex(-1);
        setStatusMode('idle');
        setStatusText('idle');
    };

    const runJob = async () => {
        if (running) return;
        if (typeof BroadcastChannel === 'undefined') {
            addLog('err', 'This browser does not support BroadcastChannel');
            return;
        }
        const id = clientId.trim();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
            addLog('err', 'A valid Microsoft Application (client) ID is required');
            return;
        }
        const selected = scopes.filter(s => s.on).map(s => s.id);
        if (!selected.length) {
            addLog('err', 'Select at least one scope');
            return;
        }
        if (clientMode === 'confidential' && !clientSecret.trim()) {
            addLog('err', 'Confidential (Web) mode requires Client Secret');
            return;
        }
        const callbackUri = defaultRedirectUri();
        if (redirectUri.trim() !== callbackUri) {
            addLog('err', `Redirect URI must be ${callbackUri}`);
            return;
        }

        setRunning(true);
        setStatusMode('run');
        setStatusText('running');
        setResult(null);
        setResultOpen(false);
        setStepIndex(0);
        setLogs([]);
        logId.current = 0;

        if (!reduceMotion && shineRef.current) {
            gsap.fromTo(shineRef.current, { x: '-120%' }, { x: '120%', duration: 0.9, ease: 'power2.inOut' });
        }

        const shortId = id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
        addLog('info', `job started · client_id=${shortId}`);
        addLog('info', 'generating code_verifier / code_challenge (S256)');

        try {
            const secret = clientSecret.trim();
            const state = generateState();
            const codeVerifier = generateCodeVerifier();
            const codeChallenge = await generateCodeChallenge(codeVerifier);
            const authorizeUrl = buildAuthorizeUrl({
                clientId: id,
                redirectUri: callbackUri,
                scopes: selected,
                state,
                codeChallenge
            });
            pendingRef.current = {
                state,
                clientId: id,
                clientMode,
                clientSecret: clientMode === 'confidential' ? secret : undefined,
                codeVerifier,
                redirectUri: callbackUri,
                scopes: selected
            };
            stopTimeout();
            timeoutRef.current = window.setTimeout(
                () => {
                    if (pendingRef.current?.state !== state) return;
                    applyResult({
                        status: 'error',
                        error: 'authorization_timeout',
                        errorDescription: 'Authorization was not completed within 10 minutes.',
                        completedAt: Date.now()
                    });
                },
                10 * 60 * 1000
            );

            addLog('ok', 'PKCE pair ready · kept only in this browser tab');
            addLog(
                'info',
                clientMode === 'confidential'
                    ? 'mode=confidential · secret is sent once and never stored'
                    : 'mode=public · browser exchanges tokens; callback is not stored'
            );
            addLog('info', `redirect_uri=${callbackUri}`);
            addLog('info', `scope=${selected.join(' ')}`);
            addLog('ok', 'authorize URL composed → login.microsoftonline.com/common/oauth2/v2.0/authorize');
            setStepIndex(1);
            addLog('info', 'opening Microsoft consent in a new tab…');

            const popup = window.open(authorizeUrl, '_blank', 'noopener,noreferrer');
            if (!popup) {
                addLog('warn', 'popup blocked — allow popups for this site, or open the auth URL manually');
                addLog('info', authorizeUrl);
            } else {
                addLog('ok', 'consent tab opened · waiting for callback on this page');
            }

            addLog('info', 'waiting for same-origin callback message…');
        } catch (e) {
            pendingRef.current = null;
            stopTimeout();
            addLog('err', e instanceof Error ? e.message : String(e));
            setRunning(false);
            setStatusMode('idle');
            setStatusText('idle');
            setStepIndex(-1);
        }
    };

    const copy = async (text: string, btn: HTMLButtonElement) => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            const prev = btn.textContent;
            btn.textContent = 'copied';
            setTimeout(() => {
                btn.textContent = prev;
            }, 1200);
        } catch {
            btn.textContent = 'fail';
        }
    };

    const access = result?.status === 'complete' ? (result.tokens.access_token ?? '') : '';
    const refresh = result?.status === 'complete' ? (result.tokens.refresh_token ?? '') : '';
    const meta =
        result?.status === 'complete'
            ? `expires_in ${result.tokens.expires_in ?? '—'} · ${result.tokens.scope ?? '—'}`
            : 'expires_in — · scope —';

    const resultReady = result?.status === 'complete' || result?.status === 'error';
    const bannerErr = result?.status === 'error';
    const modalTitle = result?.status === 'complete' ? 'OAuth 成功' : result?.status === 'error' ? 'OAuth 失败' : 'Result';
    const modalSub =
        result?.status === 'complete'
            ? 'Token 已就绪，可复制使用'
            : result?.status === 'error'
              ? `${result.error}${result.errorDescription ? ` — ${result.errorDescription}` : ''}`
              : '';

    return (
        <>
            <div className='bg' aria-hidden='true'>
                <div className='bg-grid' />
                <div className='orb orb-a' />
                <div className='orb orb-b' />
            </div>

            <div className='shell'>
                <header className='topbar' ref={topbarRef}>
                    <div className='brand'>
                        <div className='brand-mark' aria-hidden='true'>
                            <svg width='18' height='18' viewBox='0 0 24 24' fill='none'>
                                <path
                                    d='M4 12h7M13 7l5 5-5 5'
                                    stroke='#fffbeb'
                                    strokeWidth='2.2'
                                    strokeLinecap='round'
                                    strokeLinejoin='round'
                                />
                                <circle cx='7.5' cy='12' r='1.6' fill='#fffbeb' />
                            </svg>
                        </div>
                        <div>
                            <div className='brand-name'>Relay</div>
                            <div className='brand-sub'>OAuth Redirect Workbench</div>
                        </div>
                    </div>
                    <div className='top-meta'>
                        <div className='chip'>
                            <span className={`dot ${statusMode === 'run' ? 'run' : 'idle'}`} />
                            <span>{statusText}</span>
                        </div>
                        {resultReady ? (
                            <button type='button' className='chip action' onClick={() => setResultOpen(true)}>
                                view result
                            </button>
                        ) : null}
                        <div className='chip'>stateless · no kv</div>
                        <div className='chip'>pkce · s256</div>
                    </div>
                </header>

                <div className='stage'>
                    <aside className='panel config' ref={configRef}>
                        <div className='panel-head'>
                            <div className='panel-title'>Job Config</div>
                            <div className='chip' style={{ padding: '4px 8px', fontSize: 11 }}>
                                v0.1
                            </div>
                        </div>
                        <div className='panel-body'>
                            <div className='field'>
                                <label>
                                    Client mode <span>matches Azure platform</span>
                                </label>
                                <div className='mode-toggle' role='group' aria-label='Client mode'>
                                    <button
                                        type='button'
                                        className={`mode-btn${clientMode === 'public' ? ' on' : ''}`}
                                        onClick={() => setClientMode('public')}
                                    >
                                        Public · SPA
                                    </button>
                                    <button
                                        type='button'
                                        className={`mode-btn${clientMode === 'confidential' ? ' on' : ''}`}
                                        onClick={() => setClientMode('confidential')}
                                    >
                                        Confidential · Web
                                    </button>
                                </div>
                                <p className='field-hint'>
                                    {clientMode === 'public'
                                        ? 'SPA：浏览器直接兑换 Token；授权回调经过 Cloudflare，但不持久化。'
                                        : 'Web：Secret 仅经过一次 Worker 请求，不保存。'}
                                </p>
                            </div>
                            <div className='field'>
                                <label>
                                    Client ID <span>Azure App</span>
                                </label>
                                <input
                                    value={clientId}
                                    onChange={e => setClientId(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && void runJob()}
                                    spellCheck={false}
                                    autoComplete='off'
                                    placeholder='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'
                                />
                            </div>
                            {clientMode === 'confidential' ? (
                                <div className='field'>
                                    <label>
                                        Client Secret <span>required for Web</span>
                                    </label>
                                    <input
                                        type='password'
                                        value={clientSecret}
                                        onChange={e => setClientSecret(e.target.value)}
                                        spellCheck={false}
                                        autoComplete='off'
                                        placeholder='Azure 证书和密码 → 客户端密码'
                                    />
                                </div>
                            ) : null}
                            <div className='field'>
                                <label>
                                    Redirect URI <span>must match Azure</span>
                                </label>
                                <input value={redirectUri} readOnly spellCheck={false} />
                            </div>
                            <div className='field'>
                                <label>
                                    Scopes <span>click to toggle</span>
                                </label>
                                <div className='scopes'>
                                    {scopes.map(s => (
                                        <button
                                            key={s.id}
                                            type='button'
                                            className={`scope${s.on ? ' on' : ''}`}
                                            onClick={() => toggleScope(s.id)}
                                        >
                                            {s.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className='panel-footer'>
                            <div className='actions actions-row'>
                                <button className='btn-run' type='button' disabled={running} onClick={() => void runJob()}>
                                    <span className='shine' ref={shineRef} />
                                    <span>{running ? 'Running…' : 'Run OAuth Job'}</span>
                                </button>
                                <button className='btn-ghost' type='button' onClick={clearConsole}>
                                    Clear
                                </button>
                            </div>
                        </div>
                    </aside>

                    <section className='panel trace' ref={traceRef}>
                        <div className='panel-head'>
                            <div className='panel-title'>Live Trace</div>
                            <div className='chip'>
                                {logs.length} event{logs.length === 1 ? '' : 's'}
                            </div>
                        </div>
                        <div className='pipeline pipeline-h' aria-label='Execution pipeline'>
                            {STEPS.map((s, i) => {
                                let cls = 'step';
                                if (stepIndex > i || stepIndex === 4) cls += ' done';
                                else if (stepIndex === i) cls += ' active';
                                return (
                                    <div key={s.title} className={cls} title={s.desc}>
                                        <div className='step-node'>{i + 1}</div>
                                        <div className='step-copy'>
                                            <h4>{s.title}</h4>
                                            <p>{s.desc}</p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className='trace-body'>
                            <div className='scanline' />
                            <div className='console' ref={consoleRef}>
                                {logs.length === 0 ? (
                                    <div className='empty-trace'>
                                        <div className='glyph'>
                                            <svg width='22' height='22' viewBox='0 0 24 24' fill='none'>
                                                <path
                                                    d='M4 17l6-5-6-5M12 19h8'
                                                    stroke='currentColor'
                                                    strokeWidth='1.8'
                                                    strokeLinecap='round'
                                                    strokeLinejoin='round'
                                                />
                                            </svg>
                                        </div>
                                        <h3>Waiting for a job</h3>
                                        <p>Paste a Client ID and run. Logs stream here while the redirect flow executes.</p>
                                    </div>
                                ) : (
                                    logs.map(l => (
                                        <div key={l.id} className='log-line'>
                                            <span className='log-time'>{l.time}</span>
                                            <span className={`log-lvl ${l.level}`}>{l.level.toUpperCase().padEnd(4, ' ')}</span>
                                            <span className='log-msg'>{l.msg}</span>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </section>
                </div>
            </div>

            {resultOpen && resultReady ? (
                <div className='modal-root' role='dialog' aria-modal='true'>
                    <button type='button' className='modal-backdrop' aria-label='Close' onClick={() => setResultOpen(false)} />
                    <div className='modal-card' ref={modalRef}>
                        <div className='modal-head'>
                            <div>
                                <h2>{modalTitle}</h2>
                                <p className={bannerErr ? 'err' : undefined}>{modalSub}</p>
                            </div>
                            <button type='button' className='modal-close' aria-label='Close dialog' onClick={() => setResultOpen(false)}>
                                ×
                            </button>
                        </div>
                        <div className='modal-body'>
                            {result?.status === 'complete' ? (
                                <>
                                    <div className='token-card'>
                                        <div className='token-label'>
                                            <span>access_token</span>
                                            <button className='copy-btn' type='button' onClick={e => void copy(access, e.currentTarget)}>
                                                copy
                                            </button>
                                        </div>
                                        <div className={`token-val${access ? '' : ' muted'}`}>{access || '—'}</div>
                                    </div>
                                    <div className='token-card'>
                                        <div className='token-label'>
                                            <span>refresh_token</span>
                                            <button className='copy-btn' type='button' onClick={e => void copy(refresh, e.currentTarget)}>
                                                copy
                                            </button>
                                        </div>
                                        <div className={`token-val${refresh ? '' : ' muted'}`}>{refresh || '—'}</div>
                                    </div>
                                    <div className='token-card'>
                                        <div className='token-label'>
                                            <span>meta</span>
                                        </div>
                                        <div className='token-val'>{meta}</div>
                                    </div>
                                </>
                            ) : (
                                <div className='token-card'>
                                    <div className='token-label'>
                                        <span>error</span>
                                    </div>
                                    <div className='token-val'>{modalSub || 'Unknown error'}</div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
