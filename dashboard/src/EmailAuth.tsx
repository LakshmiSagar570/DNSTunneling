/**
 * dashboard/src/EmailAuth.tsx
 * Two pages:
 *   VerifyEmailPage  — handles /verify-email?token=xxx  (linked from email)
 *   ForgotPasswordPage — /forgot-password  (request reset link)
 *   ResetPasswordPage  — /reset-password?token=xxx  (set new password)
 */

import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

// ── Shared styles ─────────────────────────────────────────────────────────────

const shell: React.CSSProperties = {
  minHeight: '100vh',
  display: 'grid',
  placeItems: 'center',
  background: `
    radial-gradient(ellipse at 20% 20%, rgba(124,106,247,0.13) 0%, transparent 55%),
    radial-gradient(ellipse at 80% 80%, rgba(6,182,212,0.08) 0%, transparent 50%),
    #02020e
  `,
  fontFamily: 'Inter, system-ui, sans-serif',
  padding: '24px 16px',
}

const card: React.CSSProperties = {
  width: '100%',
  maxWidth: 420,
  background: 'rgba(9,10,27,0.88)',
  border: '1px solid rgba(124,106,247,0.25)',
  borderRadius: 14,
  padding: '36px 32px',
  backdropFilter: 'blur(20px)',
}

const brand: React.CSSProperties = {
  fontFamily: '"Orbitron", sans-serif',
  fontWeight: 800,
  fontSize: 15,
  letterSpacing: 1,
  color: '#f8fbff',
  marginBottom: 28,
  display: 'block',
}

const heading: React.CSSProperties = {
  fontFamily: '"Orbitron", sans-serif',
  fontSize: 20,
  fontWeight: 700,
  color: '#f8fbff',
  marginBottom: 10,
}

const sub: React.CSSProperties = {
  fontSize: 14,
  color: 'rgba(216,225,245,0.6)',
  marginBottom: 24,
  lineHeight: 1.6,
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '11px 13px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.1)',
  background: 'rgba(2,2,14,0.7)',
  color: '#f8fbff',
  fontSize: 14,
  outline: 'none',
  boxSizing: 'border-box',
  fontFamily: 'Inter, system-ui, sans-serif',
  marginBottom: 12,
}

const primaryBtn: React.CSSProperties = {
  width: '100%',
  height: 44,
  border: 'none',
  borderRadius: 8,
  background: 'linear-gradient(135deg, #7c6af7, #a855f7)',
  color: '#fff',
  fontFamily: '"Orbitron", sans-serif',
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: 0.5,
  cursor: 'pointer',
  marginTop: 4,
  boxShadow: '0 10px 28px rgba(124,106,247,0.28)',
}

const msgOk: React.CSSProperties = {
  padding: '10px 13px',
  borderRadius: 7,
  border: '1px solid rgba(34,197,94,0.3)',
  background: 'rgba(34,197,94,0.07)',
  color: '#86efac',
  fontSize: 13,
  fontFamily: '"Share Tech Mono", monospace',
  marginBottom: 16,
}

const msgErr: React.CSSProperties = {
  padding: '10px 13px',
  borderRadius: 7,
  border: '1px solid rgba(239,68,68,0.3)',
  background: 'rgba(239,68,68,0.07)',
  color: '#fca5a5',
  fontSize: 13,
  fontFamily: '"Share Tech Mono", monospace',
  marginBottom: 16,
}

const linkStyle: React.CSSProperties = {
  color: '#06b6d4',
  fontSize: 13,
  textDecoration: 'none',
  display: 'block',
  textAlign: 'center',
  marginTop: 18,
  fontFamily: '"Share Tech Mono", monospace',
}

// ── Verify Email Page ─────────────────────────────────────────────────────────

