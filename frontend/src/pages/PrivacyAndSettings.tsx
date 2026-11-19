// Manage account, security, privacy, AI sharing, and consent history
import { useEffect, useMemo, useState } from 'react'
import { api, getAccessTokenExpiry } from '../lib/api'

const consentLabels = {
  terms_of_service: 'Terms of service',
  health_data: 'Health data',
  ai_processing: 'AI recommendations',
  data_sharing: 'Profile sharing',
  marketing_email: 'Email updates',
}

const aiFieldSections = [
  { title: 'Personal details', fields: ['age', 'gender'] },
  { title: 'Sensitive details', fields: ['notes'] },
  { title: 'Profile', fields: ['height_cm', 'weight_kg', 'occupation_type', 'activity_level', 'weekly_activity_frequency', 'fitness_assessment', 'habit_targets'] },
  { title: 'Goals and nutrition', fields: ['goals', 'dietary_preferences', 'dietary_restrictions', 'health_limitations'] },
  { title: 'History and wellness', fields: ['metric_history', 'activity_history', 'habit_history', 'wellness_analytics'] },
]

const aiFieldLabels = {
  age: 'Age',
  gender: 'Gender',
  height_cm: 'Height',
  weight_kg: 'Weight',
  occupation_type: 'Occupation type',
  activity_level: 'Activity level',
  weekly_activity_frequency: 'Weekly activity frequency',
  fitness_assessment: 'Fitness assessment',
  habit_targets: 'Lifestyle and habit targets',
  goals: 'Fitness goals',
  dietary_preferences: 'Dietary preferences',
  dietary_restrictions: 'Dietary restrictions',
  health_limitations: 'Health limitations',
  metric_history: 'Historical health metrics',
  activity_history: 'Activity history',
  habit_history: 'Habit history',
  wellness_analytics: 'BMI and wellness analytics',
  notes: 'Free-text notes',
}

// Build the visible prompt data from database values and the unsaved checkbox draft
function makeAiPayload(source, draft) {
  if (!source || !draft) return null
  const selected = draft.ai_allowed_fields.filter((field) => field !== 'age' && field !== 'gender')
  const fields = new Set(selected)
  const userMetrics = {
    consent: { ai_processing: draft.allow_ai_processing },
    allowed_fields: selected.filter((field) => field !== 'notes' || draft.allow_notes_in_ai),
  }
  const currentState = {}

  if (fields.has('height_cm') || fields.has('weight_kg')) {
    currentState.body_metrics = {}
    if (fields.has('height_cm')) currentState.body_metrics.height_cm = source.height_cm
    if (fields.has('weight_kg')) currentState.body_metrics.weight_kg = source.weight_kg
  }
  if (fields.has('occupation_type') || fields.has('activity_level') || fields.has('weekly_activity_frequency')) {
    currentState.lifestyle = {}
    if (fields.has('occupation_type')) currentState.lifestyle.occupation_type = source.occupation_type
    if (fields.has('activity_level')) currentState.lifestyle.activity_level = source.activity_level
    if (fields.has('weekly_activity_frequency')) currentState.lifestyle.weekly_activity_frequency = source.weekly_activity_frequency
  }
  if (fields.has('fitness_assessment')) currentState.fitness_assessment = source.fitness_assessment
  if (fields.has('habit_targets')) currentState.habit_targets = source.habit_targets
  if (Object.keys(currentState).length) userMetrics.current_state = currentState
  if (fields.has('goals')) userMetrics.target_state = source.goals
  if (fields.has('dietary_preferences')) userMetrics.preferences = source.dietary_preferences
  if (fields.has('dietary_restrictions') || fields.has('health_limitations')) {
    userMetrics.restrictions = {}
    if (fields.has('dietary_restrictions')) userMetrics.restrictions.dietary = source.dietary_restrictions
    if (fields.has('health_limitations')) userMetrics.restrictions.health_limitations = source.health_limitations
  }
  const history = {}
  if (fields.has('metric_history')) history.health_metrics = source.metric_history
  if (fields.has('activity_history')) history.activity_logs = source.activity_history
  if (fields.has('habit_history')) history.habit_logs = source.habit_history
  if (Object.keys(history).length) userMetrics.history = history
  if (fields.has('wellness_analytics')) userMetrics.wellness_analytics = source.wellness_analytics
  if (fields.has('notes') && draft.allow_notes_in_ai) userMetrics.notes = source.notes

  return { user_metrics: userMetrics }
}

