import { ErrorComponent, Link, useLocation, useRouter } from '@tanstack/react-router';
import type { ErrorComponentProps } from '@tanstack/react-router';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
    const router = useRouter();
    const isRoot = useLocation({
        select: location => location.pathname === '/'
    });

    console.error('DefaultCatchBoundary Error:', error);

    return (
        <div
            style={{
                minHeight: '40vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 16,
                padding: 24,
                color: '#1c1917',
                fontFamily: 'Outfit, system-ui, sans-serif'
            }}
        >
            <ErrorComponent error={error} />
            <div style={{ display: 'flex', gap: 8 }}>
                <button
                    type='button'
                    onClick={() => {
                        router.invalidate();
                    }}
                    style={{
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: '1px solid rgba(28,25,23,0.12)',
                        background: 'rgba(255,255,255,0.85)',
                        color: '#1c1917',
                        cursor: 'pointer'
                    }}
                >
                    Try Again
                </button>
                {isRoot ? (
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
                        Home
                    </Link>
                ) : (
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
                        onClick={e => {
                            e.preventDefault();
                            window.history.back();
                        }}
                    >
                        Go Back
                    </Link>
                )}
            </div>
        </div>
    );
}
