// Show the signed-in user's saved health and privacy changes as a filtered timeline
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../types'
import type { ApiObject, HistoryData, HistoryProps, UnitPreference } from '../types'
import ActivityLogModal from '../components/ActivityLogModal'
import LifestyleLogModal from '../components/LifestyleLogModal'
import WeightLogModal from '../components/WeightLogModal'

const filters = [
  { key: 'all', label: 'All' }, { key: 'profile', label: 'Health profile' }, { key: 'privacy', label: 'Privacy & settings' },
  { key: 'nutrition', label: 'Nutrition' }, { key: 'weight', label: 'Weight' }, { key: 'activity', label: 'Activity' }, { key: 'lifestyle', label: 'Lifestyle habits' },
]

function displayWeight(value: number | null, unit: UnitPreference) {
  if (value == null) return '—'
  const weight = Number(value)
  return `${Number((unit === 'imperial' ? weight * 2.20462 : weight).toFixed(1))} ${unit === 'imperial' ? 'lbs' : 'kg'}`
}

function displayHeight(value: number | null, unit: UnitPreference) {
  if (value == null) return '—'
  const height = Number(value)
  return unit === 'imperial' ? `${Number((height / 2.54).toFixed(1))} in` : `${Number(height.toFixed(1))} cm`
}

function displayChangeValue(change: ApiObject, unit: UnitPreference) {
  if (change.goalMetric) {
    const targetLabels: Record<string, string> = {
      weight_kg: 'Weight target', strength: 'Strength target', strength_pushups: 'Push-ups target', strength_squats: 'Squats target',
      endurance_minutes: 'Endurance target', endurance_run_minutes: 'Run endurance target', endurance_walk_minutes: 'Walk endurance target',
      activity_days: 'Activity days target', activity_sessions: 'Activity sessions target', weekly_activity_sessions: 'Weekly sessions target',
      weekly_activity_minutes: 'Weekly minutes target', sleep_hours: 'Sleep target', water_glasses: 'Water target',
      outdoor_minutes: 'Outdoor minutes target', meditation_minutes: 'Meditation target', wellness_score: 'Wellness score target',
    }
    const units: Record<string, string> = {
      strength: 'reps', strength_pushups: 'reps', strength_squats: 'reps', endurance_minutes: 'min', endurance_run_minutes: 'min',
      endurance_walk_minutes: 'min', activity_days: 'days/week', activity_sessions: 'sessions/week', weekly_activity_sessions: 'sessions/week',
      weekly_activity_minutes: 'min/week', sleep_hours: 'hours/day', water_glasses: 'glasses/day', outdoor_minutes: 'min/day',
      meditation_minutes: 'min/day', wellness_score: 'points',
    }
    const target = change.goalMetric === 'weight_kg' ? displayWeight(change.goalTarget, unit) : `${change.goalTarget} ${units[change.goalMetric] || ''}`.trim()
    return `${change.value} · ${targetLabels[change.goalMetric] || 'Target'}: ${target}`
  }
  if (change.label === 'Weight') return displayWeight(change.value, unit)
  if (change.label === 'Height') return displayHeight(change.value, unit)
  if (Array.isArray(change.value)) return change.value.join(', ')
  if (change.field === 'macronutrient_targets' && change.value && typeof change.value === 'object') return Object.entries(change.value).filter(([, value]) => value != null).map(([key, value]) => `${key}: ${value} g`).join(', ') || '—'
  if (change.field === 'preferred_meal_times' && change.value && typeof change.value === 'object') return Object.entries(change.value).filter(([, value]) => value).map(([key, value]) => `${key.replace(/_/g, ' ')} ${value}`).join(', ') || '—'
  if (change.value && typeof change.value === 'object') return JSON.stringify(change.value)
  return change.value
}