function dateLabel(value) {
  return new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function readDraft(data) {
  return {
    display_name: data.display_name || '',
    allow_ai_processing: data.allow_ai_processing,
    allow_public_profile: data.allow_public_profile,
    email_notifications: data.email_notifications,
    allow_notes_in_ai: data.allow_notes_in_ai,
    ai_allowed_fields: data.ai_allowed_fields || [],
  }
}

function formatRemaining(seconds) {
  const remaining = Math.max(0, seconds)
  return `${Math.floor(remaining / 60)}m ${String(remaining % 60).padStart(2, '0')}s`
}

export default function PrivacyAndSettings({ user, onDataChanged, onUserUpdated, onAccountDeleted }) {
  const [settings, setSettings] = useState(null)
  const [draft, setDraft] = useState(null)
  const [aiSource, setAiSource] = useState(null)
  const [aiSourceError, setAiSourceError] = useState('')
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [totpSetup, setTotpSetup] = useState(null)
  const [totpCode, setTotpCode] = useState('')
  const [totpLoading, setTotpLoading] = useState(false)
  const [resetLink, setResetLink] = useState('')
  const [resetSending, setResetSending] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEffect(() => {
    let active = true
    async function loadSettings() {
      try {
        const data = await api('/api/settings')
        if (!active) return
        setSettings(data)
        setDraft(readDraft(data))
      } catch (requestError) {
        if (active) setError(requestError.message)
      }
    }
    loadSettings()
    return () => { active = false }
  }, [user])

  useEffect(() => {
    let active = true
    api('/api/ai-payload')
      .then((payload) => { if (active) setAiSource(payload) })
      .catch((requestError) => { if (active) setAiSourceError(requestError.message) })
    return () => { active = false }
  }, [user])

  useEffect(() => {
    if (!settings) return
    const updateExpiry = () => setSecondsLeft(Math.max(0, getAccessTokenExpiry() - Math.floor(Date.now() / 1000)))
    updateExpiry()
    const timer = window.setInterval(updateExpiry, 1000)
    return () => window.clearInterval(timer)
  }, [settings?.access_expires_at])

  useEffect(() => {
    if (!deleteConfirmOpen) return
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !deleteLoading) setDeleteConfirmOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [deleteConfirmOpen, deleteLoading])

  function updateField(field, value) {
    setDraft((current) => {
      const next = { ...current, [field]: value }
      if (field === 'allow_notes_in_ai' && !value) next.ai_allowed_fields = next.ai_allowed_fields.filter((name) => name !== 'notes')
      return next
    })
    setNotice('')
  }

  function toggleAiField(field, checked) {
    const allowed = new Set(draft.ai_allowed_fields)
    if (checked) allowed.add(field)
    else allowed.delete(field)
    updateField('ai_allowed_fields', [...allowed])
  }

  async function saveSettings() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = await api('/api/settings', { method: 'PUT', body: JSON.stringify(draft) })
      setSettings(saved)
      setDraft(readDraft(saved))
      onUserUpdated({ ...user, display_name: saved.display_name })
      onDataChanged?.()
      setNotice('Your settings are saved.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  function discardChanges() {
    setDraft(readDraft(settings))
    setNotice('')
  }

  async function startTotpSetup() {
    setError('')
    setNotice('')
    setTotpLoading(true)
    try {
      const setup = await api('/api/settings/totp/setup', { method: 'POST' })
      setTotpSetup({ ...setup, enabled: true })
      setTotpCode('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setTotpLoading(false)
    }
  }

  async function confirmTotpChange() {
    setError('')
    setTotpLoading(true)
    try {
      const updated = await api('/api/settings/totp', { method: 'PUT', body: JSON.stringify({ enabled: totpSetup.enabled, code: totpCode }) })
      setSettings((current) => ({ ...current, totp_enabled: updated.totp_enabled }))
      onUserUpdated({ ...user, totp_enabled: updated.totp_enabled })
      onDataChanged?.()
      setTotpSetup(null)
      setTotpCode('')
      setNotice(updated.totp_enabled ? 'Two-factor authentication is on.' : 'Two-factor authentication is off.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setTotpLoading(false)
    }
  }

  async function cancelTotpChange() {
    if (totpSetup?.enabled) {
      try {
        await api('/api/settings/totp/setup', { method: 'DELETE' })
      } catch (requestError) {
        setError(requestError.message)
        return
      }
    }
    setTotpSetup(null)
    setTotpCode('')
  }

  function turnOffTotp() {
    setError('')
    setTotpSetup({ enabled: false })
    setTotpCode('')
  }

  async function sendPasswordReset() {
    setError('')
    setNotice('')
    setResetLink('')
    setResetSending(true)
    try {
      const result = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: settings.email }) })
      setResetLink(result.reset_link || '')
      setNotice(result.delivery === 'email' ? `Reset link sent to ${settings.email}.` : 'Reset link created. Open the link below to reset your password.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setResetSending(false)
    }
  }

  async function deleteAccount() {
    setDeleteLoading(true)
    setDeleteError('')
    try {
      await api('/api/account', { method: 'DELETE' })
      onAccountDeleted()
    } catch (requestError) {
      setDeleteError(requestError.message)
    } finally {
      setDeleteLoading(false)
    }
  }

  const hasChanges = settings && draft && (
    settings.display_name !== draft.display_name ||
    settings.allow_ai_processing !== draft.allow_ai_processing ||
    settings.allow_public_profile !== draft.allow_public_profile ||
    settings.email_notifications !== draft.email_notifications ||
    settings.allow_notes_in_ai !== draft.allow_notes_in_ai ||
    JSON.stringify([...(settings.ai_allowed_fields || [])].sort()) !== JSON.stringify([...draft.ai_allowed_fields].sort())
  )
  const aiPayload = useMemo(() => makeAiPayload(aiSource, draft), [aiSource, draft])

  function consentStatus(record, index) {
    const earlierGrant = settings.consent_records.slice(0, index).some((previous) => previous.consent_type === record.consent_type && previous.granted)
    const nextChoice = settings.consent_records.slice(index + 1).find((next) => next.consent_type === record.consent_type)
    if (record.revoked_at && record.granted && nextChoice && !nextChoice.granted) return 'Granted, then turned off'
    if (record.revoked_at && !record.granted && nextChoice?.granted) return 'Declined, then granted'
    if (record.granted) return record.revoked_at ? 'Granted, then updated' : 'Granted'
    if (record.revoked_at) return earlierGrant ? 'Turned off, then updated' : 'Declined, then updated'
    return earlierGrant ? 'Turned off' : 'Declined'
  }

  function consentDescription(record) {
    return `Policy ${record.policy_version} · Saved ${dateLabel(record.granted_at)}${record.revoked_at ? ` · Choice ended ${dateLabel(record.revoked_at)}` : ''}`
  }

  function preferenceRow(label, description, field) {
    return <div className="list-item" key={field}>
      <div><div className="list-label">{label}</div><div className="list-desc">{description}</div></div>
      <label className="toggle"><input type="checkbox" aria-label={label} checked={draft[field]} onChange={(event) => updateField(field, event.target.checked)} /><span className="track" /></label>
    </div>
  }

  return <>
    <header className="topbar"><button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">Privacy &amp; Settings</div></header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view">
      <p className="muted mt-0">Manage your account, security, and privacy choices.</p>
      {error && <div className="form-error" role="alert">{error}</div>}
      {!draft ? !error && <div className="ht-empty">Loading your settings…</div> : <>
        <div className="settings-grid">
          <div className="settings-form-card" data-topic="bmi">
            <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" />Account</div><div className="settings-form-desc">Your account details.</div></div><span className={`badge ${settings.email_verified ? 'badge-success' : 'badge-warning'}`}>{settings.email_verified ? '✓ Email verified' : '! Email unverified'}</span></div>
            <div className="profile-form-grid">
              <div className="pf-field span-2"><label htmlFor="settings-display-name">Display name</label><input id="settings-display-name" type="text" maxLength="120" value={draft.display_name} onChange={(event) => updateField('display_name', event.target.value)} /></div>
              <div className="pf-field span-2"><label htmlFor="settings-email">Email</label><input id="settings-email" type="email" value={settings.email} disabled /><div className="hint">This address is used to sign in.</div></div>
            </div>
            <div className="session-summary mt-16">
              <div className="session-cell"><div className="session-cell-label">Access expires in</div><div className="session-cell-value">{formatRemaining(secondsLeft)}</div></div>
            </div>
          </div>

          <div className="settings-form-card" data-topic="lifestyle">
            <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" />Security</div><div className="settings-form-desc">Protect your account with two-factor sign-in.</div></div></div>
            <div className="list">
              <div className="list-item"><div><div className="list-label">Two-factor authentication</div><div className="list-desc">Use a six-digit authenticator code when you sign in.</div></div><label className="toggle"><input type="checkbox" aria-label="Two-factor authentication" checked={totpSetup?.enabled || settings.totp_enabled} disabled={Boolean(totpSetup) || totpLoading} onChange={(event) => event.target.checked ? startTotpSetup() : turnOffTotp()} /><span className="track" /></label></div>
              <div className="list-item"><div><div className="list-label">Password</div><div className="list-desc">We’ll send a secure password reset link to {settings.email}.</div></div><button className="btn btn-ghost btn-sm" disabled={resetSending} onClick={sendPasswordReset}>{resetSending ? 'Sending…' : 'Send reset link'}</button></div>
            </div>
            {totpSetup && <div className="info-box mt-16">
              {totpSetup.enabled ? <><strong>Set up your authenticator</strong><p>Add an account manually in your authenticator app with this setup key, then enter its current six-digit code.</p><code>{totpSetup.secret}</code></> : <><strong>Turn off two-factor authentication</strong><p>Enter your current authenticator code to confirm.</p></>}
              <div className="pf-field mt-16"><label htmlFor="settings-totp-code">Authenticator code</label><input id="settings-totp-code" inputMode="numeric" autoComplete="one-time-code" maxLength="6" value={totpCode} onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, ''))} /></div>
              <div className="flex gap-8 mt-16"><button className="btn btn-primary btn-sm" disabled={totpCode.length !== 6 || totpLoading} onClick={confirmTotpChange}>{totpLoading ? 'Checking…' : 'Confirm'}</button><button className="btn btn-ghost btn-sm" disabled={totpLoading} onClick={cancelTotpChange}>Cancel</button></div>
            </div>}
            {resetLink && <div className="info-box mt-16"><a href={resetLink}>Open password reset link</a></div>}
          </div>
        </div>

        <div className="settings-form-card" data-topic="general">
          <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" />Data use and sharing</div><div className="settings-form-desc">Choose what you allow WellnessAI to use or share.</div></div></div>
          <div className="list">
            {preferenceRow('Allow AI recommendations', 'When off, AI recommendations are paused. Your metrics, logs, and goals keep working.', 'allow_ai_processing')}
            {preferenceRow('Allow profile sharing', 'Share your display name and goals; health metrics are never shared.', 'allow_public_profile')}
            {preferenceRow('Email updates', 'Choose whether to receive weekly summaries and goal reminders by email.', 'email_notifications')}
            {preferenceRow('Include notes in AI', 'Off by default. Turn this on only if you are comfortable sharing notes that may contain personal details.', 'allow_notes_in_ai')}
          </div>
        </div>

        <div className="settings-form-card" data-topic="activity">
          <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" />Fields shared with AI</div><div className="settings-form-desc">Only checked fields are allowed for AI recommendations. Age and gender are never shared; notes need separate opt-in.</div></div></div>
          {aiFieldSections.map((section) => {
            const fields = section.fields.filter((name) => settings.ai_field_catalog.some((field) => field.field_name === name))
            if (!fields.length) return null
            return <div key={section.title}>
              <div className="section-title">{section.title}</div>
              {fields.map((name) => {
                const field = settings.ai_field_catalog.find((item) => item.field_name === name)
                const neverShare = field.field_name === 'age' || field.field_name === 'gender'
                const checked = !neverShare && draft.ai_allowed_fields.includes(field.field_name)
                const badgeClass = neverShare || !checked ? 'badge-muted' : field.is_pii ? 'badge-warning' : 'badge-success'
                return <label className={`ai-field-row ${field.is_pii ? 'pii' : ''}`} key={field.field_name}>
                  <input type="checkbox" checked={checked} disabled={neverShare || field.field_name === 'notes' && !draft.allow_notes_in_ai} onChange={(event) => toggleAiField(field.field_name, event.target.checked)} />
                  <div className="ai-field-body"><div className="ai-field-name">{aiFieldLabels[field.field_name] || field.field_name}</div><div className="ai-field-desc">{field.description}</div><div className="ai-field-badges"><span className={`badge ${badgeClass}`}>{field.is_pii ? neverShare ? 'PII — never shared' : 'PII — opt-in' : 'non-PII'}</span></div>{field.field_name === 'notes' && !draft.allow_notes_in_ai && <div className="hint">Enable “Include notes in AI” above to opt in.</div>}</div>
                </label>
              })}
            </div>
          })}
          <details style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <summary style={{ cursor: 'pointer', color: 'var(--text-muted)', fontWeight: 600 }}>What AI actually receives <span className="badge badge-success" style={{ marginLeft: 8 }}>PII stripped</span></summary>
            <p className="muted mt-8">This preview updates immediately from your current choices. Your name, email, age, and gender are excluded. Notes appear only when selected and opted in.{!draft.allow_ai_processing && ' AI recommendations are paused, so no AI request will be sent.'}</p>
            {aiPayload ? <pre className="json" style={{ maxHeight: 340, overflow: 'auto' }}>{JSON.stringify(aiPayload, null, 2)}</pre> : aiSourceError ? <div className="form-error" role="alert">{aiSourceError}</div> : <div className="hint">Preparing your preview…</div>}
          </details>
        </div>

        <div className="settings-form-card" data-topic="goals">
          <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" />Consent history</div><div className="settings-form-desc">A record of each choice and when it changed.</div></div></div>
          {settings.consent_records.length ? settings.consent_records.map((record, index) => <div className="consent-history-item" key={`${record.consent_type}-${record.granted_at}-${index}`}>
            <div><div className="consent-history-type">{consentLabels[record.consent_type] || record.consent_type}</div><div className="consent-history-meta">{consentDescription(record)}</div></div>
            <span className={`badge ${record.granted && !record.revoked_at ? 'badge-success' : 'badge-muted'}`}>{consentStatus(record, index)}</span>
          </div>) : <div className="muted" style={{ fontSize: 13 }}>There are no consent records yet.</div>}
        </div>

        <div className="settings-form-card danger-zone-card">
          <div className="settings-form-head"><div><div className="settings-form-title"><span className="topic-dot" style={{ background: 'var(--danger)' }} />Danger zone</div><div className="settings-form-desc">Permanently remove your account.</div></div></div>
          <div className="list-item" style={{ padding: 0, borderBottom: 'none' }}><div><div className="list-label">Delete account and all data</div><div className="list-desc">Removes your profile, health records, goals, insights, and consent history. This cannot be undone.</div></div><button className="btn btn-danger btn-sm" onClick={() => { setDeleteError(''); setDeleteConfirmOpen(true) }}>Delete account</button></div>
        </div>

        <div className="save-bar"><span className="save-status">{notice || (hasChanges ? 'Unsaved changes' : 'All changes saved')}</span><button className="btn btn-ghost" onClick={discardChanges} disabled={!hasChanges || saving}>Discard</button><button className="btn btn-primary" onClick={saveSettings} disabled={!hasChanges || saving}>{saving ? 'Saving…' : 'Save changes'}</button></div>
      </>}
    </main>
    {deleteConfirmOpen && <div className="modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget && !deleteLoading) setDeleteConfirmOpen(false) }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
        <div className="modal-header"><div className="modal-title" id="delete-account-title">Delete account and all data?</div><button className="icon-btn" aria-label="Close confirmation" disabled={deleteLoading} onClick={() => setDeleteConfirmOpen(false)}>×</button></div>
        <div className="modal-body"><p>This permanently removes your profile, health records, goals, insights, and consent history.</p><p>There is no way to undo this action.</p>{deleteError && <div className="form-error" role="alert">{deleteError}</div>}<div className="modal-footer"><button className="btn btn-ghost" disabled={deleteLoading} onClick={() => setDeleteConfirmOpen(false)}>Cancel</button><button className="btn btn-danger" disabled={deleteLoading} onClick={deleteAccount}>{deleteLoading ? 'Deleting…' : 'Delete account'}</button></div></div>
      </section>
    </div>}
  </>
}
