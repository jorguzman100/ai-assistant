// Choose the active page and keep the authenticated session available to it
import { useEffect, useState } from 'react'
import Auth from './pages/Auth'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import HealthProfile from './pages/HealthProfile'
import History from './pages/History'
import Progress from './pages/Progress'
import PrivacyAndSettings from './pages/PrivacyAndSettings'
import { api, clearSession, saveSession } from './lib/api'

// Restore a session once, then show the page that belongs to the signed-in user
export default function App() {
  const [session, setSession] = useState(null)
  const [page, setPage] = useState('onboarding')
  const [profileSection, setProfileSection] = useState('')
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
  const authPath = window.location.pathname === '/verify' || window.location.pathname === '/reset'
  if (!session || authPath) return <Auth onAuthenticated={(user) => { setSession(user); setPage('onboarding') }} />
  if (page === 'dashboard' || page === 'progress' || page === 'health_profile' || page === 'history' || page === 'settings') {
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
        </nav>
        <div className="sidebar-footer">
          <div className="user-chip"><div className="avatar">{(session.display_name || session.email).split(' ').map((part) => part[0]).join('').toUpperCase()}</div><div><div>{session.display_name || 'Wellness user'}</div><div className="muted">{session.email}</div></div></div>
          <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button>
        </div>
      </aside>
      <div className="main">
        {page === 'dashboard' ? <Dashboard user={session} onNavigate={(nextPage, section) => { setProfileSection(section || ''); setPage(nextPage) }} />
          : page === 'progress' ? <Progress />
            : page === 'history' ? <History onNavigate={setPage} />
              : page === 'settings' ? <PrivacyAndSettings user={session} onUserUpdated={setSession} onAccountDeleted={() => { clearSession(); setSession(null); setPage('onboarding') }} />
                : <HealthProfile user={session} profileSection={profileSection} onNavigate={(nextPage) => { setProfileSection(''); setPage(nextPage) }} />}
        <footer className="footer"><span>WellnessAI · <code>schema.dbml</code></span><span /></footer>
      </div>
      <style>{'@media (max-width: 900px) { #sidebar.open { transform: translateX(0); } }'}</style>
    </div>
  }
  return <Onboarding onComplete={() => setPage('dashboard')} onSignOut={signOut} />
}