export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token    = params.get('token') ?? ''

  const [status, setStatus]   = useState<'loading' | 'ok' | 'err'>('loading')
  const [message, setMessage] = useState('')
  const noToken = !token
  useEffect(() => {
    if (noToken) return
    void (async () => {
        try {
        const r = await fetch(`${API_BASE}/auth/verify-email?token=${token}`, {
            credentials: 'include',
        })
        const data = await r.json()
        if (r.ok) {
            setStatus('ok')
            setMessage(data.message ?? 'Email verified successfully.')
            setTimeout(() => navigate('/login'), 3000)
        } else {
            setStatus('err')
            setMessage(data.detail ?? 'Verification failed.')
        }
        } catch {
        setStatus('err')
        setMessage('Network error — please try again.')
        }
    })()
    }, [noToken, token])

  return (
    <div style={shell}>
      <div style={card}>
        <span style={brand}>DNS<span style={{ color: '#06b6d4' }}>SENTINEL</span></span>
        <div style={heading}>Email verification</div>

        {status === 'loading' && (
          <p style={{ ...sub, fontFamily: '"Share Tech Mono", monospace' }}>
            Verifying your email…
          </p>
        )}

        {status === 'ok' && (
          <>
            <div style={msgOk}>✓ {message}</div>
            <p style={{ ...sub, marginBottom: 0 }}>
              Redirecting to login in 3 seconds…
            </p>
          </>
        )}

        {(noToken ||status === 'err') && (
          <>
            <div style={msgErr}>⚠ {message}</div>
            <div style={msgErr}>⚠ {noToken ? 'No verification token found in the link.' : message}</div>
            <p style={{ ...sub, marginBottom: 16 }}>
              If your link expired, request a new one below.
            </p>
            <Link to="/resend-verification" style={linkStyle}>
              Resend verification email →
            </Link>
          </>
        )}

        <Link to="/login" style={linkStyle}>← Back to login</Link>
      </div>
    </div>
  )
}

// ── Resend Verification Page ──────────────────────────────────────────────────

export function ResendVerificationPage() {
  const [email,   setEmail]   = useState('')
  const [msg,     setMsg]     = useState<{ ok: boolean; text: string } | null>(null)
  const [loading, setLoading] = useState(false)

  const handle = async () => {
    setLoading(true); setMsg(null)
    try {
      const r = await fetch(`${API_BASE}/auth/resend-verification`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ email }),
      })
      const data = await r.json()
      setMsg({ ok: r.ok, text: data.message ?? (r.ok ? 'Sent.' : 'Failed.') })
    } catch {
      setMsg({ ok: false, text: 'Network error.' })
    }
    setLoading(false)
  }

  return (
    <div style={shell}>
      <div style={card}>
        <span style={brand}>DNS<span style={{ color: '#06b6d4' }}>SENTINEL</span></span>
        <div style={heading}>Resend verification</div>
        <p style={sub}>Enter your email and we'll send a new verification link.</p>

        {msg && <div style={msg.ok ? msgOk : msgErr}>{msg.ok ? '✓ ' : '⚠ '}{msg.text}</div>}

        <input
          style={inputStyle}
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={e => setEmail(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && void handle()}
        />
        <button
          style={{ ...primaryBtn, opacity: loading || !email ? 0.5 : 1 }}
          disabled={loading || !email}
          onClick={() => void handle()}
        >
          {loading ? 'Sending…' : 'Send verification link'}
        </button>

        <Link to="/login" style={linkStyle}>← Back to login</Link>
      </div>
    </div>
  )
}

// ── Forgot Password Page ──────────────────────────────────────────────────────

