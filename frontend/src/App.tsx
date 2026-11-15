// Choose the active page and keep the authenticated session available to it
import { useEffect, useState } from 'react'
import Auth from './Auth'
import Onboarding from './Onboarding'
import Dashboard from './Dashboard'
import { api, clearSession, saveSession } from './lib/api'

// Restore a session once, then show the page that belongs to the signed-in user
export default function App() {
  const [session, setSession] = useState(null)
  const [page, setPage] = useState('onboarding')
  const [sessionReady, setSessionReady] = useState(false)

  useEffect(() => {
    const accessToken = localStorage.getItem('wellnessai_access') || sessionStorage.getItem('wellnessai_access')
    if (!accessToken) {
      setSessionReady(true)
      return
    }
    api('/api/auth/me')
      .then(setSession)
      .catch(() => clearSession())
      .finally(() => setSessionReady(true))
  }, [])

  // Refresh the short-lived access token while a session stays active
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

  // Revoke the refresh token before returning to the authentication page
  async function signOut() {
    const refreshToken = localStorage.getItem('wellnessai_refresh') || sessionStorage.getItem('wellnessai_refresh')
    try {
      if (refreshToken) await api('/api/auth/logout', { method: 'POST', body: JSON.stringify({ token: refreshToken }) })
    } finally {
      clearSession()
      setSession(null)
      setPage('onboarding')
    }
  }

  if (!sessionReady) return null
  if (!session) return <Auth onAuthenticated={(user) => { setSession(user); setPage('onboarding') }} />
  if (page === 'dashboard') return <Dashboard user={session} onSignOut={signOut} />
  return <Onboarding onComplete={() => setPage('dashboard')} onSignOut={signOut} />
}