function History({ dataVersion, onNavigate, onDataChanged }: HistoryProps) {
  const [data, setData] = useState<HistoryData | null>(null)
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [modal, setModal] = useState('')
  const [toast, setToast] = useState('')
  const unit = data?.unit_preference || 'metric'

  async function saveEntry(path: string, body: ApiObject) {
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) })
      setModal('')
      onDataChanged?.()
      setToast('Entry saved')
      window.setTimeout(() => setToast(''), 2400)
    } catch (saveError) {
      setToast(errorMessage(saveError))
      window.setTimeout(() => setToast(''), 4000)
      throw saveError
    }
  }

  useEffect(() => {
    let active = true
    setData(null)
    setError('')
    api('/api/history').then((result) => { if (active) setData(result) }).catch((requestError) => { if (active) setError(requestError.message) })
    return () => { active = false }
  }, [dataVersion])

  const events = (data?.events || []) as ApiObject[]
  const visibleEvents = events.filter((event) => filter === 'all' || event.typeKey === filter)

  return <>
    <header className="topbar"><button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">History</div><div className="topbar-actions"><div className="add-menu"><button className="btn btn-primary btn-sm add-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="add-plus">+</span><span className="add-label">Add entry</span><span className="add-caret">▾</span></button>{menuOpen && <div className="add-menu-panel"><button className="add-menu-item" onClick={() => { setModal('weight'); setMenuOpen(false) }}><span className="add-ico" data-topic="bmi">⚖️</span><span><span className="add-title">Log weight</span><span className="add-sub">Track a measurement</span></span></button><button className="add-menu-item" onClick={() => { setModal('activity'); setMenuOpen(false) }}><span className="add-ico" data-topic="activity">🏃</span><span><span className="add-title">Log activity</span><span className="add-sub">Session, strength &amp; endurance</span></span></button><button className="add-menu-item" onClick={() => { setModal('lifestyle'); setMenuOpen(false) }}><span className="add-ico" data-topic="lifestyle">💧</span><span><span className="add-title">Log lifestyle habit</span><span className="add-sub">Sleep, water, meditation…</span></span></button></div>}</div></div></header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view">
      <p className="muted mt-0">Complete timeline of all your health data changes, goals, and settings updates.</p>
      <div className="history-filters">{filters.map((item) => <button className={`history-filter ${filter === item.key ? 'active' : ''}`} data-filter={item.key} onClick={() => setFilter(item.key)} key={item.key}>{item.label}</button>)}</div>
      <div className="history-table-wrap">
        {error ? <div className="ht-empty">{error}</div> : !data ? <div className="ht-empty">Loading your history…</div> : visibleEvents.length ? <table className="history-table" style={{ minWidth: 0, tableLayout: 'fixed' }}>
          <colgroup><col style={{ width: '13%' }} /><col style={{ width: '15%' }} /><col style={{ width: '24%' }} /><col style={{ width: '24%' }} /><col style={{ width: '24%' }} /></colgroup>
          <thead><tr><th>Timestamp</th><th>Entry type</th><th>Updated log &amp; notes</th><th>Goal change</th><th>Metric change</th></tr></thead>
          <tbody>{visibleEvents.map((event, index) => {
            const date = new Date(event.when)
            const timestamp = date.toISOString()
            const dateText = timestamp.slice(0, 10)
            const timeText = timestamp.slice(11)
            return <tr data-type={event.typeKey} key={`${event.typeKey}-${event.when}-${index}`}>
              <td className="ht-first ht-timestamp">{dateText}<span className="ht-time">{timeText}</span></td>
              <td><span className="ht-type"><span className="ht-type-icon">{event.icon}</span>{event.type}</span></td>
              <td><div className="ht-changes">{event.changes.map((change: ApiObject, changeIndex: number) => <div key={changeIndex}><div className="ht-change-line"><span className="ht-change-label">{change.label}:</span><span className="ht-change-value">{displayChangeValue(change, unit)}</span></div>{change.previous_value != null && <div className="ht-change-note">Previous: {displayChangeValue({ ...change, value: change.previous_value }, unit)}</div>}{change.note && <div className="ht-change-note">{change.note}</div>}</div>)}</div></td>
              <td><div className="ht-goal" style={{ whiteSpace: 'normal', display: 'flex', flexDirection: 'column', gap: 4 }}>{event.goalChanges?.length ? event.goalChanges.map((goal: ApiObject, goalIndex: number) => <span className={`ht-goal-capsule ${goal.key === 'activity_level' ? 'activity' : goal.key}`} style={{ whiteSpace: 'normal', alignItems: 'baseline' }} key={goalIndex}>{goal.label} {goal.value}% <span className={`ht-metric-delta ${goal.delta > 0 ? 'up' : goal.delta < 0 ? 'down' : 'neutral'}`}>{goal.delta > 0 ? '+' : ''}{goal.delta}%</span></span>) : <span className="ht-goal-empty">—</span>}</div></td>
          <td><div className="ht-metric" style={{ whiteSpace: 'normal' }}>{event.metrics?.length ? <div className="ht-metric-list">{event.metrics.map((metric: ApiObject, metricIndex: number) => <div className="ht-metric-item" style={{ flexWrap: 'wrap' }} key={metricIndex}><span className="ht-metric-label">{metric.label}:</span><span className="ht-metric-value">{metric.value}</span><span className={`ht-metric-delta ${metric.delta > 0 ? 'up' : metric.delta < 0 ? 'down' : 'neutral'}`}>{metric.delta > 0 ? '+' : ''}{metric.delta}</span></div>)}</div> : <span className="ht-metric-empty">—</span>}</div></td>
            </tr>
          })}</tbody>
        </table> : <div className="ht-empty"><div className="ht-empty-icon">📭</div>No entries in this filter.</div>}
      </div>
    </main>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
  </>
}

export default History