export function ForgotPasswordPage() {
  const [email,   setEmail]   = useState('')
  const [msg,     setMsg]     = useState<{ ok: boolean; text: string } | null>(null)
  const [loading, setLoading] = useState(false)

  const handle = async () => {
    setLoading(true); setMsg(null)
    try {
      const r = await fetch(`${API_BASE}/auth/forgot-password`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ email }),
      })
      const data = await r.json()
      setMsg({ ok: true, text: data.message ?? 'If that account exists, a reset link has been sent.' })
    } catch {
      setMsg({ ok: false, text: 'Network error — please try again.' })
    }
    setLoading(false)
  }

  return (
    <div style={shell}>
      <div style={card}>
        <span style={brand}>DNS<span style={{ color: '#06b6d4' }}>SENTINEL</span></span>
        <div style={heading}>Forgot password</div>
        <p style={sub}>
          Enter your account email. We'll send a reset link that expires in{' '}
          <strong style={{ color: '#f8fbff' }}>5 minutes</strong>.
        </p>

        {msg && <div style={msg.ok ? msgOk : msgErr}>{msg.ok ? '✓ ' : '⚠ '}{msg.text}</div>}

        {!msg?.ok && (
          <>
            <input
              style={inputStyle}
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void handle()}
            />
            <button
              style={{ ...primaryBtn, opacity: loading || !email ? 0.5 : 1 }}
              disabled={loading || !email}
              onClick={() => void handle()}
            >
              {loading ? 'Sending…' : 'Send reset link'}
            </button>
          </>
        )}

        <Link to="/login" style={linkStyle}>← Back to login</Link>
      </div>
    </div>
  )
}

// ── Reset Password Page ───────────────────────────────────────────────────────

export function ResetPasswordPage() {
  const [params]  = useSearchParams()
  const navigate  = useNavigate()
  const token     = params.get('token') ?? ''

  const [newPw,     setNewPw]     = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [msg,       setMsg]       = useState<{ ok: boolean; text: string } | null>(null)
  const [loading,   setLoading]   = useState(false)
  const [done,      setDone]      = useState(false)

  // Warn if no token
  const noResetToken = !token

  const handle = async () => {
    if (newPw !== confirmPw) { setMsg({ ok: false, text: 'Passwords do not match' }); return }
    if (newPw.length < 10)   { setMsg({ ok: false, text: 'Min 10 characters required' }); return }

    setLoading(true); setMsg(null)
    try {
      const r = await fetch(`${API_BASE}/auth/reset-password`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ token, new_password: newPw }),
      })
      const data = await r.json()
      if (r.ok) {
        setDone(true)
        setMsg({ ok: true, text: data.message ?? 'Password reset successfully.' })
        setTimeout(() => navigate('/login'), 3000)
      } else {
        setMsg({ ok: false, text: data.detail ?? 'Reset failed.' })
      }
    } catch {
      setMsg({ ok: false, text: 'Network error — please try again.' })
    }
    setLoading(false)
  }

  return (
    <div style={shell}>
      <div style={card}>
        <span style={brand}>DNS<span style={{ color: '#06b6d4' }}>SENTINEL</span></span>
        <div style={heading}>Reset password</div>

        {!done && (
          <p style={sub}>
            Choose a strong new password — min 10 chars, 1 uppercase, 1 digit, 1 special character.
          </p>
        )}
        {noResetToken && (
            <div style={msgErr}>⚠ No reset token in URL. Use the link from your email.</div>
        )}
        {msg && <div style={msg.ok ? msgOk : msgErr}>{msg.ok ? '✓ ' : '⚠ '}{msg.text}</div>}

        {!done && !noResetToken && (
          <>
            <input
              style={inputStyle}
              type="password"
              placeholder="New password"
              value={newPw}
              onChange={e => setNewPw(e.target.value)}
              autoComplete="new-password"
            />
            <input
              style={inputStyle}
              type="password"
              placeholder="Confirm new password"
              value={confirmPw}
              onChange={e => setConfirmPw(e.target.value)}
              autoComplete="new-password"
              onKeyDown={e => e.key === 'Enter' && void handle()}
            />
            <button
              style={{ ...primaryBtn, opacity: loading || !newPw || !confirmPw ? 0.5 : 1 }}
              disabled={loading || !newPw || !confirmPw}
              onClick={() => void handle()}
            >
              {loading ? 'Resetting…' : 'Reset password'}
            </button>
          </>
        )}

        {done && (
          <p style={{ ...sub, marginBottom: 0 }}>Redirecting to login in 3 seconds…</p>
        )}

        <Link to="/login" style={linkStyle}>← Back to login</Link>
      </div>
    </div>
  )
}