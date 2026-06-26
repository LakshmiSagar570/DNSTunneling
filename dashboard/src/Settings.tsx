/**
 * dashboard/src/Settings.tsx
 * Organisation settings — profile, plan, security.
 */

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

// ── Types ─────────────────────────────────────────────────────────────────────

type MeResponse = {
  org_id:     string
  org_name:   string
  tier:        string
  email:       string
  created_at:  string | null
}

type StatsResponse = {
  total_events?: number
  tier?:         string
}

type ApiKey = {
  id:            string
  name:          string
  key_prefix:    string
  is_active:     boolean
  last_used_at:  string | null
  request_count: number
  created_at:    string
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    })
    if (!r.ok) {
      const body = await r.json().catch(() => ({}))
      throw new Error(body.detail ?? `HTTP ${r.status}`)
    }
    return r.json() as Promise<T>
  } catch {
    return null
  }
}

function maskEmail(email: string) {
  const [user, domain] = email.split('@')
  if (!domain) return email
  const visible = user.slice(0, 2)
  return `${visible}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`
}

function memberSince(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric', month: 'long', day: 'numeric',
  })
}

function timeOnly(iso: string | null) {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch { return '—' }
}

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionCard({
  title, kicker, children,
}: { title: string; kicker: string; children: React.ReactNode }) {
  return (
    <div className="s-card">
      <div className="s-card-head">
        <p className="s-kicker">{kicker}</p>
        <h2 className="s-title">{title}</h2>
      </div>
      <div className="s-card-body">{children}</div>
    </div>
  )
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="s-field">
      <span className="s-field-label">{label}</span>
      <span className="s-field-value" style={mono ? { fontFamily: 'var(--font-data)', fontSize: 13 } : {}}>
        {value}
      </span>
    </div>
  )
}

