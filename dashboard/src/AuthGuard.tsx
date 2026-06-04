import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true)
  const navigate = useNavigate()

  useEffect(() => {
    fetch(`${API_BASE}/auth/me`, { credentials: 'include' })
      .then(r => {
        if (r.status === 401) navigate('/login', { replace: true })
        else setChecking(false)
      })
      .catch(() => navigate('/login', { replace: true }))
  }, [navigate])

  if (checking) return (
    <div style={{
      minHeight: '100vh', display: 'grid', placeItems: 'center',
      background: '#02020e', fontFamily: '"Orbitron", sans-serif',
      color: 'rgba(124,106,247,0.8)', fontSize: 13, letterSpacing: 2,
    }}>
      AUTHENTICATING...
    </div>
  )

  return <>{children}</>
}