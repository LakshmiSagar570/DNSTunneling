import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { AuthPage } from './Auth.tsx'
import { PricingPage } from './Pricing.tsx'
import { SettingsPage } from './Settings.tsx'
import { AuthGuard } from './AuthGuard.tsx'
import HomePage from './Home.tsx'
import {
  VerifyEmailPage,
  ResendVerificationPage,
  ForgotPasswordPage,
  ResetPasswordPage,
} from './EmailAuth.tsx'
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login"    element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/pricing"  element={<PricingPage />} />
        <Route path="/settings" element={<AuthGuard><SettingsPage /></AuthGuard>} />
        <Route path="/"         element={<HomePage />} />
        <Route path="/*"        element={<AuthGuard><App /></AuthGuard>} />        <Route path="/verify-email"          element={<VerifyEmailPage />} />
        <Route path="/resend-verification"   element={<ResendVerificationPage />} />
        <Route path="/forgot-password"       element={<ForgotPasswordPage />} />
        <Route path="/reset-password"        element={<ResetPasswordPage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)