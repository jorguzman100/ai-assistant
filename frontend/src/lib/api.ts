// Send JSON requests to the backend and attach the active access token
export const baseUrl = import.meta.env.VITE_API_URL || ''

// Read session values from the storage choice made on the sign-in form
function sessionStore() {
  return localStorage.getItem('wellnessai_remember') === 'true' ? localStorage : sessionStorage
}

// Read the access token expiry only to show the signed-in user a countdown
export function getAccessTokenExpiry() {
  const token = sessionStore().getItem('wellnessai_access')
  if (!token) return 0
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = encoded + '='.repeat((4 - encoded.length % 4) % 4)
    return JSON.parse(atob(payload)).exp || 0
  } catch {
    return 0
  }
}

// Save or clear both tokens together so refresh rotation stays consistent
export function saveSession(session, remember = true) {
  localStorage.removeItem('wellnessai_access')
  localStorage.removeItem('wellnessai_refresh')
  sessionStorage.removeItem('wellnessai_access')
  sessionStorage.removeItem('wellnessai_refresh')
  localStorage.setItem('wellnessai_remember', String(remember))
  const store = remember ? localStorage : sessionStorage
  store.setItem('wellnessai_access', session.access_token)
  store.setItem('wellnessai_refresh', session.refresh_token)
}

// Clear saved credentials when the user signs out
export function clearSession() {
  localStorage.removeItem('wellnessai_access')
  localStorage.removeItem('wellnessai_refresh')
  sessionStorage.removeItem('wellnessai_access')
  sessionStorage.removeItem('wellnessai_refresh')
}

// Read API error details so the auth form can show useful messages
async function readResponse(response) {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map((item) => item.msg).join(' ') : data.detail
    throw Object.assign(new Error(detail || `API request failed (${response.status})`), { status: response.status })
  }
  return data
}

let refreshInProgress = null

// Share one refresh request so concurrent expired requests do not rotate the same token twice
export async function refreshSession() {
  if (refreshInProgress) return refreshInProgress
  refreshInProgress = rotateSession()
  try {
    return await refreshInProgress
  } finally {
    refreshInProgress = null
  }
}

// Rotate a refresh token once when an authenticated request expires
async function rotateSession() {
  const refreshToken = sessionStore().getItem('wellnessai_refresh')
  if (!refreshToken) return null
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  let response
  try {
    response = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: refreshToken }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Session refresh timed out. Your session is still saved; retrying shortly.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
  if (response.status === 401) {
    clearSession()
    window.dispatchEvent(new Event('wellnessai:session-expired'))
    return null
  }
  if (!response.ok) throw new Error(`Session refresh failed (${response.status})`)
  const session = await response.json()
  saveSession(session, localStorage.getItem('wellnessai_remember') === 'true')
  return session
}

// Make one JSON API request and refresh the access token after a 401
export async function api(path, options = {}) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), options.timeout ?? 15000)
  const send = () => {
    const headers = new Headers(options.headers)
    headers.set('Accept', 'application/json')
    headers.set('Content-Type', 'application/json')
    const accessToken = sessionStore().getItem('wellnessai_access')
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    return fetch(`${baseUrl}${path}`, { ...options, headers, signal: options.signal || controller.signal })
  }

  try {
    const initialAccessToken = sessionStore().getItem('wellnessai_access')
    let response = await send()
    if (response.status === 401 && (!path.includes('/api/auth/') || path.endsWith('/api/auth/me'))) {
      const currentAccessToken = sessionStore().getItem('wellnessai_access')
      if (currentAccessToken && currentAccessToken !== initialAccessToken) {
        response = await send()
      } else {
        const session = await refreshSession()
        if (session) response = await send()
      }
    }
    return await readResponse(response)
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('API request timed out. Please try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

// Download a file through the authenticated API and refresh an expired access token once
export async function apiBlob(path) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30000)
  const send = () => {
    const headers = new Headers({ Accept: '*/*' })
    const accessToken = sessionStore().getItem('wellnessai_access')
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    return fetch(`${baseUrl}${path}`, { headers, signal: controller.signal })
  }

  try {
    const initialAccessToken = sessionStore().getItem('wellnessai_access')
    let response = await send()
    if (response.status === 401) {
      const currentAccessToken = sessionStore().getItem('wellnessai_access')
      if (currentAccessToken && currentAccessToken !== initialAccessToken) {
        response = await send()
      } else {
        const session = await refreshSession()
        if (session) response = await send()
      }
    }
    if (!response.ok) {
      await readResponse(response)
      throw new Error(`File download failed (${response.status})`)
    }
    return await response.blob()
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('File download timed out. Please try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}