function TierBadge({ tier }: { tier: string }) {
  const colors: Record<string, { border: string; bg: string; color: string }> = {
    free:       { border: 'rgba(6,182,212,0.4)',   bg: 'rgba(6,182,212,0.08)',   color: '#06b6d4' },
    pro:        { border: 'rgba(168,85,247,0.5)',  bg: 'rgba(168,85,247,0.12)',  color: '#a855f7' },
    enterprise: { border: 'rgba(245,158,11,0.5)',  bg: 'rgba(245,158,11,0.08)',  color: '#f59e0b' },
  }
  const c = colors[tier] ?? colors.free
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 12px', borderRadius: 6,
      border: `1px solid ${c.border}`, background: c.bg, color: c.color,
      fontFamily: 'var(--font-data)', fontSize: 12,
      letterSpacing: 1, textTransform: 'uppercase',
    }}>
      <span style={{
        width: 6, height: 6, borderRadius: '50%',
        background: c.color, boxShadow: `0 0 8px ${c.color}`,
      }} />
      {tier}
    </span>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="s-copy-btn"
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      }}
    >
      {copied ? '✓ copied' : 'copy'}
    </button>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export function SettingsPage() {
  const navigate = useNavigate()

  const [me,      setMe]      = useState<MeResponse | null>(null)
  const [stats,   setStats]   = useState<StatsResponse | null>(null)
  const [keys,    setKeys]    = useState<ApiKey[]>([])
  const [loading, setLoading] = useState(true)

  // Change-password state
  const [curPw,    setCurPw]    = useState('')
  const [newPw,    setNewPw]    = useState('')
  const [confirmPw,setConfirmPw]= useState('')
  const [pwMsg,    setPwMsg]    = useState<{ ok: boolean; text: string } | null>(null)
  const [pwLoading,setPwLoading]= useState(false)

  // New API key state
  const [newKeyName,  setNewKeyName]  = useState('default')
  const [newKeyValue, setNewKeyValue] = useState<string | null>(null)
  const [keyCreating, setKeyCreating] = useState(false)

  // Email reveal state
  const [emailRevealed, setEmailRevealed] = useState(false)

  useEffect(() => {
    void (async () => {
      const [meData, statsData, keysData] = await Promise.all([
        apiFetch<MeResponse>('/auth/me'),
        apiFetch<StatsResponse>('/api/stats'),
        apiFetch<ApiKey[]>('/auth/keys'),
      ])
      if (meData)    setMe(meData)
      if (statsData) setStats(statsData)
      if (keysData)  setKeys(keysData)
      setLoading(false)
    })()
  }, [])

  const handleChangePassword = async () => {
    setPwMsg(null)
    if (newPw !== confirmPw) { setPwMsg({ ok: false, text: 'Passwords do not match' }); return }
    if (newPw.length < 10)   { setPwMsg({ ok: false, text: 'Min 10 characters' });       return }
    setPwLoading(true)
    const res = await fetch(`${API_BASE}/auth/change-password`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: curPw, new_password: newPw }),
    })
    setPwLoading(false)
    if (res.ok) {
      setPwMsg({ ok: true, text: 'Password updated' })
      setCurPw(''); setNewPw(''); setConfirmPw('')
    } else {
      const body = await res.json().catch(() => ({}))
      setPwMsg({ ok: false, text: body.detail ?? 'Failed to update password' })
    }
  }

  const handleCreateKey = async () => {
    setKeyCreating(true)
    const r = await fetch(`${API_BASE}/auth/keys`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newKeyName || 'default' }),
    })
    if (r.ok) {
      const data = await r.json()
      if (data.raw_key) setNewKeyValue(data.raw_key)
      const fresh = await apiFetch<ApiKey[]>('/auth/keys')
      if (fresh) setKeys(fresh)
      setNewKeyName('default')
    }
    setKeyCreating(false)
  }

  const handleRevokeKey = async (id: string) => {
    await fetch(`${API_BASE}/auth/keys/${id}`, {
      method: 'DELETE', credentials: 'include',
    })
    const fresh = await apiFetch<ApiKey[]>('/auth/keys')
    if (fresh) setKeys(fresh)
    if (newKeyValue) setNewKeyValue(null)
  }

  const handleSignOut = async () => {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' })
    window.location.href = '/login'
  }

  const tier        = me?.tier ?? 'free'
  const dailyLimit  = tier === 'pro' ? 10000 : tier === 'enterprise' ? null : 500
  const dailyUsage  = stats?.total_events ?? 0
  const usagePct    = dailyLimit ? Math.min((dailyUsage / dailyLimit) * 100, 100) : 0
  const usageNear   = dailyLimit ? dailyUsage >= dailyLimit * 0.9 : false
  const activeKeys  = keys.filter(k => k.is_active)

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh', display: 'grid', placeItems: 'center',
        background: '#02020e', color: 'rgba(124,106,247,0.7)',
        fontFamily: '"Orbitron", sans-serif', fontSize: 13, letterSpacing: 2,
      }}>
        LOADING...
      </div>
    )
  }

  return (
    <>
      <style>{styles}</style>

      <div className="s-shell">
        <div className="s-bg-glow" />

        {/* Top bar */}
        <header className="s-topbar">
          <button className="s-back" onClick={() => navigate('/')}>
            ← dashboard
          </button>
          <div className="s-topbar-brand">
            DNS<em>SENTINEL</em>
          </div>
          <TierBadge tier={tier} />
        </header>

        <main className="s-page">
          <div className="s-page-header">
            <h1 className="s-page-title">Settings</h1>
            <p className="s-page-sub">Organisation account, plan, and security</p>
          </div>

          <div className="s-grid">

            {/* ── LEFT COLUMN ───────────────────────────────── */}
            <div className="s-col">

              {/* Profile */}
              <SectionCard kicker="account" title="Organisation profile">
                <Field label="Organisation" value={me?.org_name ?? '—'} />
                <div className="s-field">
                  <span className="s-field-label">Email</span>
                  <span className="s-field-value" style={{ fontFamily: 'var(--font-data)', fontSize: 13 }}>
                    {emailRevealed ? (me?.email ?? '—') : maskEmail(me?.email ?? '')}
                    <button
                      className="s-reveal-btn"
                      onClick={() => setEmailRevealed(v => !v)}
                    >
                      {emailRevealed ? 'hide' : 'reveal'}
                    </button>
                  </span>
                </div>
                <div className="s-field">
                  <span className="s-field-label">Plan</span>
                  <TierBadge tier={tier} />
                </div>
                <Field label="Member since" value={memberSince(me?.created_at ?? null)} />
                <div className="s-field">
                  <span className="s-field-label">Org ID</span>
                  <span className="s-field-value" style={{ fontFamily: 'var(--font-data)', fontSize: 11, opacity: 0.7 }}>
                    {me?.org_id ?? '—'}
                    {me?.org_id && <CopyButton text={me.org_id} />}
                  </span>
                </div>
              </SectionCard>

              {/* Plan & Usage */}
              <SectionCard kicker="billing" title="Plan & usage">
                <div className="s-usage-row">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span className="s-field-label" style={{ margin: 0 }}>Daily events</span>
                    <span style={{ fontFamily: 'var(--font-data)', fontSize: 12, color: usageNear ? 'var(--red)' : 'var(--cyan)' }}>
                      {dailyUsage.toLocaleString()} / {dailyLimit ? dailyLimit.toLocaleString() : '∞'}
                    </span>
                  </div>
                  <div className="s-usage-track">
                    <div
                      className="s-usage-fill"
                      style={{
                        width: dailyLimit ? `${usagePct}%` : '0%',
                        background: usageNear
                          ? 'linear-gradient(90deg, #ef4444, #f59e0b)'
                          : 'linear-gradient(90deg, var(--purple), var(--cyan))',
                      }}
                    />
                  </div>
                  {dailyLimit && (
                    <p className="s-usage-note">
                      {Math.max(0, dailyLimit - dailyUsage).toLocaleString()} events remaining today
                    </p>
                  )}
                </div>

                {tier === 'free' && (
                  <div className="s-upgrade-box">
                    <div className="s-upgrade-text">
                      <strong>Upgrade to Pro</strong>
                      <span>Live agent · 10,000 events/day · Webhooks · SLA</span>
                    </div>
                    <a href="/pricing" className="s-upgrade-btn">
                      View plans →
                    </a>
                  </div>
                )}

                {tier === 'pro' && (
                  <div className="s-plan-feature-row">
                    <span>✓ Live agent ingestion</span>
                    <span>✓ 10,000 events/day</span>
                    <span>✓ Priority support</span>
                  </div>
                )}

                {tier === 'enterprise' && (
                  <div className="s-plan-feature-row">
                    <span>✓ Unlimited events</span>
                    <span>✓ Custom SLA</span>
                    <span>✓ Dedicated support</span>
                  </div>
                )}
              </SectionCard>

            </div>

            {/* ── RIGHT COLUMN ──────────────────────────────── */}
            <div className="s-col">

              {/* API Keys — pro/enterprise only */}
              {(tier === 'pro' || tier === 'enterprise') && (
                <SectionCard kicker="security" title="API keys">

                  {/* Newly created key — shown once */}
                  {newKeyValue && (
                    <div className="s-key-reveal">
                      <div style={{ color: 'var(--green)', fontSize: 12, marginBottom: 6, fontFamily: 'var(--font-data)' }}>
                        ⚠ Copy now — shown once
                      </div>
                      <code className="s-key-code">{newKeyValue}</code>
                      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                        <CopyButton text={newKeyValue} />
                        <button className="s-ghost-btn" onClick={() => setNewKeyValue(null)}>dismiss</button>
                      </div>
                    </div>
                  )}

                  {/* Existing active keys */}
                  <div className="s-key-list">
                    {activeKeys.length === 0 && !newKeyValue ? (
                      <p style={{ color: 'var(--faint)', fontFamily: 'var(--font-data)', fontSize: 12, margin: 0 }}>
                        No active keys
                      </p>
                    ) : (
                      activeKeys.map(k => (
                        <div key={k.id} className="s-key-row">
                          <div>
                            <div style={{ fontSize: 13, color: 'var(--text)', marginBottom: 3 }}>{k.name}</div>
                            <div style={{ fontFamily: 'var(--font-data)', fontSize: 11, color: 'var(--faint)' }}>
                              {k.key_prefix}… · {k.request_count} requests
                              {k.last_used_at ? ` · last used ${timeOnly(k.last_used_at)}` : ' · never used'}
                            </div>
                          </div>
                          <button className="s-danger-btn" onClick={() => void handleRevokeKey(k.id)}>
                            revoke
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Create new key */}
                  <div className="s-key-create">
                    <input
                      className="s-input"
                      value={newKeyName}
                      onChange={e => setNewKeyName(e.target.value)}
                      placeholder="key name"
                    />
                    <button
                      className="s-ghost-btn"
                      disabled={keyCreating}
                      onClick={() => void handleCreateKey()}
                    >
                      {keyCreating ? '…' : '+ new key'}
                    </button>
                  </div>
                </SectionCard>
              )}

              {/* Change password */}
              <SectionCard kicker="security" title="Change password">
                <div className="s-form-stack">
                  <div>
                    <label className="s-field-label">Current password</label>
                    <input
                      className="s-input"
                      type="password"
                      value={curPw}
                      onChange={e => setCurPw(e.target.value)}
                      placeholder="••••••••••"
                      autoComplete="current-password"
                    />
                  </div>
                  <div>
                    <label className="s-field-label">New password</label>
                    <input
                      className="s-input"
                      type="password"
                      value={newPw}
                      onChange={e => setNewPw(e.target.value)}
                      placeholder="Min 10 chars · 1 uppercase · 1 digit"
                      autoComplete="new-password"
                    />
                  </div>
                  <div>
                    <label className="s-field-label">Confirm new password</label>
                    <input
                      className="s-input"
                      type="password"
                      value={confirmPw}
                      onChange={e => setConfirmPw(e.target.value)}
                      placeholder="••••••••••"
                      autoComplete="new-password"
                      onKeyDown={e => e.key === 'Enter' && void handleChangePassword()}
                    />
                  </div>

                  {pwMsg && (
                    <div className={pwMsg.ok ? 's-msg-ok' : 's-msg-err'}>
                      {pwMsg.ok ? '✓ ' : '⚠ '}{pwMsg.text}
                    </div>
                  )}

                  <button
                    className="s-primary-btn"
                    disabled={pwLoading || !curPw || !newPw || !confirmPw}
                    onClick={() => void handleChangePassword()}
                  >
                    {pwLoading ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </SectionCard>

              {/* Danger zone */}
              <SectionCard kicker="session" title="Sign out">
                <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 16, lineHeight: 1.6 }}>
                  Ends your current session. You can sign back in at any time.
                </p>
                <button className="s-signout-btn" onClick={() => void handleSignOut()}>
                  Sign out
                </button>
              </SectionCard>

            </div>
          </div>
        </main>
      </div>
    </>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const styles = `
  @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Orbitron:wght@500;700;800&family=Share+Tech+Mono&display=swap");

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --void:    #02020e;
    --purple:  #7c6af7;
    --violet:  #a855f7;
    --cyan:    #06b6d4;
    --red:     #ef4444;
    --green:   #22c55e;
    --amber:   #f59e0b;
    --text:    #f8fbff;
    --muted:   rgba(216,225,245,0.62);
    --faint:   rgba(216,225,245,0.34);
    --stroke:  rgba(124,106,247,0.22);
    --stroke-soft: rgba(255,255,255,0.07);
    --panel:   rgba(9,10,27,0.72);
    --font-heading: "Orbitron", sans-serif;
    --font-data:    "Share Tech Mono", monospace;
    --font-body:    "Inter", system-ui, sans-serif;
    --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  }

  html, body { background: var(--void); color: var(--text); font-family: var(--font-body); }

  .s-shell {
    min-height: 100vh;
    background:
      radial-gradient(ellipse at 20% 10%, rgba(124,106,247,0.12) 0%, transparent 55%),
      radial-gradient(ellipse at 80% 90%, rgba(6,182,212,0.07) 0%, transparent 50%),
      var(--void);
    position: relative;
  }

  .s-bg-glow {
    position: fixed; inset: 0; pointer-events: none;
    background:
      radial-gradient(ellipse at 15% 20%, rgba(124,106,247,0.07) 0%, transparent 40%),
      radial-gradient(ellipse at 85% 75%, rgba(6,182,212,0.05) 0%, transparent 40%);
  }

  /* Topbar */
  .s-topbar {
    position: sticky; top: 0; z-index: 40;
    display: flex; align-items: center; justify-content: space-between;
    gap: 16px;
    height: 56px; padding: 0 28px;
    border-bottom: 1px solid var(--stroke-soft);
    background: rgba(2,2,14,0.85);
    backdrop-filter: blur(16px);
  }

  .s-back {
    font-family: var(--font-data); font-size: 12px;
    color: var(--cyan); background: none; border: none;
    cursor: pointer; letter-spacing: 0.5px;
    transition: opacity 160ms ease-out;
    padding: 6px 0;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-back:hover { opacity: 0.7; }
  }

  .s-topbar-brand {
    font-family: var(--font-heading); font-weight: 800;
    font-size: 14px; letter-spacing: 1px;
    color: var(--text);
  }
  .s-topbar-brand em { font-style: normal; color: var(--cyan); }

  /* Page layout */
  .s-page {
    max-width: 1000px; margin: 0 auto;
    padding: 40px 24px 80px;
  }

  .s-page-header { margin-bottom: 32px; }
  .s-page-title {
    font-family: var(--font-heading); font-size: clamp(22px, 3.5vw, 32px);
    font-weight: 700; color: var(--text); margin-bottom: 8px;
  }
  .s-page-sub { color: var(--muted); font-size: 14px; }

  .s-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    align-items: start;
  }

  .s-col { display: flex; flex-direction: column; gap: 16px; }

  /* Cards */
  .s-card {
    border: 1px solid var(--stroke);
    border-radius: 12px;
    background: var(--panel);
    backdrop-filter: blur(20px);
    overflow: hidden;
    animation: cardIn 400ms var(--ease-out) both;
  }

  @keyframes cardIn {
    from { opacity: 0; transform: translateY(12px) scale(0.98); }
    to   { opacity: 1; transform: translateY(0)    scale(1); }
  }

  .s-card-head {
    padding: 18px 20px 14px;
    border-bottom: 1px solid var(--stroke-soft);
  }
  .s-kicker {
    font-family: var(--font-data); font-size: 10px; letter-spacing: 2px;
    text-transform: uppercase; color: var(--cyan); margin-bottom: 4px;
  }
  .s-title {
    font-family: var(--font-heading); font-size: 15px; color: var(--text);
  }
  .s-card-body { padding: 16px 20px 20px; display: flex; flex-direction: column; gap: 14px; }

  /* Fields */
  .s-field {
    display: flex; flex-direction: column; gap: 4px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--stroke-soft);
  }
  .s-field:last-child { padding-bottom: 0; border-bottom: none; }
  .s-field-label {
    font-family: var(--font-data); font-size: 10px;
    letter-spacing: 1.5px; text-transform: uppercase;
    color: var(--faint);
  }
  .s-field-value {
    font-size: 14px; color: var(--text);
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  }

  /* Copy button */
  .s-copy-btn {
    font-family: var(--font-data); font-size: 10px;
    color: var(--cyan); background: none;
    border: 1px solid rgba(6,182,212,0.3); border-radius: 4px;
    padding: 2px 8px; cursor: pointer;
    transition: border-color 160ms ease-out, background 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-copy-btn:hover { border-color: rgba(6,182,212,0.7); background: rgba(6,182,212,0.06); }
  }
  .s-copy-btn:active { transform: scale(0.96); }

  /* Reveal button */
  .s-reveal-btn {
    font-family: var(--font-data); font-size: 10px;
    color: var(--faint); background: none; border: none;
    cursor: pointer; padding: 0;
    transition: color 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-reveal-btn:hover { color: var(--cyan); }
  }

  /* Usage */
  .s-usage-track {
    height: 6px; border-radius: 3px;
    background: rgba(255,255,255,0.06); overflow: hidden;
  }
  .s-usage-fill {
    height: 100%; border-radius: 3px;
    transition: width 700ms var(--ease-out);
  }
  .s-usage-note {
    font-family: var(--font-data); font-size: 11px;
    color: var(--faint); margin-top: 6px;
  }

  /* Upgrade box */
  .s-upgrade-box {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 14px 16px; border-radius: 8px;
    border: 1px solid rgba(168,85,247,0.3);
    background: rgba(168,85,247,0.06);
  }
  .s-upgrade-text {
    display: flex; flex-direction: column; gap: 3px;
  }
  .s-upgrade-text strong { font-size: 13px; color: var(--text); }
  .s-upgrade-text span  { font-size: 11px; color: var(--muted); font-family: var(--font-data); }
  .s-upgrade-btn {
    white-space: nowrap; padding: 8px 14px; border-radius: 6px;
    border: 1px solid rgba(168,85,247,0.5);
    background: rgba(168,85,247,0.12);
    color: var(--violet); text-decoration: none;
    font-family: var(--font-data); font-size: 12px;
    transition: background 160ms ease-out, border-color 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-upgrade-btn:hover { background: rgba(168,85,247,0.22); border-color: rgba(168,85,247,0.8); }
  }

  .s-plan-feature-row {
    display: flex; flex-direction: column; gap: 6px;
    font-family: var(--font-data); font-size: 12px; color: var(--muted);
  }
  .s-plan-feature-row span::before { content: ''; }

  /* API keys */
  .s-key-reveal {
    padding: 12px 14px; border-radius: 8px;
    background: rgba(34,197,94,0.06);
    border: 1px solid rgba(34,197,94,0.25);
  }
  .s-key-code {
    display: block; word-break: break-all;
    font-family: var(--font-data); font-size: 12px;
    color: var(--cyan); line-height: 1.5;
  }

  .s-key-list { display: flex; flex-direction: column; gap: 8px; }
  .s-key-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 10px; padding: 10px 12px; border-radius: 8px;
    border: 1px solid var(--stroke-soft);
    background: rgba(255,255,255,0.02);
  }

  .s-key-create { display: flex; gap: 8px; margin-top: 4px; }

  /* Inputs */
  .s-input {
    flex: 1; width: 100%;
    padding: 10px 12px; border-radius: 7px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(2,2,14,0.6);
    color: var(--text); font-size: 13px;
    font-family: var(--font-body); outline: none;
    transition: border-color 160ms ease-out, box-shadow 160ms ease-out;
  }
  .s-input:focus {
    border-color: rgba(6,182,212,0.6);
    box-shadow: 0 0 0 3px rgba(6,182,212,0.08);
  }
  .s-input::placeholder { color: rgba(216,225,245,0.24); }

  /* Form */
  .s-form-stack { display: flex; flex-direction: column; gap: 14px; }
  .s-form-stack label { display: block; margin-bottom: 6px; }

  /* Buttons */
  .s-primary-btn {
    width: 100%; height: 42px; border: none; border-radius: 8px;
    background: linear-gradient(135deg, var(--purple), var(--violet));
    color: var(--text); font-family: var(--font-heading);
    font-size: 12px; font-weight: 600; letter-spacing: 0.5px;
    cursor: pointer;
    box-shadow: 0 10px 28px rgba(124,106,247,0.28);
    transition: transform 160ms ease-out, box-shadow 160ms ease-out, opacity 160ms ease-out;
  }
  .s-primary-btn:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }
  @media (hover: hover) and (pointer: fine) {
    .s-primary-btn:not(:disabled):hover {
      transform: translateY(-2px);
      box-shadow: 0 16px 36px rgba(124,106,247,0.38);
    }
  }
  .s-primary-btn:active:not(:disabled) { transform: scale(0.97); }

  .s-ghost-btn {
    padding: 8px 14px; border-radius: 7px;
    border: 1px solid var(--stroke);
    background: rgba(255,255,255,0.02);
    color: var(--cyan); font-family: var(--font-data);
    font-size: 12px; cursor: pointer; white-space: nowrap;
    transition: border-color 160ms ease-out, background 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-ghost-btn:hover { border-color: rgba(6,182,212,0.5); background: rgba(6,182,212,0.06); }
  }
  .s-ghost-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .s-ghost-btn:active:not(:disabled) { transform: scale(0.97); }

  .s-danger-btn {
    padding: 6px 12px; border-radius: 6px;
    border: 1px solid rgba(239,68,68,0.3);
    background: rgba(239,68,68,0.08);
    color: #fca5a5; font-family: var(--font-data);
    font-size: 11px; cursor: pointer; white-space: nowrap;
    transition: border-color 160ms ease-out, background 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-danger-btn:hover { border-color: rgba(239,68,68,0.6); background: rgba(239,68,68,0.14); }
  }
  .s-danger-btn:active { transform: scale(0.97); }

  .s-signout-btn {
    padding: 10px 22px; border-radius: 7px;
    border: 1px solid rgba(239,68,68,0.3);
    background: rgba(239,68,68,0.06);
    color: #fca5a5; font-family: var(--font-data);
    font-size: 13px; cursor: pointer;
    transition: border-color 160ms ease-out, background 160ms ease-out;
  }
  @media (hover: hover) and (pointer: fine) {
    .s-signout-btn:hover { border-color: rgba(239,68,68,0.55); background: rgba(239,68,68,0.12); }
  }
  .s-signout-btn:active { transform: scale(0.98); }

  /* Messages */
  .s-msg-ok, .s-msg-err {
    padding: 9px 12px; border-radius: 6px;
    font-family: var(--font-data); font-size: 12px;
  }
  .s-msg-ok {
    border: 1px solid rgba(34,197,94,0.3);
    background: rgba(34,197,94,0.07);
    color: #86efac;
  }
  .s-msg-err {
    border: 1px solid rgba(239,68,68,0.3);
    background: rgba(239,68,68,0.07);
    color: #fca5a5;
  }

  /* Responsive */
  @media (max-width: 760px) {
    .s-grid { grid-template-columns: 1fr; }
    .s-page { padding: 24px 16px 60px; }
    .s-topbar { padding: 0 16px; }
  }
`