// Send JSON requests to the backend and attach the active access token
import type { ApiObject, SessionData } from '../types'

export const baseUrl = import.meta.env.VITE_API_URL || ''
export const sessionIdleMilliseconds = 15 * 60 * 1000
export const sessionActivityKey = 'wellnessai_last_activity'

export interface ApiRequestOptions extends RequestInit {
  timeout?: number
}

// Read session values from the storage choice made on the sign-in form
function sessionStore() {
  return localStorage.getItem('wellnessai_remember') === 'true' ? localStorage : sessionStorage
}

// Read the last user action saved with the current session
export function getSessionLastActivity() {
  return Number(sessionStore().getItem(sessionActivityKey) || 0)
}

// Check whether the current session has been idle for 15 minutes
export function isSessionInactive() {
  const lastActivity = getSessionLastActivity()
  return lastActivity > 0 && Date.now() - lastActivity >= sessionIdleMilliseconds
}

// Record a user action without creating another API request
export function recordSessionActivity() {
  if (sessionStore().getItem('wellnessai_refresh')) {
    sessionStore().setItem(sessionActivityKey, String(Date.now()))
  }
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
export function saveSession(session: SessionData, remember = true) {
  localStorage.removeItem('wellnessai_access')
  localStorage.removeItem('wellnessai_refresh')
  sessionStorage.removeItem('wellnessai_access')
  sessionStorage.removeItem('wellnessai_refresh')
  localStorage.setItem('wellnessai_remember', String(remember))
  const store = remember ? localStorage : sessionStorage
  store.setItem('wellnessai_access', session.access_token)
  store.setItem('wellnessai_refresh', session.refresh_token)
  store.setItem(sessionActivityKey, String(Date.now()))
}

// Clear saved credentials when the user signs out
export function clearSession() {
  localStorage.removeItem('wellnessai_access')
  localStorage.removeItem('wellnessai_refresh')
  localStorage.removeItem(sessionActivityKey)
  sessionStorage.removeItem('wellnessai_access')
  sessionStorage.removeItem('wellnessai_refresh')
  sessionStorage.removeItem(sessionActivityKey)
}

// Read API error details so the auth form can show useful messages
async function readResponse(response: Response): Promise<ApiObject> {
  const data = await response.json().catch(() => ({})) as ApiObject
  if (!response.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map((item) => item.msg).join(' ') : data.detail
    throw Object.assign(new Error(detail || `API request failed (${response.status})`), { status: response.status })
  }
  return data
}

// Revoke the saved refresh token without trying to refresh it first
export async function revokeRefreshToken() {
  const refreshToken = sessionStore().getItem('wellnessai_refresh')
  if (!refreshToken) return
  const response = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: refreshToken }),
  })
  await readResponse(response)
}

// End an idle session and report any failure to revoke its refresh token
export function expireInactiveSession() {
  const revocation = revokeRefreshToken()
  clearSession()
  window.dispatchEvent(new Event('wellnessai:session-expired'))
  revocation.catch((error) => console.error('Could not revoke an inactive session:', error))
}

// End a session before any API helper can silently refresh it after inactivity
function endSessionIfInactive() {
  if (!sessionStore().getItem('wellnessai_refresh') || !isSessionInactive()) return false
  expireInactiveSession()
  return true
}

let refreshInProgress: Promise<SessionData | null> | null = null

// Share one refresh request so concurrent expired requests do not rotate the same token twice
export async function refreshSession(): Promise<SessionData | null> {
  if (refreshInProgress) return refreshInProgress
  refreshInProgress = rotateSession()
  try {
    return await refreshInProgress
  } finally {
    refreshInProgress = null
  }
}

// Rotate a refresh token once when an authenticated request expires
async function rotateSession(): Promise<SessionData | null> {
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
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Session refresh timed out. Your session is still saved; retrying shortly.')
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
  const session = await response.json() as SessionData
  saveSession(session, localStorage.getItem('wellnessai_remember') === 'true')
  return session
}

// Make one JSON API request and refresh the access token after a 401
export async function api<T = ApiObject>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  if (endSessionIfInactive()) {
    throw Object.assign(new Error('Your session expired after 15 minutes of inactivity. Sign in again.'), { status: 401 })
  }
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
    return await readResponse(response) as T
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('API request timed out. Please try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

// Stream authenticated conversation events while keeping the same refresh and timeout behavior
export async function apiStream(
  path: string,
  options: ApiRequestOptions,
  onEvent: (event: string, data: ApiObject) => void,
): Promise<void> {
  if (endSessionIfInactive()) {
    throw Object.assign(new Error('Your session expired after 15 minutes of inactivity. Sign in again.'), { status: 401 })
  }
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), options.timeout ?? 300000)
  const send = () => {
    const headers = new Headers(options.headers)
    headers.set('Accept', 'text/event-stream')
    headers.set('Content-Type', 'application/json')
    const accessToken = sessionStore().getItem('wellnessai_access')
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    return fetch(`${baseUrl}${path}`, { ...options, headers, signal: options.signal || controller.signal })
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
      return
    }
    if (!response.body) throw new Error('The assistant progress stream is unavailable. Please try again.')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const dispatch = (block: string) => {
      let event = 'message'
      const data: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      }
      if (!data.length) return
      try {
        onEvent(event, JSON.parse(data.join('\n')) as ApiObject)
      } catch {
        throw new Error('The assistant returned an unreadable progress update.')
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        dispatch(buffer.slice(0, boundary))
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')
      }
      if (done) break
    }
    if (buffer.trim()) dispatch(buffer)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The assistant response took too long. Please try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

// Download a file through the authenticated API and refresh an expired access token once
export async function apiBlob(path: string): Promise<Blob> {
  if (endSessionIfInactive()) {
    throw Object.assign(new Error('Your session expired after 15 minutes of inactivity. Sign in again.'), { status: 401 })
  }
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
    if (error instanceof Error && error.name === 'AbortError') throw new Error('File download timed out. Please try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}
