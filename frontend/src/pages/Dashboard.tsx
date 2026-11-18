// Show the user's current wellness data and keep the log controls close by
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import ActivityLogModal from '../components/ActivityLogModal'
import LifestyleLogModal from '../components/LifestyleLogModal'
import WeightLogModal from '../components/WeightLogModal'

const activityIcons = { walk: '🚶', run: '🏃', cycle: '🚴', strength: '🏋️', yoga: '🧘', swim: '🏊', sport: '⚽', other: '➕' }

function dateValue(value) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function displayWeight(value, unit) {
  return unit === 'imperial' ? (Number(value) * 2.20462).toFixed(1) : Number(value).toFixed(1)
}

function goalPartLabel(metric) {
  return ({ strength_pushups: 'PUSHUPS', strength_squats: 'SQUATS', endurance_run_minutes: 'RUN', endurance_walk_minutes: 'WALK', weekly_activity_sessions: 'SESSIONS', weekly_activity_minutes: 'MINUTES', sleep_hours: 'SLEEP', water_glasses: 'WATER', outdoor_minutes: 'OUTDOORS', meditation_minutes: 'MEDITATION' })[metric] || ''
}

function Dashboard({ user, dataVersion, onDataChanged, onNavigate }) {
  const [data, setData] = useState(null)
  const [modal, setModal] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [toast, setToast] = useState('')
  const loadVersion = useRef(0)
  const unit = data?.unit_preference || 'metric'

  async function refresh() {
    const version = ++loadVersion.current
    const result = await api('/api/dashboard')
    if (version === loadVersion.current) setData(result)
  }

  useEffect(() => {
    setData(null)
    refresh().catch((error) => setToast(error.message))
  }, [dataVersion])

  useEffect(() => {
    function closeWithEscape(event) {
      if (event.key === 'Escape') setModal('')
    }
    window.addEventListener('keydown', closeWithEscape)
    return () => window.removeEventListener('keydown', closeWithEscape)
  }, [])

  async function saveEntry(path, body) {
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) })
      setModal('')
      onDataChanged?.()
      setToast('Entry saved')
      window.setTimeout(() => setToast(''), 2400)
    } catch (error) {
      setToast(error.message)
      window.setTimeout(() => setToast(''), 4000)
    }
  }

  if (!data) return <><header className="topbar"><button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">Dashboard</div></header>{sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}<main className="view"><div className="empty">{toast || 'Loading your dashboard…'}</div></main></>

  const metric = data.latest_metric || {
    weight_kg: data.profile?.weight_kg || 0,
    height_cm: data.profile?.height_cm || 0,
    bmi: data.profile?.height_cm && data.profile?.weight_kg ? Number((data.profile.weight_kg / ((data.profile.height_cm / 100) ** 2)).toFixed(1)) : 0,
    wellness_score: 0,
    score_components: { bmi: 0, activity: 0, progress: 0, habits: 0 },
    activity_sessions: 0,
  }
  const previous = data.previous_metric || metric
  const score = metric?.wellness_score || 0
  const components = metric?.score_components || { bmi: 0, activity: 0, progress: 0, habits: 0 }
  const bmi = Number(metric?.bmi || 0)
  const bmiMeta = bmi < 18.5 ? ['Underweight', 'badge-info'] : bmi < 25 ? ['Normal', 'badge-success'] : bmi < 30 ? ['Overweight', 'badge-warning'] : ['Obese', 'badge-danger']
  const bmiPct = Math.max(0, Math.min(100, ((bmi - 15) / 25) * 100))
  const thisWeek = data.activity_logs || []
  const activityRows = Object.entries(thisWeek.reduce((grouped, activity) => {
    const current = grouped[activity.activity_type] || { count: 0, minutes: 0 }
    grouped[activity.activity_type] = { count: current.count + 1, minutes: current.minutes + activity.duration_minutes }
    return grouped
  }, {})).sort((a, b) => b[1].minutes - a[1].minutes)
  const totalMinutes = thisWeek.reduce((sum, activity) => sum + activity.duration_minutes, 0)
  const habitSpecs = [
    ['sleep_hours', '😴', 'Sleep', 'h', data.habit_targets?.sleep_hours ?? 8, 'lifestyle'],
    ['water_glasses', '💧', 'Water', 'glasses', data.habit_targets?.water_glasses ?? 8, 'bmi'],
    ['outdoor_minutes', '🌳', 'Outdoors / Walking', 'min', data.habit_targets?.outdoor_minutes ?? 30, 'activity'],
    ['meditation_minutes', '🧘', 'Meditation', 'min', data.habit_targets?.meditation_minutes ?? 15, 'general'],
  ]
  const goals = data.goal_progress || []
  const achievements = data.achievements || []
  const unlocked = achievements.filter((achievement) => achievement.reached).length
  const scoreDifference = score - (previous?.wellness_score || score)
  const weightDifference = Math.abs(Number(previous?.weight_kg || metric?.weight_kg || 0) - Number(metric?.weight_kg || 0)).toFixed(1)
  const weightDirection = Number(previous?.weight_kg || 0) > Number(metric?.weight_kg || 0) ? 'down' : Number(previous?.weight_kg || 0) < Number(metric?.weight_kg || 0) ? 'up' : 'flat'
  const dateRange = data.activity_logs?.length ? `${dateValue(data.activity_logs[data.activity_logs.length - 1].performed_at)} – ${dateValue(data.activity_logs[0].performed_at)}` : 'This week'

  return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">Dashboard</div>
      <div className="topbar-actions">
        <div className="add-menu">
          <button className="btn btn-primary btn-sm add-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>
            <span className="add-plus">+</span><span className="add-label">Add entry</span><span className="add-caret">▾</span>
          </button>
          {menuOpen && <div className="add-menu-panel">
            <button className="add-menu-item" onClick={() => { setModal('weight'); setMenuOpen(false) }}><span className="add-ico" data-topic="bmi">⚖️</span><span><span className="add-title">Log weight</span><span className="add-sub">Track a measurement</span></span></button>
            <button className="add-menu-item" onClick={() => { setModal('activity'); setMenuOpen(false) }}><span className="add-ico" data-topic="activity">🏃</span><span><span className="add-title">Log activity</span><span className="add-sub">Session, strength &amp; endurance</span></span></button>
            <button className="add-menu-item" onClick={() => { setModal('lifestyle'); setMenuOpen(false) }}><span className="add-ico" data-topic="lifestyle">💧</span><span><span className="add-title">Log lifestyle habit</span><span className="add-sub">Sleep, water, meditation…</span></span></button>
          </div>}
        </div>
      </div>
    </header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view">
      <div className="wellness-hero" data-topic="general">
        <div className="wellness-hero-head"><div className="wellness-hero-title">✨ Wellness score</div><div className="flex gap-8 center wrap"><span className="badge badge-muted">{scoreDifference >= 0 ? '▲ +' : '▼ '}{scoreDifference} this week</span></div></div>
        <div className="wellness-hero-grid">
          <div className="wellness-gauge"><div className="wellness-ring" style={{ background: 'var(--surface-2)' }}><div aria-hidden="true" style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: 'conic-gradient(from -90deg, #ef4444 0%, #f59e0b 50%, #10b981 75%, #10b981 100%)', maskImage: `conic-gradient(from -90deg, #000 0% ${score}%, transparent ${score}% 100%)`, WebkitMaskImage: `conic-gradient(from -90deg, #000 0% ${score}%, transparent ${score}% 100%)` }} /><div className="wellness-ring-inner" style={{ position: 'relative', zIndex: 1 }}><div><div className="wellness-ring-value">{score}</div><div className="wellness-ring-label">of 100</div></div></div></div><div className="wellness-legend">{score >= 75 ? 'Great — keep it up' : score >= 50 ? 'Good progress' : 'Needs improvement'}</div></div>
          <div className="wellness-components">{[['bmi', 'BMI', '30%', '#3b82f6'], ['activity', 'Activity', '30%', '#10b981'], ['progress', 'Progress', '20%', '#f59e0b'], ['habits', 'Habits', '20%', '#a855f7']].map(([key, label, weight, color]) => <div className="wc-row" key={key}><div className="wc-label">{label} <span className="muted" style={{ fontWeight: 500 }}>({weight})</span></div><div className="wc-bar"><div className="wc-bar-fill" style={{ width: `${components[key] || 0}%`, background: color }} /></div><div className="wc-value">{components[key] || 0}</div></div>)}</div>
        </div>
      </div>
      <div className="dashboard-row-3">
        <div className="card bmi-card-compact" data-topic="bmi"><div className="card-header"><div className="card-title"><span className="topic-dot" />BMI · Weight</div><span className={`badge ${bmiMeta[1]}`}>{bmiMeta[0]}</span></div><div className="bmi-card-charts"><div className="bmi-card-info"><div className="stat-value">{bmi.toFixed(1)}</div><div className="bmi-gauge" style={{ background: 'linear-gradient(90deg, var(--info) 0%, var(--info) 14%, var(--success) 14%, var(--success) 40%, var(--warning) 40%, var(--warning) 60%, var(--danger) 60%, var(--danger) 100%)' }}><div className="bmi-marker" style={{ left: `${bmiPct}%` }} /></div><div className="bmi-scale" style={{ position: 'relative', height: 16 }}>{[[15, 0], [18.5, 14], [25, 40], [30, 60], [40, 100]].map(([label, position]) => <span key={label} style={{ position: 'absolute', left: `${position}%`, transform: position === 0 ? 'none' : position === 100 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{label}</span>)}</div><div className="hint">Healthy: 18.5–24.9</div><div className="mt-16"><strong>{displayWeight(metric.weight_kg, unit)} {unit === 'metric' ? 'kg' : 'lbs'}</strong><span className="muted"> · {data.latest_metric ? dateValue(data.latest_metric.recorded_at) : 'No measurement yet'}</span></div></div></div></div>
        <div className="card" data-topic="activity"><div className="card-header"><div className="card-title"><span className="topic-dot" />This week's activity</div><span className="badge badge-success">{thisWeek.length} · {totalMinutes} min</span></div>{activityRows.length ? activityRows.map(([type, stats]) => <div className="activity-type-row" key={type}><span className="activity-type-icon">{activityIcons[type] || '➕'}</span><span className="activity-type-label">{type[0].toUpperCase() + type.slice(1)}</span><div className="activity-type-stats"><span><span className="activity-type-count">{stats.count}</span> session{stats.count > 1 ? 's' : ''}</span><span><span className="activity-type-count">{stats.minutes}</span> min</span></div></div>) : <div className="empty" style={{ padding: 16 }}><div className="empty-icon">🏃</div>No activity this week</div>}</div>
        <div className="card" data-topic="lifestyle"><div className="card-header"><div className="card-title"><span className="topic-dot" />Health habits</div></div><div className="habits-grid">{habitSpecs.map(([key, icon, label, unitName, target, topic]) => { const habit = data.habit_averages?.[key]; const percent = habit == null || !target ? 0 : Math.min(100, habit / target * 100); const color = key === 'sleep_hours' ? 'var(--t-lifestyle)' : key === 'water_glasses' ? 'var(--t-bmi)' : key === 'outdoor_minutes' ? 'var(--t-activity)' : 'var(--t-general)'; return <div className="habit-stat" data-topic={topic} key={key}><div className="habit-stat-header"><span className="habit-stat-icon">{icon}</span><span className="habit-stat-label">{label}</span></div><div><span className="habit-stat-value">{habit == null ? '—' : habit.toFixed(1)}</span><span className="habit-stat-unit">{habit == null ? 'No logs yet' : `${unitName}/day`}</span></div><div className="habit-stat-target">Target: {target} {unitName}</div><div className="habit-progress-bar"><div className="habit-progress-fill" style={{ width: `${percent}%`, background: color }} /></div></div> })}</div></div>
      </div>
      <div className="card mb-24" data-topic="goals"><div className="card-header"><div className="card-title"><span className="topic-dot" />Goals progress</div>{goals.length > 0 && <a className="card-sub" style={{ cursor: 'pointer', color: 'var(--primary)' }} onClick={() => onNavigate?.('health_profile', 'fitness-goals')}>Details →</a>}</div><div className="goals-progress-grid">{goals.length ? goals.map((goal) => { const color = goal.key === 'weight_loss' || goal.key === 'muscle_gain' ? '#3b82f6' : goal.key === 'habits' ? '#a855f7' : '#10b981'; const summary = goal.parts.map((part) => part.metric === 'weight_kg' ? `${displayWeight(part.start, unit)} → ${displayWeight(part.target, unit)} ${unit === 'metric' ? 'kg' : 'lbs'}` : `${Number(part.start).toFixed(1)} → ${Number(part.target).toFixed(1)}`).join(' · '); return <div className="goal-progress-item" data-topic={goal.key} key={goal.key}><div className="goal-progress-header"><span className="goal-progress-label">{goal.label}</span><span className="goal-progress-pct" style={{ color }}>{goal.progress}%</span></div><div className="goal-segmented-bar">{[0, 1, 2, 3].map((segment) => <div className="goal-segment" key={segment}><div className="goal-segment-fill" style={{ width: `${Math.max(0, Math.min(100, (goal.progress - segment * 25) / 25 * 100))}%`, background: color }} /></div>)}</div><div className="goal-progress-meta"><span>{summary}</span><span>{Math.min(4, Math.floor(goal.progress / 25))}/4</span></div>{goal.parts.length > 1 && <div className="flex gap-8 mt-8 wrap">{goal.parts.map((part) => <span className="badge badge-muted" key={part.metric}>{goalPartLabel(part.metric)} <strong>{Number(part.current).toFixed(part.metric.includes('minutes') ? 0 : 1)}{part.metric.includes('minutes') ? ' min' : part.metric === 'sleep_hours' ? ' h' : ''}</strong></span>)}</div>}</div> }) : <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 24, width: '100%', gridColumn: '1 / -1', padding: 24, borderRadius: 'var(--radius)', background: 'var(--surface-2)' }}><div style={{ display: 'flex', alignItems: 'center', gap: 18, minWidth: 220, flex: '1 1 320px' }}><span style={{ fontSize: 40 }} aria-hidden="true">🎯</span><div><strong style={{ display: 'block', fontSize: 17 }}>Choose your first focus</strong><p className="muted" style={{ margin: '6px 0 0' }}>Set a goal in your Health Profile and your progress will appear here.</p></div></div><button className="btn btn-primary" onClick={() => onNavigate?.('health_profile', 'fitness-goals')}>Explore fitness goals <span aria-hidden="true">→</span></button></div>}</div></div>
      <div className="card mb-24"><div className="card-header"><div className="card-title">🏆 Achievements</div><span className="badge badge-success">{unlocked}/{achievements.length} unlocked</span></div><div className="ach-bar">{achievements.map((achievement) => <span className={`ach-pill ${achievement.reached ? 'reached' : ''}`} data-topic={achievement.topic} data-tip={achievement.description} title={achievement.reached && achievement.achieved_at ? `Unlocked ${new Date(achievement.achieved_at).toLocaleDateString()}` : achievement.description} aria-label={`${achievement.title}: ${achievement.reached ? 'unlocked' : 'locked'}. ${achievement.description}`} key={achievement.id}>{achievement.reached ? '' : <span className="ap-lock">🔒</span>}<span className="ap-ico">{achievement.icon}</span>{achievement.title}</span>)}</div></div>
      <div className="ai-section"><div className="ai-head"><div className="ai-title"><span className="ai-title-icon">✨</span> AI Insights</div><div className="flex gap-8 center wrap"><span className="badge badge-muted">{dateRange}</span><button className="ai-refresh-btn" onClick={() => refresh().catch((error) => setToast(error.message))}><span className="refresh-icon">↺</span> Refresh</button></div></div><div id="ai-summary-container"><div className="ai-summary"><strong>Strong week, {(user.display_name || user.email).split(' ')[0]}.</strong> You logged <strong>{metric?.activity_sessions || 0} activity sessions</strong>, your wellness score {scoreDifference > 0 ? 'climbed' : scoreDifference < 0 ? 'dipped' : 'held steady'} from <strong>{previous?.wellness_score || score} → {score}</strong>, and your weight moved <strong>{weightDirection} {weightDifference} {unit === 'metric' ? 'kg' : 'lbs'}</strong>. Your BMI now sits at <strong>{bmi.toFixed(1)} ({bmiMeta[0].toLowerCase()})</strong>.</div></div><div className="ai-insights-grid" id="ai-recs-container">{(data.recommendations || []).map((recommendation) => <div className="ai-rec" data-topic={recommendation.topic} key={recommendation.id}><div className={`ai-priority-dot ${recommendation.priority}`} /><div className="ai-rec-body"><div className="ai-rec-title">{recommendation.title}<span className={`badge ${recommendation.priority === 'high' ? 'badge-danger' : recommendation.priority === 'medium' ? 'badge-warning' : 'badge-info'}`}>{recommendation.priority}</span></div><div className="ai-rec-text">{recommendation.body}</div><div className="ai-rec-text mt-8">{recommendation.observation}</div><div className="ai-rec-text mt-8"><strong>Impact:</strong> {recommendation.impact}</div></div></div>)}</div></div>
    </main>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal === 'weight'}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
    <span hidden>{user.display_name || user.email}</span>
  </>
}

export default Dashboard
