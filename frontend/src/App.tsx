// Show the scaffold and check whether the backend is reachable
import { useEffect, useState } from 'react'
import { api } from './lib/api'

// Fetch the health status when the placeholder first appears
export default function App() {
  const [status, setStatus] = useState('Checking API…')

  useEffect(() => {
    let active = true

    api('/api/health')
      .then((data) => {
        if (active) setStatus(`API says: ${data.status} (${data.env})`)
      })
      .catch(() => {
        if (active) setStatus('API unreachable')
      })

    // Ignore a response if this component has already unmounted
    return () => { active = false }
  }, [])

  return (
    <main style={{ minHeight: '100vh', background: '#0a0e1a', color: '#f1f5f9', padding: '48px' }}>
      <h1>WellnessAI</h1>
      <p>Slice 0 — scaffold is up.</p>
      <p>{status}</p>
    </main>
  )
}
