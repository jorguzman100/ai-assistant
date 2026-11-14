// Send JSON requests to the backend using the optional Vite API URL
const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// Reject failed responses so the calling component can show an error
export async function api(path, options = {}) {
  const headers = new Headers(options['headers'])
  headers.set('Accept', 'application/json')
  headers.set('Content-Type', 'application/json')

  const response = await fetch(`${baseUrl}${path}`, { ...options, headers })
  if (!response.ok) throw new Error(`API request failed (${response.status})`)
  return response.json()
}
