import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { AuthPage } from './Auth.tsx'
import { PricingPage } from './Pricing.tsx'
import { AuthGuard } from './AuthGuard.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login"   element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/pricing"  element={<PricingPage />} />
        <Route path="/*"        element={<AuthGuard><App /></AuthGuard>} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)