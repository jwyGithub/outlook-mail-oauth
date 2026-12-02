import { Link } from '@tanstack/react-router';

export function NotFound({ children }: { children?: React.ReactNode }) {
    return (
        <div
            style={{
                padding: 24,
                color: '#78716c',
                fontFamily: 'Outfit, system-ui, sans-serif'
            }}
        >
            <div style={{ marginBottom: 12 }}>{children || <p>The page you are looking for does not exist.</p>}</div>
            <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                    type='button'
                    onClick={() => window.history.back()}
                    style={{
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: '1px solid rgba(28,25,23,0.12)',
                        background: 'rgba(255,255,255,0.85)',
                        color: '#1c1917',
                        cursor: 'pointer'
                    }}
                >
                    Go back
                </button>
                <Link
                    to='/'
                    search={{}}
                    style={{
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: '1px solid rgba(217,119,36,0.35)',
                        background: 'rgba(245,158,11,0.15)',
                        color: '#d97706',
                        textDecoration: 'none'
                    }}
                >
                    Start Over
                </Link>
            </p>
        </div>
    );
}
