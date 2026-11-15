// Show the prototype-matched auth screens and call the Slice 1 API
import { useEffect, useState } from 'react'
import { api, baseUrl, clearSession, saveSession } from './lib/api'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Score passwords for the prototype's four-part strength meter
function passwordScore(value) {
  let score = 0
  if (value.length >= 8) score += 1
  if (value.length >= 12) score += 1
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1
  if (/\d/.test(value)) score += 1
  if (/[^A-Za-z0-9]/.test(value)) score += 1
  return Math.min(4, score)
}

// Render the four visible password-meter segments
function PasswordMeter({ value, id }) {
  const score = passwordScore(value)
  return <div className="pw-meter" id={id}>{[0, 1, 2, 3].map((index) => <span key={index} className={index < score ? `on-${score}` : ''} />)}</div>
}

// Keep input, error text, and spacing aligned with the original auth card
function Field({ label, id, type = 'text', value, onChange, placeholder, autoComplete, error, inputMode, maxLength }) {
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input id={id} type={type} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} />
    {error && <div className="form-error">{error}</div>}
  </div>
}

// Mount the auth form, preserve the prototype's class names, and handle one auth action
export default function App() {
  const params = new URLSearchParams(window.location.search)
  const page = window.location.pathname
  const [mode, setMode] = useState(page === '/verify' ? 'verify' : page === '/reset' ? 'reset' : 'login')
  const [values, setValues] = useState({ name: '', email: 'ana.rivera@example.com', password: 'demo-password', confirm: '', totp: '', remember: true, enableTotp: false })
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(params.get('oauth_error') || '')
  const [messageType, setMessageType] = useState('danger')
  const [busy, setBusy] = useState(false)
  const [totpRequired, setTotpRequired] = useState(false)
  const [session, setSession] = useState(null)
  const [emailToVerify, setEmailToVerify] = useState('')
  const [emailDelivery, setEmailDelivery] = useState('')
  const [totpSetup, setTotpSetup] = useState(null)
  const [totpChallenge, setTotpChallenge] = useState('')
  const [resetToken, setResetToken] = useState(params.get('token') || '')
  const [verificationLink, setVerificationLink] = useState('')
  const [resetLink, setResetLink] = useState('')
  const verificationToken = params.get('token') || ''

  // Finish OAuth after the provider redirects back with a short-lived exchange token
  useEffect(() => {
    const exchangeToken = params.get('oauth_token')
    if (!exchangeToken) return
    api('/api/auth/oauth/exchange', { method: 'POST', body: JSON.stringify({ token: exchangeToken }) })
      .then((data) => {
        if (data.totp_required) {
          setTotpChallenge(data.challenge_token)
          setValues((current) => ({ ...current, email: data.user.email, totp: '' }))
          setMode('totpLogin')
          window.history.replaceState({}, '', '/')
        } else {
          finishLogin(data)
        }
      })
      .catch((error) => { setMessage(error.message); window.history.replaceState({}, '', '/') })
  }, [])

  // Complete email verification and continue to optional TOTP enrollment if selected
  useEffect(() => {
    if (page !== '/verify' || !verificationToken) return
    setBusy(true)
    api('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token: verificationToken }) })
      .then((data) => {
        if (data.totp_setup_required) {
          setTotpSetup(data)
          setMode('totpSetup')
        } else {
          saveSession(data)
          setSession(data.user)
          window.history.replaceState({}, '', '/')
        }
      })
      .catch((error) => setMessage(error.message))
      .finally(() => setBusy(false))
  }, [])

  // Restore the signed-in user after a page reload and rotate the token if needed
  useEffect(() => {
    if (!localStorage.getItem('wellnessai_access') && !sessionStorage.getItem('wellnessai_access')) return
    api('/api/auth/me')
      .then((user) => setSession(user))
      .catch(() => clearSession())
  }, [])

  // Rotate the refresh token before the short-lived access token expires
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(async () => {
      const refreshToken = localStorage.getItem('wellnessai_refresh') || sessionStorage.getItem('wellnessai_refresh')
      if (!refreshToken) return
      try {
        const nextSession = await api('/api/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) })
        saveSession(nextSession, localStorage.getItem('wellnessai_remember') === 'true')
        setSession(nextSession.user)
      } catch {
        clearSession()
        setSession(null)
      }
    }, 12 * 60 * 1000)
    return () => window.clearTimeout(timer)
  }, [session])

  // Keep form state local and clear a field's previous validation error as it changes
  function update(name, value) {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: '' }))
  }

  // Save an API session then show the existing Slice 0 landing placeholder
  function finishLogin(data) {
    saveSession(data, values.remember)
    setSession(data.user)
    window.history.replaceState({}, '', '/')
  }

  // Validate fields in the browser and show API errors inside the auth form
  async function submit(event, action) {
    event.preventDefault()
    setMessage('')
    setMessageType('danger')
    const nextErrors = {}
    if (action === 'login' || action === 'forgot') {
      if (!emailPattern.test(values.email.trim())) nextErrors.email = 'Enter a valid email address.'
    }
    if (action === 'login' && !values.password) nextErrors.password = 'Password is required.'
    if (action === 'register') {
      if (!values.name.trim()) nextErrors.name = 'Tell us how to address you.'
      if (!emailPattern.test(values.email.trim())) nextErrors.email = 'Enter a valid email address.'
      if (values.password.length < 8) nextErrors.password = 'Password must be at least 8 characters.'
      else if (passwordScore(values.password) < 2) nextErrors.password = 'Please choose a stronger password.'
      if (values.password !== values.confirm) nextErrors.confirm = 'Passwords do not match.'
    }
    if (action === 'reset') {
      if (values.password.length < 8) nextErrors.password = 'Password must be at least 8 characters.'
      else if (passwordScore(values.password) < 2) nextErrors.password = 'Please choose a stronger password.'
      if (values.password !== values.confirm) nextErrors.confirm = 'Passwords do not match.'
    }
    if (action === 'login' && values.totp && !/^\d{6}$/.test(values.totp)) nextErrors.totp = 'Enter the 6-digit code from your authenticator.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setBusy(true)
    try {
      if (action === 'login') {
        finishLogin(await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: values.email.trim(), password: values.password, totp_code: values.totp || null }) }))
      } else if (action === 'register') {
        const result = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ display_name: values.name.trim(), email: values.email.trim(), password: values.password, totp_enabled: values.enableTotp }) })
        setEmailToVerify(result.email)
        setEmailDelivery(result.delivery)
        setVerificationLink(result.verification_link || '')
        setMessage(result.message)
        setMode('verify')
      } else if (action === 'forgot') {
        const result = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: values.email.trim() }) })
        setEmailDelivery(result.delivery || '')
        setResetLink(result.reset_link || '')
        setMessage(result.message)
      } else {
        const result = await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: resetToken, password: values.password }) })
        setMessage(result.message)
        setMessageType('success')
        setValues((current) => ({ ...current, password: '', confirm: '' }))
        setResetToken('')
        setMode('login')
      }
    } catch (error) {
      if (action === 'login' && error.message.includes('6-digit code')) setTotpRequired(true)
      setMessage(error.message)
      setMessageType('danger')
    } finally {
      setBusy(false)
    }
  }

  // Request a fresh email verification token for the pending account
  async function resendVerification() {
    setBusy(true)
    try {
      const result = await api('/api/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email: emailToVerify || values.email.trim() }) })
      setEmailDelivery(result.delivery || '')
      setVerificationLink(result.verification_link || '')
      setMessage(result.message)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Start the real provider redirect and let the backend handle its callback
  async function startOAuth(provider) {
    window.location.assign(`${baseUrl}/api/auth/oauth/${provider}/start`)
  }

  // Confirm the authenticator code before switching TOTP on
  async function confirmTotp(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const data = await api('/api/auth/totp/confirm', { method: 'POST', body: JSON.stringify({ setup_token: totpSetup.setup_token, code: values.totp }) })
      finishLogin(data)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Skip optional TOTP setup and remove the unused secret
  async function skipTotp() {
    setBusy(true)
    try {
      const data = await api('/api/auth/totp/skip', { method: 'POST', body: JSON.stringify({ token: totpSetup.setup_token }) })
      finishLogin(data)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Confirm the second factor after Google or GitHub sign-in
  async function confirmTotpLogin(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const data = await api('/api/auth/totp/login', { method: 'POST', body: JSON.stringify({ challenge_token: totpChallenge, code: values.totp }) })
      finishLogin(data)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Revoke the refresh session and return to the sign-in screen
  async function signOut() {
    const refreshToken = localStorage.getItem('wellnessai_refresh') || sessionStorage.getItem('wellnessai_refresh')
    if (refreshToken) await api('/api/auth/logout', { method: 'POST', body: JSON.stringify({ token: refreshToken }) }).catch(() => undefined)
    clearSession()
    setSession(null)
    setMode('login')
  }

  if (session) return <main className="app-shell" style={{ minHeight: '100vh', padding: 40 }}>
    <div className="brand"><div className="brand-mark">W</div><div className="brand-name">WellnessAI</div></div>
    <section className="surface" style={{ maxWidth: 640, margin: '80px auto', padding: 32 }}>
      <h1>Welcome, {session.display_name || session.email}</h1>
      <p>Your account is verified and signed in.</p>
      <button className="btn btn-ghost" onClick={signOut}>Sign out</button>
    </section>
  </main>

  const oauthButtons = <>
    <div className="divider">or continue with</div>
    <div className="oauth-row">
      <button className="btn btn-ghost" type="button" onClick={() => startOAuth('google')}>Google</button>
      <button className="btn btn-ghost" type="button" onClick={() => startOAuth('github')}>GitHub</button>
    </div>
  </>

  return <div className="auth-shell">
    <div className="auth-bg" />
    <main className="auth-container">
      <div className="auth-brand">
        <div className="brand-mark lg">W</div>
        <div className="brand-name lg">WellnessAI</div>
        <div className="auth-tagline">Wellness intelligence, personalized.</div>
      </div>
      <div className="auth-card-wrap">
        {mode === 'login' && <div className="auth-card">
          <h1 className="auth-title">Welcome back</h1>
          <p className="auth-sub">Sign in to view your health insights.</p>
          {message && <div className={`auth-banner ${messageType}`}><span className="ab-ico">{messageType === 'success' ? '✓' : '⚠'}</span><div>{message}</div></div>}
          <form id="login-form" onSubmit={(event) => submit(event, 'login')} noValidate>
            <Field label="Email" id="li-email" type="email" value={values.email} onChange={(event) => update('email', event.target.value)} autoComplete="email" error={errors.email} />
            <Field label="Password" id="li-password" type="password" value={values.password} onChange={(event) => update('password', event.target.value)} autoComplete="current-password" error={errors.password} />
            {totpRequired && <div className="field" id="li-totp-wrap">
              <label htmlFor="li-totp">Two-factor code</label>
              <input id="li-totp" value={values.totp} onChange={(event) => update('totp', event.target.value)} inputMode="numeric" maxLength={6} placeholder="6-digit code" autoComplete="one-time-code" />
              {errors.totp && <div className="form-error">{errors.totp}</div>}
              <div className="field-meta"><span>Enter the code from your authenticator app.</span></div>
            </div>}
            <div className="flex between center mb-16" style={{ gap: 8 }}>
              <label className="checkbox-row"><input type="checkbox" checked={values.remember} onChange={(event) => update('remember', event.target.checked)} /> Remember me</label>
              <a onClick={() => { setMessage(''); setMode('forgot') }} style={{ color: 'var(--primary)', fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>Forgot password?</a>
            </div>
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          {oauthButtons}
          <div className="auth-switch">No account? <a onClick={() => { setMessage(''); setMode('register') }}>Create one</a></div>
        </div>}

        {mode === 'register' && <div className="auth-card">
          <h1 className="auth-title">Create your account</h1>
          <p className="auth-sub">We'll email you a verification link before you can access your dashboard.</p>
          {message && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{message}</div></div>}
          <form id="register-form" onSubmit={(event) => submit(event, 'register')} noValidate>
            <Field label="Display name" id="reg-name" value={values.name} onChange={(event) => update('name', event.target.value)} placeholder="Alex Rivera" autoComplete="name" error={errors.name} />
            <Field label="Email" id="reg-email" type="email" value={values.email} onChange={(event) => update('email', event.target.value)} placeholder="you@example.com" autoComplete="email" error={errors.email} />
            <div className="field">
              <label htmlFor="reg-password">Password</label>
              <input id="reg-password" type="password" value={values.password} onChange={(event) => update('password', event.target.value)} placeholder="At least 8 characters" autoComplete="new-password" />
              <PasswordMeter value={values.password} id="reg-pw-meter" />
              <div className="field-meta"><span>{values.password.length === 0 ? 'Use 8+ characters with a mix of letters, numbers and symbols.' : passwordScore(values.password) < 2 ? 'Too weak — add more characters or symbols.' : passwordScore(values.password) < 4 ? 'Good, but can be stronger.' : 'Strong password.'}</span></div>
              {errors.password && <div className="form-error">{errors.password}</div>}
            </div>
            <Field label="Confirm password" id="reg-password2" type="password" value={values.confirm} onChange={(event) => update('confirm', event.target.value)} autoComplete="new-password" error={errors.confirm} />
            <label className="checkbox-row mb-16" style={{ alignItems: 'flex-start', lineHeight: 1.5 }}>
              <input type="checkbox" checked={values.enableTotp} onChange={(event) => update('enableTotp', event.target.checked)} />
              <span>Enable two-factor authentication (recommended). You'll set up a TOTP authenticator after verification.</span>
            </label>
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          </form>
          <div className="divider">or sign up with</div>
          <div className="oauth-row">
            <button className="btn btn-ghost" type="button" onClick={() => startOAuth('google')}>Google</button>
            <button className="btn btn-ghost" type="button" onClick={() => startOAuth('github')}>GitHub</button>
          </div>
          <div className="auth-switch">Have an account? <a onClick={() => { setMessage(''); setMode('login') }}>Sign in</a></div>
        </div>}

        {mode === 'forgot' && <div className="auth-card">
          <h1 className="auth-title">Reset your password</h1>
          <p className="auth-sub">We'll send a reset link to your email. It expires in 30 minutes.</p>
          {message && <div className="auth-banner success"><span className="ab-ico">✉️</span><div>{message}{emailDelivery === 'preview' && <div>No email was sent. This is a local preview link.</div>}{resetLink && <div><a className="btn btn-ghost btn-sm mt-8" href={resetLink}>Open reset link</a></div>}</div></div>}
          <form id="forgot-form" onSubmit={(event) => submit(event, 'forgot')} noValidate>
            <Field label="Email" id="fg-email" type="email" value={values.email} onChange={(event) => update('email', event.target.value)} placeholder="you@example.com" autoComplete="email" error={errors.email} />
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>Send reset link</button>
          </form>
          <div className="auth-switch"><a onClick={() => { setMessage(''); setMode('login') }}>← Back to sign in</a></div>
        </div>}

        {mode === 'reset' && <div className="auth-card">
          <h1 className="auth-title">Set a new password</h1>
          <p className="auth-sub">Your reset link is valid for 30 minutes.</p>
          {message && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{message}</div></div>}
          <form id="reset-form" onSubmit={(event) => submit(event, 'reset')} noValidate>
            <div className="field">
              <label htmlFor="rs-password">New password</label>
              <input id="rs-password" type="password" value={values.password} onChange={(event) => update('password', event.target.value)} autoComplete="new-password" />
              <PasswordMeter value={values.password} id="rs-pw-meter" />
              {errors.password && <div className="form-error">{errors.password}</div>}
            </div>
            <Field label="Confirm new password" id="rs-password2" type="password" value={values.confirm} onChange={(event) => update('confirm', event.target.value)} autoComplete="new-password" error={errors.confirm} />
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>Update password</button>
          </form>
          <div className="auth-switch"><a onClick={() => setMode('login')}>← Back to sign in</a></div>
        </div>}

        {mode === 'verify' && <div className="auth-card">
          <h1 className="auth-title">Verify your email</h1>
          <p className="auth-sub">{emailDelivery === 'preview' ? <>Local email preview for <strong>{emailToVerify || values.email}</strong>.</> : <>Check your inbox for a verification link to <strong>{emailToVerify || values.email}</strong>.</>}</p>
          <div className="auth-banner info"><span className="ab-ico">✉️</span><div>{emailDelivery === 'preview' ? 'No email was sent in local preview mode. Open the link below to verify your account.' : 'Didn\'t get it? Check spam, or resend below. You cannot access your dashboard until the email is verified.'}</div></div>
          {message && <div className="auth-mock-token">{message}</div>}
          {verificationLink && <button className="btn btn-primary btn-block btn-lg mt-16" type="button" onClick={() => window.location.assign(verificationLink)}>Open verification link</button>}
          <button className="btn btn-ghost btn-block mt-8" type="button" onClick={resendVerification} disabled={busy}>Resend verification email</button>
          <div className="auth-switch"><a onClick={() => { setMessage(''); setMode('login') }}>← Back to sign in</a></div>
        </div>}

        {mode === 'totpSetup' && <div className="auth-card">
          <h1 className="auth-title">Set up two-factor</h1>
          <p className="auth-sub">Add this account to an authenticator app, then enter its current 6-digit code to finish setup.</p>
          {message && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{message}</div></div>}
          <div className="auth-mock-token">
            <div>Manual setup key</div>
            <code>{totpSetup?.secret}</code>
            <div><a href={totpSetup?.otpauth_uri}>Open in authenticator app</a></div>
          </div>
          <form id="totp-form" onSubmit={confirmTotp} noValidate>
            <Field label="6-digit code" id="totp-code" value={values.totp} onChange={(event) => update('totp', event.target.value)} placeholder="123456" inputMode="numeric" maxLength={6} error={errors.totp} autoComplete="one-time-code" />
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>{busy ? 'Checking code…' : 'Confirm and continue'}</button>
          </form>
          <div className="auth-switch"><a onClick={skipTotp}>I'll set it up later (skip)</a></div>
        </div>}

        {mode === 'totpLogin' && <div className="auth-card">
          <h1 className="auth-title">Two-factor verification</h1>
          <p className="auth-sub">Enter the current code from your authenticator app for {values.email}.</p>
          {message && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{message}</div></div>}
          <form id="totp-login-form" onSubmit={confirmTotpLogin} noValidate>
            <Field label="Two-factor code" id="oauth-totp-code" value={values.totp} onChange={(event) => update('totp', event.target.value)} placeholder="6-digit code" inputMode="numeric" maxLength={6} autoComplete="one-time-code" error={errors.totp} />
            <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>Verify and continue</button>
          </form>
          <div className="auth-switch"><a onClick={() => { setMode('login'); setMessage('') }}>← Back to sign in</a></div>
        </div>}
      </div>
    </main>
  </div>
}
