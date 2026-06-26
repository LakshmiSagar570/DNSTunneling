import { useEffect, useRef, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import * as THREE from 'three'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

type ApiValidationDetail = {
  loc?: Array<string | number>
  msg?: string
}

function formatApiError(detail: unknown, fallback: string) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((item: ApiValidationDetail) => {
        const field = item.loc?.filter(part => part !== 'body').join('.')
        return field ? `${field}: ${item.msg ?? fallback}` : item.msg
      })
      .filter(Boolean)
      .join(' ')
  }
  return fallback
}

function validateRegisterForm(name: string, email: string, password: string) {
  const trimmedName = name.trim()
  if (trimmedName.length < 2) return 'Organisation name must be at least 2 characters.'
  if (!email.trim()) return 'Email address is required.'
  if (password.length < 10) return 'Password must be at least 10 characters.'
  if (!/[A-Z]/.test(password)) return 'Password must contain at least one uppercase letter.'
  if (!/\d/.test(password)) return 'Password must contain at least one digit.'
  if (new TextEncoder().encode(password).length > 72) return 'Password must be 72 bytes or fewer.'
  return ''
}

// ── Minimal Three.js background (reuses existing NetworkScene concept) ─────────
function AuthScene() {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const scene    = new THREE.Scene()
    const camera   = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100)
    camera.position.set(0, 0, 7)

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    host.appendChild(renderer.domElement)

    // Floating hex grid planes
    const planeGroup = new THREE.Group()
    scene.add(planeGroup)

    const lineMat = new THREE.LineBasicMaterial({
      color: '#7c6af7', transparent: true, opacity: 0.18,
      blending: THREE.AdditiveBlending,
    })

    // Create 3 receding grid planes for depth
    for (let p = 0; p < 3; p++) {
      const group = new THREE.Group()
      group.position.z = -p * 3.5
      for (let i = -6; i <= 6; i++) {
        const hGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-7, i * 0.9, 0),
          new THREE.Vector3(7,  i * 0.9, 0),
        ])
        group.add(new THREE.Line(hGeo, lineMat.clone()))
      }
      for (let i = -8; i <= 8; i++) {
        const vGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(i * 0.9, -6, 0),
          new THREE.Vector3(i * 0.9,  6, 0),
        ])
        group.add(new THREE.Line(vGeo, lineMat.clone()))
      }
      planeGroup.add(group)
    }

    // Particle field
    const count = 320
    const pos   = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      pos[i*3]   = (Math.random() - 0.5) * 18
      pos[i*3+1] = (Math.random() - 0.5) * 12
      pos[i*3+2] = (Math.random() - 0.5) * 14
    }
    const ptGeo = new THREE.BufferGeometry()
    ptGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const ptMesh = new THREE.Points(ptGeo, new THREE.PointsMaterial({
      size: 0.032, color: '#06b6d4', transparent: true, opacity: 0.62,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }))
    scene.add(ptMesh)

    // Lone orbit ring
    const ringCurve = new THREE.EllipseCurve(0, 0, 2.8, 1.1)
    const ringPts   = ringCurve.getPoints(120).map(p => new THREE.Vector3(p.x, p.y, 0))
    const ringGeo   = new THREE.BufferGeometry().setFromPoints(ringPts)
    const ring      = new THREE.LineLoop(ringGeo, new THREE.LineBasicMaterial({
      color: '#a855f7', transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending,
    }))
    ring.rotation.x = 1.1
    scene.add(ring)

    let mouseX = 0, mouseY = 0, frame = 0
    const onMouse = (e: MouseEvent) => {
      mouseX = (e.clientX / window.innerWidth  - 0.5) * 2
      mouseY = (e.clientY / window.innerHeight - 0.5) * 2
    }
    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('mousemove', onMouse)
    window.addEventListener('resize', onResize)

    const animate = () => {
      frame = requestAnimationFrame(animate)
      const t = performance.now() * 0.001

      // Scroll parallax — planes drift on Z
      planeGroup.children.forEach((plane, i) => {
        const g = plane as THREE.Group
        g.position.z = -i * 3.5 + ((t * 0.3 + i * 1.4) % 3.5)
        const opacity = 0.08 + (1 - i * 0.28) * 0.14
        g.children.forEach(l => {
          const material = (l as THREE.Line).material
          if (material instanceof THREE.LineBasicMaterial && material.opacity !== opacity) {
            material.opacity = opacity
          }
        })
      })

      ptMesh.rotation.y += 0.0006
      ring.rotation.z    += 0.0014

      // Subtle mouse parallax
      scene.rotation.x += (mouseY * 0.06 - scene.rotation.x) * 0.03
      scene.rotation.y += (mouseX * 0.08 - scene.rotation.y) * 0.03

      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('mousemove', onMouse)
      window.removeEventListener('resize', onResize)
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  return <div ref={hostRef} style={{ position: 'fixed', inset: 0, zIndex: -1, pointerEvents: 'none' }} />
}

