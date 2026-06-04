import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

export function PricingPage() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setTimeout(() => setMounted(true), 60) }, [])

  return (
    <>
      <style>{pricingStyles}</style>
      <div className="pricing-shell">
        <div className="pricing-bg-grid" />
        <div className="pricing-bg-glow" />

        {/* Nav */}
        <nav className="pricing-nav">
          <Link to="/login" className="pricing-brand">
            DNS<em>SENTINEL</em>
          </Link>
          <Link to="/login" className="pricing-nav-cta">Sign in</Link>
        </nav>

        <main className={`pricing-main ${mounted ? 'pricing-main--in' : ''}`}>
          <div className="pricing-eyebrow">Simple, transparent pricing</div>
          <h1 className="pricing-h1">
            Security that<br />
            <span>scales with you</span>
          </h1>
          <p className="pricing-sub">
            Deploy on your infrastructure in minutes. No hidden fees.
          </p>

          <div className="pricing-cards">

            {/* Free */}
            <div className="pricing-card pricing-card--free">
              <div className="pricing-tier">Free</div>
              <div className="pricing-price">
                <strong>$0</strong>
                <span>/ month</span>
              </div>
              <p className="pricing-desc">
                Full ML pipeline. Perfect for a single server or personal lab.
              </p>
              <ul className="pricing-features">
                {[
                  '1 agent installation',
                  'Up to 10,000 queries/day',
                  'Real-time tunnel detection',
                  'SHAP explainability',
                  'IP state machine',
                  '7-day event history',
                  'Community support',
                ].map(f => (
                  <li key={f}>
                    <span className="feat-check feat-check--free">✓</span> {f}
                  </li>
                ))}
              </ul>
              <Link to="/register" className="pricing-btn pricing-btn--ghost">
                Get started free
              </Link>
            </div>

            {/* Pro */}
            <div className="pricing-card pricing-card--pro">
              <div className="pricing-badge">Most popular</div>
              <div className="pricing-tier">Pro</div>
              <div className="pricing-price">
                <strong>$29</strong>
                <span>/ month</span>
              </div>
              <p className="pricing-desc">
                For teams and organisations that need multi-server coverage and SLAs.
              </p>
              <ul className="pricing-features">
                {[
                  'Unlimited agent installations',
                  'Unlimited queries/day',
                  'Everything in Free',
                  'Multi-server dashboard',
                  'Alert webhooks (Slack, PagerDuty)',
                  '90-day event history',
                  'PCAP export',
                  'Priority email support',
                  'Uptime SLA 99.9%',
                ].map(f => (
                  <li key={f}>
                    <span className="feat-check feat-check--pro">✓</span> {f}
                  </li>
                ))}
              </ul>
              <Link to="/register" className="pricing-btn pricing-btn--primary">
                Start Pro trial — 14 days free
              </Link>
            </div>

          </div>

          {/* Comparison table */}
          <div className="pricing-compare">
            <h2 className="pricing-compare-title">Full comparison</h2>
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Free</th>
                  <th>Pro</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Agent installs',        '1',          'Unlimited'],
                  ['Queries per day',       '10,000',     'Unlimited'],
                  ['Event history',         '7 days',     '90 days'],
                  ['SHAP explainability',   '✓',          '✓'],
                  ['IP state machine',      '✓',          '✓'],
                  ['PCAP export',           '—',          '✓'],
                  ['Webhook alerts',        '—',          '✓'],
                  ['API rate limit',        '200 rpm',    'Unlimited'],
                  ['Support',               'Community',  'Priority'],
                  ['SLA',                   '—',          '99.9%'],
                ].map(([feat, free, pro]) => (
                  <tr key={feat}>
                    <td>{feat}</td>
                    <td style={{ color: free === '—' ? 'rgba(216,225,245,0.22)' : 'rgba(216,225,245,0.7)' }}>{free}</td>
                    <td style={{ color: pro === '—' ? 'rgba(216,225,245,0.22)' : '#06b6d4' }}>{pro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="pricing-footer-note">
            Need enterprise volume, on-prem deployment, or custom SLAs?{' '}
            <a href="mailto:security@dnssentinel.io" style={{ color: 'var(--cyan)', textDecoration: 'none' }}>
              Contact us
            </a>
          </p>
        </main>
      </div>
    </>
  )
}

const pricingStyles = `
  @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Orbitron:wght@500;700;800&family=Share+Tech+Mono&display=swap");

  *, *::before, *::after { box-sizing: border-box; }

  :root {
    --void:   #02020e;
    --purple: #7c6af7;
    --cyan:   #06b6d4;
    --violet: #a855f7;
    --text:   #f8fbff;
    --muted:  rgba(216,225,245,0.62);
    --faint:  rgba(216,225,245,0.32);
    --stroke: rgba(124,106,247,0.22);
    --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  }

  html, body {
    margin: 0; padding: 0;
    background: var(--void);
    font-family: "Inter", system-ui, sans-serif;
    color: var(--text);
  }

  .pricing-shell {
    min-height: 100vh;
    position: relative;
    overflow-x: hidden;
  }

  .pricing-bg-grid {
    position: fixed; inset: 0;
    background:
      linear-gradient(rgba(124,106,247,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(6,182,212,0.03) 1px, transparent 1px);
    background-size: 80px 80px;
    pointer-events: none;
    mask-image: linear-gradient(to bottom, transparent, black 18%, black 80%, transparent);
  }

  .pricing-bg-glow {
    position: fixed;
    top: -20%;  left: 50%;
    transform: translateX(-50%);
    width: 900px; height: 500px;
    background: radial-gradient(ellipse, rgba(124,106,247,0.12) 0%, transparent 70%);
    pointer-events: none;
  }

  .pricing-nav {
    position: sticky; top: 0; z-index: 50;
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 32px;
    height: 62px;
    border-bottom: 1px solid var(--stroke);
    background: rgba(2,2,14,0.82);
    backdrop-filter: blur(18px);
  }

  .pricing-brand {
    font-family: "Orbitron", sans-serif;
    font-weight: 800; font-size: 15px;
    color: var(--text); text-decoration: none;
    letter-spacing: 1px;
  }
  .pricing-brand em { font-style: normal; color: var(--cyan); }

  .pricing-nav-cta {
    padding: 8px 18px;
    border: 1px solid var(--stroke);
    border-radius: 7px;
    background: rgba(124,106,247,0.08);
    color: var(--purple);
    text-decoration: none;
    font-size: 13px;
    transition: border-color 160ms ease, background 160ms ease;
  }

  @media (hover: hover) and (pointer: fine) {
    .pricing-nav-cta:hover {
      border-color: rgba(124,106,247,0.6);
      background: rgba(124,106,247,0.14);
    }
  }

  .pricing-main {
    max-width: 1100px;
    margin: 0 auto;
    padding: 72px 28px 80px;
    text-align: center;
    opacity: 0;
    transform: translateY(16px);
    transition: opacity 500ms var(--ease-out), transform 500ms var(--ease-out);
  }

  .pricing-main--in {
    opacity: 1; transform: translateY(0);
  }

  .pricing-eyebrow {
    font-family: "Share Tech Mono", monospace;
    font-size: 12px; color: var(--cyan);
    letter-spacing: 2px; margin-bottom: 18px;
    text-transform: uppercase;
  }

  .pricing-h1 {
    margin: 0 0 18px;
    font-family: "Orbitron", sans-serif;
    font-size: clamp(36px, 6vw, 68px);
    font-weight: 800; line-height: 1.1;
    color: var(--text);
  }

  .pricing-h1 span {
    background: linear-gradient(90deg, var(--purple), var(--cyan));
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  .pricing-sub {
    margin: 0 0 56px;
    color: var(--muted); font-size: 16px; line-height: 1.6;
    max-width: 480px; margin-left: auto; margin-right: auto;
  }

  .pricing-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 20px;
    max-width: 760px;
    margin: 0 auto 72px;
    text-align: left;
  }

  .pricing-card {
    position: relative;
    padding: 36px 32px;
    border-radius: 14px;
    border: 1px solid var(--stroke);
    background: rgba(9,10,27,0.8);
    backdrop-filter: blur(16px);
    transition: transform 300ms var(--ease-out), box-shadow 300ms var(--ease-out);
  }

  @media (hover: hover) and (pointer: fine) {
    .pricing-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 24px 64px rgba(0,0,0,0.4);
    }
  }

  .pricing-card--pro {
    border-color: rgba(124,106,247,0.5);
    background: linear-gradient(160deg, rgba(124,106,247,0.1) 0%, rgba(9,10,27,0.9) 100%);
    box-shadow: 0 0 80px rgba(124,106,247,0.1), 0 0 0 1px rgba(124,106,247,0.12);
  }

  .pricing-badge {
    display: inline-block;
    padding: 4px 11px;
    margin-bottom: 16px;
    border-radius: 20px;
    background: linear-gradient(90deg, var(--purple), var(--violet));
    font-size: 11px;
    font-family: "Orbitron", sans-serif;
    font-weight: 600;
    color: #fff;
    letter-spacing: 0.5px;
  }

  .pricing-tier {
    font-family: "Orbitron", sans-serif;
    font-size: 14px; font-weight: 700;
    color: var(--faint);
    margin-bottom: 10px;
    letter-spacing: 2px;
    text-transform: uppercase;
  }

  .pricing-price {
    display: flex; align-items: baseline; gap: 6px;
    margin-bottom: 14px;
  }

  .pricing-price strong {
    font-family: "Orbitron", sans-serif;
    font-size: 52px; font-weight: 800;
    color: var(--text); line-height: 1;
  }

  .pricing-price span {
    color: var(--faint);
    font-size: 14px;
    font-family: "Share Tech Mono", monospace;
  }

  .pricing-desc {
    margin: 0 0 24px;
    color: var(--muted); font-size: 14px; line-height: 1.6;
    min-height: 48px;
  }

  .pricing-features {
    list-style: none; margin: 0 0 28px; padding: 0;
    display: flex; flex-direction: column; gap: 10px;
  }

  .pricing-features li {
    font-size: 14px; color: var(--muted);
    display: flex; align-items: center; gap: 10px;
  }

  .feat-check {
    flex-shrink: 0;
    width: 18px; height: 18px;
    border-radius: 50%;
    display: grid; place-items: center;
    font-size: 10px; font-weight: 700;
  }

  .feat-check--free {
    background: rgba(6,182,212,0.12);
    border: 1px solid rgba(6,182,212,0.3);
    color: var(--cyan);
  }

  .feat-check--pro {
    background: rgba(124,106,247,0.14);
    border: 1px solid rgba(124,106,247,0.4);
    color: var(--purple);
  }

  .pricing-btn {
    display: block; width: 100%;
    padding: 13px;
    border-radius: 8px;
    text-align: center; text-decoration: none;
    font-family: "Orbitron", sans-serif;
    font-size: 12px; font-weight: 600;
    letter-spacing: 0.5px;
    transition: transform 160ms ease-out, box-shadow 160ms ease-out, background 160ms ease;
  }

  .pricing-btn--ghost {
    border: 1px solid var(--stroke);
    background: rgba(255,255,255,0.04);
    color: var(--text);
  }

  .pricing-btn--primary {
    border: none;
    background: linear-gradient(135deg, var(--purple), var(--violet));
    color: #fff;
    box-shadow: 0 10px 30px rgba(124,106,247,0.3);
  }

  @media (hover: hover) and (pointer: fine) {
    .pricing-btn:hover { transform: translateY(-2px); }
    .pricing-btn--primary:hover { box-shadow: 0 14px 38px rgba(124,106,247,0.44); }
  }

  .pricing-compare {
    max-width: 700px; margin: 0 auto 48px;
    text-align: left;
  }

  .pricing-compare-title {
    font-family: "Orbitron", sans-serif;
    font-size: 18px; margin: 0 0 20px;
    color: var(--text); text-align: center;
  }

  .compare-table {
    width: 100%; border-collapse: collapse;
    font-size: 14px;
  }

  .compare-table th, .compare-table td {
    padding: 13px 16px;
    border-bottom: 1px solid rgba(255,255,255,0.055);
    vertical-align: middle;
  }

  .compare-table th {
    font-family: "Share Tech Mono", monospace;
    font-size: 12px; font-weight: 400;
    color: var(--faint); letter-spacing: 0.5px;
    background: rgba(255,255,255,0.02);
  }

  .compare-table th:not(:first-child),
  .compare-table td:not(:first-child) {
    text-align: center;
  }

  .compare-table tr:hover td {
    background: rgba(124,106,247,0.04);
  }

  .pricing-footer-note {
    color: var(--faint); font-size: 14px;
    margin: 0;
  }

  @media (max-width: 640px) {
    .pricing-main { padding: 48px 18px 60px; }
    .pricing-cards { grid-template-columns: 1fr; }
  }
`