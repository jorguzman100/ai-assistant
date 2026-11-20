// Show the signed-in user their database export and offer the same data as downloads
import { useEffect, useState } from 'react'
import { api, apiBlob } from '../lib/api'
import { errorMessage } from '../types'
import type { ApiObject, ExportProps } from '../types'

export default function Export({ user }: ExportProps) {
  const [preview, setPreview] = useState<ApiObject | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEffect(() => {
    let active = true
    api('/api/export')
      .then((data) => { if (active) setPreview(data) })
      .catch((requestError) => { if (active) setError(requestError.message) })
    return () => { active = false }
  }, [user])

  async function download(format: 'json' | 'csv') {
    setLoading(format)
    setError('')
    setNotice('')
    try {
      const blob = await apiBlob(`/api/export?format=${format}`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `wellnessai-export.${format}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setNotice(`${format.toUpperCase()} export downloaded.`)
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading('')
    }
  }

  async function emailCopy() {
    setLoading('email')
    setError('')
    setNotice('')
    try {
      await api('/api/export/email', { method: 'POST' })
      setNotice(`Your JSON and CSV exports were emailed to ${user.email}.`)
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading('')
    }
  }

  return <>
    <header className="topbar"><button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">Export Data</div></header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view">
      <div className="card mb-16">
        <div className="card-header"><div className="card-title">Export your data</div></div>
        <p className="muted mt-0">Download everything you've stored on the platform. JSON and CSV include all records.</p>
        <div className="flex gap-8 wrap">
          <button className="btn btn-primary" disabled={Boolean(loading)} onClick={() => download('json')}>⬇ Download JSON</button>
          <button className="btn btn-ghost" disabled={Boolean(loading)} onClick={() => download('csv')}>⬇ Download CSV</button>
          <button className="btn btn-ghost" disabled={Boolean(loading)} onClick={emailCopy}>📧 Email me a copy</button>
        </div>
        {loading && <div className="hint mt-8">{loading === 'email' ? 'Sending your export…' : 'Preparing your download…'}</div>}
        {notice && <div className="info-box mt-8" role="status">{notice}</div>}
        {error && <div className="form-error mt-8" role="alert">{error}</div>}
      </div>

      <div className="card">
        <div className="card-header"><div className="card-title">Export preview (JSON)</div></div>
        {preview ? <pre className="json" style={{ height: 480, maxHeight: '60vh', overflow: 'auto', scrollbarWidth: 'thin' }}>{JSON.stringify(preview, null, 2)}</pre> : !error && <div className="ht-empty">Preparing your export preview…</div>}
      </div>
    </main>
  </>
}