// ── API Key display — shown ONCE after register ────────────────────────────────
function ApiKeyReveal({ apiKey, onDone }: { apiKey: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)

  const copy = () => {
    navigator.clipboard.writeText(apiKey)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div style={styles.overlay}>
      <div style={styles.keyCard}>
        <div style={styles.keyWarningIcon}>⚠</div>
        <h2 style={styles.keyTitle}>Your API Key</h2>
        <p style={styles.keySubtitle}>
          This is shown <strong style={{ color: 'var(--red, #ef4444)' }}>once</strong>.
          Copy it now — you cannot retrieve it again.
        </p>
        <div style={styles.keyBox}>
          <code style={styles.keyText}>{apiKey}</code>
        </div>
        <div style={styles.keyActions}>
          <button style={styles.copyBtn} onClick={copy}>
            {copied ? '✓ copied' : 'copy key'}
          </button>
          <button style={styles.doneBtn} onClick={onDone}>
            I've saved it →
          </button>
        </div>
        <p style={styles.keyHint}>
          Install the agent on your server and set <code>SENTINEL_API_KEY</code> to this value.
        </p>
      </div>
    </div>
  )
}

// ── Main Auth Page ─────────────────────────────────────────────────────────────
export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate  = useNavigate()
  const [name, setName]         = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)
  const [newApiKey, setNewApiKey] = useState<string | null>(null)
  const [mounted, setMounted]   = useState(false)

  useEffect(() => {
    // Stagger mount animation
    const t = setTimeout(() => setMounted(true), 60)
    return () => clearTimeout(t)
  }, [])

  const submit = async () => {
    setError('')

    if (mode === 'register') {
      const validationError = validateRegisterForm(name, email, password)
      if (validationError) {
        setError(validationError)
        return
      }
    }

    setLoading(true)

    try {
      if (mode === 'register') {
        const res = await fetch(`${API_BASE}/auth/register`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password }),
        })
        const data = await res.json()
        if (!res.ok) { setError(formatApiError(data.detail, 'Registration failed')); setLoading(false); return }
          if (data.api_key?.raw_key) {
            setNewApiKey(data.api_key.raw_key)
          } else {
            navigate('/login', { replace: true })
          }
      } else {
        const res = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
        const data = await res.json()
        if (!res.ok) { setError(formatApiError(data.detail, 'Login failed')); setLoading(false); return }
        navigate('/', { replace: true })
      }
    } catch {
      setError('Cannot reach server')
    }
    setLoading(false)
  }

  if (newApiKey !== null) {
    return <ApiKeyReveal apiKey={newApiKey} onDone={() => navigate('/', { replace: true })} />
  }

  return (
    <>
      <style>{authStyles}</style>
      <AuthScene />

      <div className="auth-shell">
        {/* Depth layers — 3D scroll parallax CSS */}
        <div className="auth-depth-1" />
        <div className="auth-depth-2" />

        <div className={`auth-card ${mounted ? 'auth-card--in' : ''}`}>

          {/* Brand */}
          <div className="auth-brand">
            <div className="auth-brand-mark" />
            <span className="auth-brand-name">DNS<em>SENTINEL</em></span>
          </div>

          <h1 className="auth-heading">
            {mode === 'login' ? 'Welcome back' : 'Deploy protection'}
          </h1>
          <p className="auth-sub">
            {mode === 'login'
              ? 'Sign in to your threat intelligence dashboard'
              : 'Create your organisation account to get started'}
          </p>

          <div className="auth-fields">
            {mode === 'register' && (
              <div className="auth-field-wrap" style={{ '--delay': '0ms' } as React.CSSProperties}>
                <label className="auth-label">Organisation name</label>
                <input
                  className="auth-input"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Acme Security Ltd"
                  autoComplete="organization"
                />
              </div>
            )}

            <div className="auth-field-wrap" style={{ '--delay': mode === 'register' ? '40ms' : '0ms' } as React.CSSProperties}>
              <label className="auth-label">Email address</label>
              <input
                className="auth-input"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && void submit()}
                placeholder="you@company.com"
                autoComplete="email"
              />
            </div>

            <div className="auth-field-wrap" style={{ '--delay': mode === 'register' ? '80ms' : '40ms' } as React.CSSProperties}>
              <label className="auth-label">Password</label>
              <input
                className="auth-input"
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && void submit()}
                placeholder={mode === 'register' ? 'Min 10 chars, 1 uppercase, 1 digit' : '••••••••••'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>
          </div>

          {error && (
            <div className="auth-error">
              <span>⚠</span> {error}
            </div>
          )}

          <button
            className={`auth-submit ${loading ? 'auth-submit--loading' : ''}`}
            disabled={loading}
            onClick={() => void submit()}
          >
            {loading
              ? <span className="auth-spinner" />
              : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>

          {/* Divider */}
          <div className="auth-divider">
            <span />
            <small>{mode === 'login' ? 'no account?' : 'already set up?'}</small>
            <span />
          </div>

          <Link
            to={mode === 'login' ? '/register' : '/login'}
            className="auth-switch"
          >
            {mode === 'login' ? 'Create organisation account' : 'Sign in instead'}
          </Link>

          <Link to="/pricing" className="auth-pricing-link">
            View plans &amp; pricing →
          </Link>
        </div>
        <Link to="/forgot-password"
          style={{ color: 'rgba(6,182,212,0.7)', fontSize: 12,
                  textDecoration: 'none', textAlign: 'center',
                  display: 'block', marginTop: 12,
                  fontFamily: '"Share Tech Mono", monospace' }}>
          Forgot password?
        </Link>
        {/* Floating stat chips — decorative depth elements */}
        <div className="auth-float auth-float--1">
          <span>TUNNEL RATE</span>
          <strong>0.003%</strong>
        </div>
        <div className="auth-float auth-float--2">
          <span>LATENCY</span>
          <strong>12ms</strong>
        </div>
        <div className="auth-float auth-float--3">
          <span>MODEL</span>
          <strong>XGB + RF</strong>
        </div>
      </div>
    </>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const authStyles = `
  @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Orbitron:wght@500;700;800&family=Share+Tech+Mono&display=swap");

  *, *::before, *::after { box-sizing: border-box; }

  :root {
    --void:    #02020e;
    --purple:  #7c6af7;
    --violet:  #a855f7;
    --cyan:    #06b6d4;
    --red:     #ef4444;
    --green:   #22c55e;
    --text:    #f8fbff;
    --muted:   rgba(216,225,245,0.62);
    --faint:   rgba(216,225,245,0.34);
    --stroke:  rgba(124,106,247,0.24);
    --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  html, body {
    margin: 0; padding: 0;
    background: var(--void);
    font-family: "Inter", system-ui, sans-serif;
    color: var(--text);
    overflow-x: hidden;
  }

  .auth-shell {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 32px 16px;
    position: relative;
    perspective: 1200px;
    background:
      radial-gradient(ellipse at 30% 20%, rgba(124,106,247,0.14) 0%, transparent 55%),
      radial-gradient(ellipse at 70% 80%, rgba(6,182,212,0.09) 0%, transparent 50%),
      var(--void);
  }

  /* 3D depth planes */
  .auth-depth-1 {
    position: fixed; inset: 0;
    background:
      linear-gradient(rgba(124,106,247,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(6,182,212,0.03) 1px, transparent 1px);
    background-size: 88px 88px;
    transform: rotateX(6deg) translateZ(-80px);
    transform-origin: center bottom;
    pointer-events: none;
    mask-image: linear-gradient(to bottom, transparent, black 20%, black 72%, transparent);
  }

  .auth-depth-2 {
    position: fixed; inset: 0;
    background:
      linear-gradient(rgba(168,85,247,0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgba(124,106,247,0.025) 1px, transparent 1px);
    background-size: 44px 44px;
    transform: rotateX(3deg) translateZ(-40px);
    transform-origin: center bottom;
    pointer-events: none;
    mask-image: linear-gradient(to bottom, transparent 10%, black 30%, black 60%, transparent);
  }

  /* Card */
  .auth-card {
    position: relative;
    width: 100%;
    max-width: 440px;
    padding: 42px 38px 36px;
    border: 1px solid var(--stroke);
    border-radius: 16px;
    background:
      linear-gradient(160deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.015) 100%),
      rgba(9,10,27,0.82);
    backdrop-filter: blur(24px);
    box-shadow:
      0 0 0 1px rgba(124,106,247,0.12),
      0 32px 80px rgba(0,0,0,0.5),
      0 0 120px rgba(124,106,247,0.08);
    opacity: 0;
    transform: translateY(20px) scale(0.97);
    transition:
      opacity 500ms var(--ease-out),
      transform 500ms var(--ease-out);
  }

  .auth-card--in {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  /* Gradient border */
  .auth-card::before {
    content: "";
    position: absolute; inset: -1px;
    border-radius: inherit;
    padding: 1px;
    background: linear-gradient(135deg,
      rgba(124,106,247,0.8),
      rgba(6,182,212,0.3) 40%,
      transparent 60%,
      rgba(168,85,247,0.4));
    mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    mask-composite: exclude;
    pointer-events: none;
  }

  /* Corner accent */
  .auth-card::after {
    content: "";
    position: absolute;
    top: -1px; right: -1px;
    width: 80px; height: 80px;
    background: linear-gradient(135deg, rgba(6,182,212,0.22), transparent 60%);
    border-radius: 0 16px 0 0;
    pointer-events: none;
  }

  .auth-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 28px;
  }

  .auth-brand-mark {
    width: 28px; height: 28px;
    border: 1px solid rgba(6,182,212,0.5);
    border-radius: 6px;
    background: linear-gradient(135deg, rgba(124,106,247,0.28), rgba(6,182,212,0.1));
    position: relative;
    animation: spin-mark 10s linear infinite;
  }

  .auth-brand-mark::before {
    content: "";
    position: absolute; inset: 6px;
    border: 1px solid rgba(255,255,255,0.4);
    transform: rotate(45deg);
  }

  @keyframes spin-mark {
    to { box-shadow: 0 0 0 1px rgba(124,106,247,0.5), 0 0 22px rgba(124,106,247,0.18); }
    50% { box-shadow: 0 0 0 1px rgba(6,182,212,0.5), 0 0 22px rgba(6,182,212,0.18); }
  }

  .auth-brand-name {
    font-family: "Orbitron", sans-serif;
    font-weight: 800;
    font-size: 14px;
    color: var(--text);
    letter-spacing: 1px;
  }

  .auth-brand-name em {
    font-style: normal;
    color: var(--cyan);
  }

  .auth-heading {
    margin: 0 0 8px;
    font-family: "Orbitron", sans-serif;
    font-size: clamp(22px, 4vw, 28px);
    font-weight: 700;
    line-height: 1.15;
    color: var(--text);
  }

  .auth-sub {
    margin: 0 0 28px;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.6;
  }

  .auth-fields {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-bottom: 20px;
  }

  .auth-field-wrap {
    opacity: 0;
    transform: translateY(10px);
    animation: fieldIn 380ms var(--ease-out) calc(200ms + var(--delay)) both;
  }

  @keyframes fieldIn {
    to { opacity: 1; transform: translateY(0); }
  }

  .auth-label {
    display: block;
    margin-bottom: 7px;
    font-size: 12px;
    font-family: "Share Tech Mono", monospace;
    color: var(--faint);
    letter-spacing: 0.5px;
  }

  .auth-input {
    width: 100%;
    padding: 13px 14px;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 8px;
    background: rgba(2,2,14,0.7);
    color: var(--text);
    font-size: 14px;
    font-family: inherit;
    outline: none;
    transition:
      border-color 180ms ease,
      box-shadow   180ms ease,
      background   180ms ease;
  }

  .auth-input:focus {
    border-color: rgba(6,182,212,0.7);
    background: rgba(6,182,212,0.04);
    box-shadow: 0 0 0 3px rgba(6,182,212,0.1);
  }

  .auth-input::placeholder { color: rgba(216,225,245,0.28); }

  .auth-error {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 13px;
    margin-bottom: 14px;
    border: 1px solid rgba(239,68,68,0.32);
    border-radius: 8px;
    background: rgba(239,68,68,0.08);
    color: #fca5a5;
    font-size: 13px;
    animation: shakeIn 300ms var(--ease-out);
  }

  @keyframes shakeIn {
    0%  { transform: translateX(-6px); }
    40% { transform: translateX(5px); }
    70% { transform: translateX(-3px); }
    100%{ transform: translateX(0); }
  }

  .auth-submit {
    width: 100%;
    height: 48px;
    border: none;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--purple), var(--violet));
    color: var(--text);
    font-family: "Orbitron", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 1px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 12px 36px rgba(124,106,247,0.32);
    transition:
      transform   160ms ease-out,
      box-shadow  160ms ease-out,
      opacity     160ms ease-out;
  }

  @media (hover: hover) and (pointer: fine) {
    .auth-submit:hover:not(:disabled) {
      transform: translateY(-2px);
      box-shadow: 0 18px 48px rgba(124,106,247,0.42);
    }
  }

  .auth-submit:active:not(:disabled) { transform: scale(0.97); }
  .auth-submit:disabled { opacity: 0.5; cursor: not-allowed; }

  .auth-submit--loading { pointer-events: none; }

  .auth-spinner {
    width: 18px; height: 18px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 600ms linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  .auth-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 0 14px;
  }

  .auth-divider span {
    flex: 1;
    height: 1px;
    background: rgba(255,255,255,0.08);
  }

  .auth-divider small {
    color: var(--faint);
    font-size: 12px;
    white-space: nowrap;
    font-family: "Share Tech Mono", monospace;
  }

  .auth-switch {
    display: block;
    width: 100%;
    padding: 11px;
    border: 1px solid rgba(124,106,247,0.28);
    border-radius: 8px;
    background: rgba(124,106,247,0.06);
    color: var(--purple);
    text-align: center;
    text-decoration: none;
    font-size: 13px;
    transition: border-color 160ms ease, background 160ms ease, transform 160ms ease-out;
  }

  @media (hover: hover) and (pointer: fine) {
    .auth-switch:hover {
      border-color: rgba(124,106,247,0.6);
      background: rgba(124,106,247,0.12);
      transform: translateY(-1px);
    }
  }

  .auth-pricing-link {
    display: block;
    margin-top: 14px;
    color: var(--faint);
    text-align: center;
    font-size: 12px;
    font-family: "Share Tech Mono", monospace;
    text-decoration: none;
    transition: color 160ms ease;
  }

  .auth-pricing-link:hover { color: var(--cyan); }

  /* Floating decorative chips */
  .auth-float {
    position: fixed;
    padding: 10px 14px;
    border: 1px solid rgba(124,106,247,0.22);
    border-radius: 8px;
    background: rgba(9,10,27,0.72);
    backdrop-filter: blur(12px);
    font-family: "Share Tech Mono", monospace;
    font-size: 11px;
    color: var(--faint);
    pointer-events: none;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .auth-float strong {
    color: var(--cyan);
    font-size: 15px;
    font-family: "Orbitron", sans-serif;
  }

  .auth-float--1 {
    top: 18%;  left: 5%;
    animation: floatA 7s ease-in-out infinite;
  }
  .auth-float--2 {
    top: 62%;  left: 4%;
    animation: floatB 9s ease-in-out infinite;
  }
  .auth-float--3 {
    top: 22%; right: 5%;
    animation: floatA 8s ease-in-out infinite reverse;
  }

  @keyframes floatA {
    0%,100% { transform: translateY(0px) rotate(-0.5deg); }
    50%     { transform: translateY(-9px) rotate(0.5deg); }
  }
  @keyframes floatB {
    0%,100% { transform: translateY(0px) rotate(0.3deg); }
    50%     { transform: translateY(8px) rotate(-0.3deg); }
  }

  @media (max-width: 600px) {
    .auth-card { padding: 28px 22px 24px; }
    .auth-float { display: none; }
  }
`

// ── API Key reveal styles ──────────────────────────────────────────────────────
const styles: Record<string, React.CSSProperties> = {
  overlay: {
    minHeight: '100vh', display: 'grid', placeItems: 'center',
    padding: '24px', background: '#02020e',
    fontFamily: '"Inter", system-ui, sans-serif',
  },
  keyCard: {
    maxWidth: 520, width: '100%',
    padding: '40px 36px',
    border: '1px solid rgba(239,68,68,0.4)',
    borderRadius: 14,
    background: 'rgba(9,10,27,0.96)',
    boxShadow: '0 0 80px rgba(239,68,68,0.08)',
    textAlign: 'center' as const,
  },
  keyWarningIcon: {
    fontSize: 36, marginBottom: 14,
    color: '#f59e0b',
  },
  keyTitle: {
    margin: '0 0 10px',
    fontFamily: '"Orbitron", sans-serif',
    fontSize: 22, color: '#f8fbff',
  },
  keySubtitle: {
    margin: '0 0 24px',
    color: 'rgba(216,225,245,0.62)',
    fontSize: 14, lineHeight: 1.6,
  },
  keyBox: {
    padding: '16px 18px',
    border: '1px solid rgba(124,106,247,0.4)',
    borderRadius: 8,
    background: 'rgba(2,2,14,0.8)',
    marginBottom: 20,
    overflowX: 'auto' as const,
  },
  keyText: {
    fontFamily: '"Share Tech Mono", monospace',
    fontSize: 13, color: '#06b6d4',
    wordBreak: 'break-all' as const,
  },
  keyActions: {
    display: 'flex', gap: 10, justifyContent: 'center',
    marginBottom: 18,
  },
  copyBtn: {
    padding: '10px 20px',
    border: '1px solid rgba(124,106,247,0.4)',
    borderRadius: 7,
    background: 'rgba(124,106,247,0.1)',
    color: '#a78bfa',
    fontFamily: '"Orbitron", sans-serif',
    fontSize: 12, cursor: 'pointer',
    transition: 'background 160ms ease',
  },
  doneBtn: {
    padding: '10px 20px',
    border: 'none',
    borderRadius: 7,
    background: 'linear-gradient(135deg, #7c6af7, #a855f7)',
    color: '#fff',
    fontFamily: '"Orbitron", sans-serif',
    fontSize: 12, cursor: 'pointer',
    boxShadow: '0 8px 24px rgba(124,106,247,0.3)',
  },
  keyHint: {
    color: 'rgba(216,225,245,0.4)',
    fontSize: 12,
    fontFamily: '"Share Tech Mono", monospace',
    margin: 0,
  },
}
