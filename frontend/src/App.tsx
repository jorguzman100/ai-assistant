// Choose the active page and keep the authenticated session available to it
import { useEffect, useState } from 'react'
import Auth from './pages/Auth'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import HealthProfile from './pages/HealthProfile'
import History from './pages/History'
import Progress from './pages/Progress'
import PrivacyAndSettings from './pages/PrivacyAndSettings'
import Export from './pages/Export'
import { api, clearSession, getAccessTokenExpiry, refreshSession } from './lib/api'

// Restore a session once, then show the page that belongs to the signed-in user
export default function App() {
  const [session, setSession] = useState(null)
  const [page, setPage] = useState('onboarding')
  const [profileSection, setProfileSection] = useState('')
  const [sessionReady, setSessionReady] = useState(false)
  const [dataVersion, setDataVersion] = useState(0)

  // Tell every health page to reload values after one saved change
  function markDataChanged() {
    setDataVersion((version) => version + 1)
  }

  useEffect(() => {
    const accessToken = localStorage.getItem('wellnessai_access') || sessionStorage.getItem('wellnessai_access')
    const refreshToken = localStorage.getItem('wellnessai_refresh') || sessionStorage.getItem('wellnessai_refresh')
    if (!accessToken && !refreshToken) {
      setSessionReady(true)
      return
    }
    const accessTokenIsValid = accessToken && getAccessTokenExpiry() > Math.floor(Date.now() / 1000)

    let active = true
    let retryTimer
    async function restoreSession() {
      try {
        if (!accessTokenIsValid) {
          if (!refreshToken) {
            clearSession()
            setSessionReady(true)
            return
          }
          const refreshed = await refreshSession()
          if (!active) return
          if (refreshed) setSession(refreshed.user)
          else clearSession()
          setSessionReady(true)
          return
        }
        const user = await api('/api/auth/me')
        if (!active) return
        setSession(user)
        setSessionReady(true)
      } catch (error) {
        if (!active) return
        if (error.status === 403) {
          clearSession()
          setSession(null)
          setSessionReady(true)
          return
        }
        const savedRefreshToken = localStorage.getItem('wellnessai_refresh') || sessionStorage.getItem('wellnessai_refresh')
        if (!savedRefreshToken) {
          clearSession()
          setSessionReady(true)
          return
        }
        retryTimer = window.setTimeout(restoreSession, 60 * 1000)
      }
    }

    restoreSession()
    return () => {
      active = false
      window.clearTimeout(retryTimer)
    }
  }, [])

  // Return to sign-in only when the refresh token itself is rejected
  useEffect(() => {
    const expireSession = () => {
      clearSession()
      setSession(null)
      setSessionReady(true)
    }
    window.addEventListener('wellnessai:session-expired', expireSession)
    return () => window.removeEventListener('wellnessai:session-expired', expireSession)
  }, [])

  // Refresh the short-lived access token while a session stays active
  useEffect(() => {
    if (!session) return
    let timer
    let active = true
    const scheduleRefresh = (delay) => {
      timer = window.setTimeout(async () => {
        try {
          const nextSession = await refreshSession()
          if (!active || !nextSession) return
          setSession(nextSession.user)
        } catch {
          if (active) scheduleRefresh(60 * 1000)
        }
      }, delay)
    }
    scheduleRefresh(12 * 60 * 1000)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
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
  const authPath = window.location.pathname === '/verify' || window.location.pathname === '/reset'
  if (!session || authPath) return <Auth onAuthenticated={(user) => { setSession(user); setPage('onboarding') }} />
  if (page === 'dashboard' || page === 'progress' || page === 'health_profile' || page === 'history' || page === 'settings' || page === 'export') {
    return <div className="app-shell">
      <aside className="sidebar" id="sidebar">
        <div className="brand"><div className="brand-mark">W</div><div className="brand-name">WellnessAI</div></div>
        <nav className="nav">
          <div className="nav-group">Health</div>
          <a className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} onClick={() => setPage('dashboard')}><span className="ico">📊</span>Dashboard</a>
          <a className={`nav-item ${page === 'progress' ? 'active' : ''}`} onClick={() => setPage('progress')}><span className="ico">📈</span>Progress</a>
          <a className={`nav-item ${page === 'health_profile' ? 'active' : ''}`} onClick={() => { setProfileSection(''); setPage('health_profile') }}><span className="ico">🩺</span>Health Profile</a>
          <a className={`nav-item ${page === 'history' ? 'active' : ''}`} onClick={() => setPage('history')}><span className="ico">🕘</span>History</a>
          <div className="nav-group">Account</div>
          <a className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}><span className="ico">⚙️</span>Privacy &amp; Settings</a>
          <a className={`nav-item ${page === 'export' ? 'active' : ''}`} onClick={() => setPage('export')}><span className="ico">📥</span>Export Data</a>
        </nav>
        <div className="sidebar-footer">
          <div className="user-chip"><div className="avatar">{(session.display_name || session.email).split(' ').map((part) => part[0]).join('').toUpperCase()}</div><div><div>{session.display_name || 'Wellness user'}</div><div className="muted">{session.email}</div></div></div>
          <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button>
        </div>
      </aside>
      <div className="main" style={{ overflow: 'clip' }}>
        {page === 'dashboard' ? <Dashboard user={session} dataVersion={dataVersion} onDataChanged={markDataChanged} onNavigate={(nextPage, section) => { setProfileSection(section || ''); setPage(nextPage) }} />
          : page === 'progress' ? <Progress dataVersion={dataVersion} />
            : page === 'history' ? <History dataVersion={dataVersion} onNavigate={setPage} />
              : page === 'settings' ? <PrivacyAndSettings user={session} onDataChanged={markDataChanged} onUserUpdated={setSession} onAccountDeleted={() => { clearSession(); setSession(null); setPage('onboarding') }} />
                : page === 'export' ? <Export user={session} />
                  : <HealthProfile user={session} onDataChanged={markDataChanged} profileSection={profileSection} onNavigate={(nextPage) => { setProfileSection(''); setPage(nextPage) }} />}
        <footer className="footer"><span>WellnessAI · <code>schema.dbml</code></span><span /></footer>
      </div>
      <style>{'@media (max-width: 900px) { #sidebar.open { transform: translateX(0); } }'}</style>
    </div>
  }
  return <Onboarding onComplete={() => setPage('dashboard')} onSignOut={signOut} />
}
