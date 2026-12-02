// Show the user's current wellness data and keep the log controls close by
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { errorMessage, errorStatus } from '../types'
import type { ApiObject, DashboardData, DashboardProps, UnitPreference } from '../types'
import ActivityLogModal from '../components/ActivityLogModal'
import LifestyleLogModal from '../components/LifestyleLogModal'
import WeightLogModal from '../components/WeightLogModal'
import NutritionLogModal from '../components/NutritionLogModal'
import AiAttribution from '../components/AiAttribution'

const activityIcons: Record<string, string> = { walk: '🚶', run: '🏃', cycle: '🚴', strength: '🏋️', yoga: '🧘', swim: '🏊', sport: '⚽', other: '➕' }
const aiGoalLabels: Record<string, string> = { weight_loss: 'Weight loss', muscle_gain: 'Muscle gain', endurance: 'Endurance', activity_level: 'Activity level', habits: 'Habits' }

function dateValue(value: string) {
  return new Date(value).toISOString().slice(0, 10)
}

function timeValue(value: string, timezone?: string) {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: timezone || 'UTC', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) }
  catch { return value.slice(11, 16) }
}

function displayWeight(value: number, unit: UnitPreference) {
  return unit === 'imperial' ? (Number(value) * 2.20462).toFixed(1) : Number(value).toFixed(1)
}

function percentOfTarget(value: number, target: number | null | undefined) {
  return target == null || target <= 0 ? null : Math.round((Number(value || 0) / target) * 100)
}

function goalPartLabel(metric: string) {
  return ({ strength_pushups: 'PUSHUPS', strength_squats: 'SQUATS', endurance_run_minutes: 'RUN', endurance_walk_minutes: 'WALK', weekly_activity_sessions: 'SESSIONS', weekly_activity_minutes: 'MINUTES', sleep_hours: 'SLEEP', water_glasses: 'WATER', outdoor_minutes: 'OUTDOORS', meditation_minutes: 'MEDITATION' })[metric] || ''
}

function Dashboard({ user, dataVersion, onDataChanged, onNavigate }: DashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [modal, setModal] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [expandedAiId, setExpandedAiId] = useState<string | null>(null)
  const [summaryPeriod, setSummaryPeriod] = useState('weekly')
  const loadVersion = useRef(0)
  const unit = data?.unit_preference || 'metric'

  async function refresh() {
    const version = ++loadVersion.current
      const result = await api<DashboardData>('/api/dashboard')
    if (version === loadVersion.current) setData(result)
  }

  async function refreshAi() {
    setAiLoading(true)
    try {
      const result = await api<ApiObject>('/api/ai/refresh', { method: 'POST', timeout: 300000 })
      setData((current) => current ? { ...current, insights: result.insights || [], recommendations: result.recommendations || [], ai_metadata: result.metadata || null, nutrition_analysis: result.nutrition_analysis || null } : current)
      setToast(result.available ? 'AI insights refreshed' : 'AI is temporarily unavailable. Showing cached insights.')
    } catch (error) {
      setToast(errorStatus(error) === 403 || errorStatus(error) === 429 ? errorMessage(error) : 'AI is temporarily unavailable. Showing cached insights.')
    } finally {
      setAiLoading(false)
      window.setTimeout(() => setToast(''), 4000)
    }
  }

  useEffect(() => {
    setData(null)
    refresh().catch((error) => setToast(errorMessage(error)))
  }, [dataVersion])

  useEffect(() => {
    function closeWithEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setModal('')
    }
    window.addEventListener('keydown', closeWithEscape)
    return () => window.removeEventListener('keydown', closeWithEscape)
  }, [])

  async function saveEntry(path: string, body: ApiObject) {
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) })
      setModal('')
      onDataChanged?.()
      setToast('Entry saved')
      window.setTimeout(() => setToast(''), 2400)
    } catch (error) {
      setToast(errorMessage(error))
      window.setTimeout(() => setToast(''), 4000)
      throw error
    }
  }

  if (!data) return <><header className="topbar"><button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button><div className="topbar-title">Dashboard</div></header>{sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}<main className="view"><div className="empty">{toast || 'Loading your dashboard…'}</div></main></>

  const metric = data.latest_metric || {
    weight_kg: data.profile?.weight_kg || 0,
    height_cm: data.profile?.height_cm || 0,
    bmi: data.profile?.height_cm && data.profile?.weight_kg ? Number((data.profile.weight_kg / ((data.profile.height_cm / 100) ** 2)).toFixed(1)) : 0,
    wellness_score: 0,
    score_components: { bmi: 0, activity: 0, progress: 0, habits: 0, nutrition: 0 },
    activity_sessions: 0,
  }
  const previous = data.previous_metric || metric
  const score = metric?.wellness_score || 0
  const savedComponents = metric?.score_components || {}
  const components = { bmi: savedComponents.bmi ?? 0, activity: savedComponents.activity ?? 0, progress: savedComponents.progress ?? 0, habits: savedComponents.habits ?? 0, nutrition: savedComponents.nutrition ?? 0 }
  const scoreWeights = { bmi: 0.2, activity: 0.2, progress: 0.2, habits: 0.2, nutrition: 0.2 }
  const wellnessComponents = [
    { key: 'bmi', label: 'BMI', weight: scoreWeights.bmi, color: '#3b82f6' },
    { key: 'activity', label: 'Activity', weight: scoreWeights.activity, color: '#10b981' },
    { key: 'progress', label: 'Progress', weight: scoreWeights.progress, color: '#f59e0b' },
    { key: 'habits', label: 'Habits', weight: scoreWeights.habits, color: '#a855f7' },
    { key: 'nutrition', label: 'Nutrition', weight: scoreWeights.nutrition, color: '#ec4899' },
  ]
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
    ['water_glasses', '💧', 'Water', 'glasses', data.habit_targets?.water_glasses ?? 8, 'lifestyle'],
    ['outdoor_minutes', '🌳', 'Outdoors / Walking', 'min', data.habit_targets?.outdoor_minutes ?? 30, 'lifestyle'],
    ['meditation_minutes', '🧘', 'Meditation', 'min', data.habit_targets?.meditation_minutes ?? 15, 'lifestyle'],
  ]
  const goals = data.goal_progress || []
  const achievements = data.achievements || []
  const unlocked = achievements.filter((achievement) => achievement.reached).length
  const scoreDifference = score - (previous?.wellness_score || score)
  const dateRange = data.activity_logs?.length ? `${dateValue(data.activity_logs[data.activity_logs.length - 1].performed_at)} – ${dateValue(data.activity_logs[0].performed_at)}` : 'This week'
  const aiInsights = data.insights || []
  const aiRecommendations = data.recommendations || []
  const statusAnalysis = aiInsights.find((insight) => insight.kind === 'status_analysis')
  const monthlySummary = aiInsights.find((insight) => insight.kind === 'monthly_summary')
  const progressEval = aiInsights.find((insight) => insight.kind === 'progress_eval')
  const selectedSummary = summaryPeriod === 'monthly' ? monthlySummary : statusAnalysis
  const aiMetadata = data.ai_metadata || {}
  const nutrition = data.nutrition || {}
  const dashboardNutritionPeriod = nutrition.periods?.weekly?.current || {}
  const dashboardNutritionProgress = dashboardNutritionPeriod.goal_progress || null
  const dashboardNutritionMetrics = [
    { key: 'calories', label: 'Calories', amount: nutrition.totals?.calories, target: nutrition.targets?.calories, unit: 'kcal', percent: nutrition.calorie_percent },
    ...(nutrition.macros || []),
  ]
  const nutritionAnalysis = data.nutrition_analysis || null
  const nutritionHighlights = nutritionAnalysis ? [
    { label: 'Achievement', text: nutritionAnalysis.highlights?.achievement },
    { label: 'Potential concern', text: nutritionAnalysis.highlights?.concern },
    { label: 'Macronutrient balance', text: nutritionAnalysis.highlights?.macronutrient_balance },
  ].filter((item) => item.text) : []
  const nutritionSuggestions = nutritionAnalysis ? [
    { label: 'Food', text: nutritionAnalysis.suggestions?.food },
    { label: 'Meal timing', text: nutritionAnalysis.suggestions?.meal_timing },
    { label: 'Portions', text: nutritionAnalysis.suggestions?.portions },
    { label: 'Ingredient alternatives', text: nutritionAnalysis.suggestions?.ingredient_alternative },
    { label: 'Weekly plan', text: nutritionAnalysis.suggestions?.weekly_plan },
    { label: 'Micronutrients', text: nutritionAnalysis.suggestions?.micronutrients },
  ].filter((item) => item.text) : []
  const nutritionAiExpanded = expandedAiId === 'nutrition-analysis'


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
            <button className="add-menu-item" onClick={() => { setModal('nutrition'); setMenuOpen(false) }}><span className="add-ico" data-topic="nutrition">🍽️</span><span><span className="add-title">Log a meal</span><span className="add-sub">Track calories and nutrients</span></span></button>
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
          <div className="wellness-components">{wellnessComponents.map((item) => <div className="wc-row" key={item.key}><div className="wc-label">{item.label} <span className="muted" style={{ fontWeight: 500 }}>({Math.round(item.weight * 100)}%)</span></div><div className="wc-bar"><div className="wc-bar-fill" style={{ width: `${components[item.key] || 0}%`, background: item.color }} /></div><div className="wc-value">{components[item.key] || 0}</div></div>)}</div>
        </div>
      </div>
      <div className="dashboard-row-3">
        <div className="card bmi-card-compact" data-topic="bmi"><div className="card-header"><div className="card-title"><span className="topic-dot" />BMI · Weight</div><span className={`badge ${bmiMeta[1]}`}>{bmiMeta[0]}</span></div><div className="bmi-card-charts"><div className="bmi-card-info"><div className="stat-value">{bmi.toFixed(1)}</div><div className="bmi-gauge" style={{ background: 'linear-gradient(90deg, var(--info) 0%, var(--info) 14%, var(--success) 14%, var(--success) 40%, var(--warning) 40%, var(--warning) 60%, var(--danger) 60%, var(--danger) 100%)' }}><div className="bmi-marker" style={{ left: `${bmiPct}%` }} /></div><div className="bmi-scale" style={{ position: 'relative', height: 16 }}>{[[15, 0], [18.5, 14], [25, 40], [30, 60], [40, 100]].map(([label, position]) => <span key={label} style={{ position: 'absolute', left: `${position}%`, transform: position === 0 ? 'none' : position === 100 ? 'translateX(-100%)' : 'translateX(-50%)' }}>{label}</span>)}</div><div className="hint">Healthy: 18.5–24.9</div><div className="mt-16"><strong>{displayWeight(metric.weight_kg, unit)} {unit === 'metric' ? 'kg' : 'lbs'}</strong><span className="muted"> · {data.latest_metric ? dateValue(data.latest_metric.recorded_at) : 'No measurement yet'}</span></div></div></div></div>
        <div className="card" data-topic="activity"><div className="card-header"><div className="card-title"><span className="topic-dot" />This week's activity</div><span className="badge badge-success">{thisWeek.length} · {totalMinutes} min</span></div>{activityRows.length ? activityRows.map(([type, stats]) => <div className="activity-type-row" key={type}><span className="activity-type-icon">{activityIcons[type] || '➕'}</span><span className="activity-type-label">{type[0].toUpperCase() + type.slice(1)}</span><div className="activity-type-stats"><span><span className="activity-type-count">{stats.count}</span> session{stats.count > 1 ? 's' : ''}</span><span><span className="activity-type-count">{stats.minutes}</span> min</span></div></div>) : <div className="empty" style={{ padding: 16 }}><div className="empty-icon">🏃</div>No activity this week</div>}</div>
        <div className="card" data-topic="lifestyle"><div className="card-header"><div className="card-title"><span className="topic-dot" />Health habits</div></div><div className="habits-grid">{habitSpecs.map(([key, icon, label, unitName, target, topic]) => { const habit = data.habit_averages?.[key]; const percent = habit == null || !target ? 0 : Math.min(100, habit / target * 100); return <div className="habit-stat" data-topic={topic} key={key}><div className="habit-stat-header"><span className="habit-stat-icon">{icon}</span><span className="habit-stat-label">{label}</span></div><div><span className="habit-stat-value">{habit == null ? '—' : habit.toFixed(1)}</span><span className="habit-stat-unit">{habit == null ? 'No logs yet' : `${unitName}/day`}</span></div><div className="habit-stat-target">Target: {target} {unitName}</div><div className="habit-progress-bar"><div className="habit-progress-fill" style={{ width: `${percent}%`, background: 'var(--t-lifestyle)' }} /></div></div> })}</div></div>
      </div>
      <div className="card mb-24" data-topic="goals">
        <div className="card-header">
          <div className="card-title"><span className="topic-dot" />Goals progress</div>
          {(goals.length > 0 || dashboardNutritionProgress) && <button className="btn btn-ghost btn-sm" onClick={() => onNavigate?.('progress')}>Details →</button>}
        </div>
        <div className="goals-progress-grid">
          {goals.length ? goals.map((goal) => {
            const color = goal.key === 'weight_loss' || goal.key === 'muscle_gain' ? '#3b82f6' : goal.key === 'habits' ? '#a855f7' : '#10b981'
            const summary = goal.parts.map((part) => part.metric === 'weight_kg' ? `${displayWeight(part.start, unit)} → ${displayWeight(part.target, unit)} ${unit === 'metric' ? 'kg' : 'lbs'}` : `${Number(part.start).toFixed(1)} → ${Number(part.target).toFixed(1)}`).join(' · ')
            return <div className="goal-progress-item" data-topic={goal.key} key={goal.key}>
              <div className="goal-progress-header"><span className="goal-progress-label">{goal.label}</span><span className="goal-progress-pct" style={{ color }}>{goal.progress}%</span></div>
              <div className="goal-segmented-bar">{goal.segments.map((segment, index) => <div className="goal-segment" key={index}><div className="goal-segment-fill" style={{ width: `${segment}%`, background: color }} /></div>)}</div>
              <div className="goal-progress-meta"><span>{summary}</span><span>Milestones {goal.milestones_reached}/{goal.milestones_total}</span></div>
              {goal.parts.length > 1 && <div className="flex gap-8 mt-8 wrap">{goal.parts.map((part) => <span className="badge badge-muted" key={part.metric}>{goalPartLabel(part.metric)} <strong>{Number(part.current).toFixed(part.metric.includes('minutes') ? 0 : 1)}{part.metric.includes('minutes') ? ' min' : part.metric === 'sleep_hours' ? ' h' : ''}</strong></span>)}</div>}
            </div>
          }) : null}
          {dashboardNutritionProgress ? <div className="goal-progress-item" data-topic="nutrition">
            <div className="goal-progress-header"><span className="goal-progress-label">Nutrition</span><span className="goal-progress-pct" style={{ color: 'var(--t-nutrition)' }}>{dashboardNutritionProgress.percent}%</span></div>
            <div className="goal-segmented-bar">{dashboardNutritionProgress.segments.map((width: number, segment: number) => <span className="goal-segment" key={segment}><span className="goal-segment-fill" style={{ display: 'block', width: `${width}%`, background: 'var(--t-nutrition)' }} /></span>)}</div>
            <div className="goal-progress-meta"><span>Average of calories, macros &amp; micros</span><span>Milestones {dashboardNutritionProgress.milestones_reached}/{dashboardNutritionProgress.milestones_total}</span></div>
            <div className="goal-fitness-metrics"><span className="goal-fitness-metric">CALORIES <b className="goal-fitness-metric-value">{dashboardNutritionProgress.calories_percent == null ? '—' : `${dashboardNutritionProgress.calories_percent}%`}</b></span><span className="goal-fitness-metric">MACROS <b className="goal-fitness-metric-value">{dashboardNutritionProgress.macros_percent == null ? '—' : `${dashboardNutritionProgress.macros_percent}%`}</b></span><span className="goal-fitness-metric">MICROS <b className="goal-fitness-metric-value">{dashboardNutritionProgress.micronutrients_percent == null ? '—' : `${dashboardNutritionProgress.micronutrients_percent}%`}</b></span></div>
          </div> : <div className="goal-progress-item" data-topic="nutrition">
            <div className="goal-progress-header"><span className="goal-progress-label">Nutrition</span></div>
            <div className="nutrition-empty"><span>{dashboardNutritionPeriod.logged_days ? 'Nutrition targets unavailable.' : 'No nutrition data.'}</span></div>
          </div>}
          {!goals.length && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 24, width: '100%', gridColumn: '1 / -1', padding: 24, borderRadius: 'var(--radius)', background: 'var(--surface-2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18, minWidth: 220, flex: '1 1 320px' }}><span style={{ fontSize: 40 }} aria-hidden="true">🎯</span><div><strong style={{ display: 'block', fontSize: 17 }}>Choose your first focus</strong><p className="muted" style={{ margin: '6px 0 0' }}>Set a goal in your Health Profile and your progress will appear here.</p></div></div>
            <button className="btn btn-primary" onClick={() => onNavigate?.('health_profile', 'fitness-goals')}>Explore fitness goals <span aria-hidden="true">→</span></button>
          </div>}
        </div>
      </div>
      <section className="card dashboard-nutrition-card mb-24" data-topic="nutrition">
        <div className="card-header"><div><div className="card-title"><span className="topic-dot" />Today's nutrition</div>{nutrition.meals?.length > 0 && <div className="card-sub">Daily meal progress is part of your Health Dashboard.</div>}</div>{nutrition.meals?.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => onNavigate?.('progress')}>Nutrition progress →</button>}</div>
        {nutrition.meals?.length ? <>
          <div className="dashboard-nutrition-summary">{dashboardNutritionMetrics.map((item) => {
            const calorieStatus = Number(item.percent || 0) < 90 ? 'below' : Number(item.percent || 0) > 110 ? 'above' : 'on-target'
            return <div className="dashboard-nutrition-stat" key={item.key}>
            <span>{item.label}</span>
            <strong>{Number(item.amount || 0).toFixed(item.key === 'calories' ? 0 : 1)} / {item.target == null ? '—' : Number(item.target).toFixed(0)} {item.unit}{item.percent == null ? '' : ` · ${Math.round(item.percent)}%`}</strong>
            <div className="nutrition-progress-track"><div className="nutrition-progress-fill" data-status={item.key === 'calories' ? calorieStatus : undefined} style={{ width: `${Math.min(100, Number(item.percent || 0))}%` }} /></div>
            {item.key === 'calories' && item.percent != null && <span className={`badge ${calorieStatus === 'on-target' ? 'badge-success' : calorieStatus === 'below' ? 'badge-warning' : 'badge-danger'}`}>{calorieStatus === 'below' ? 'Below target' : calorieStatus === 'above' ? 'Above target' : 'Near target'}</span>}
          </div>})}</div>
          <details className="dashboard-meals-details"><summary>Logged meals ({nutrition.meals.length})</summary><div className="dashboard-meal-list">{nutrition.meals.map((meal) => {
            const proteinPercent = percentOfTarget(meal.nutrition?.protein, nutrition.targets?.protein)
            const carbsPercent = percentOfTarget(meal.nutrition?.carbs, nutrition.targets?.carbs)
            const fatsPercent = percentOfTarget(meal.nutrition?.fats, nutrition.targets?.fats)
            return <div className="dashboard-meal-row" key={meal.id}><div><strong>{meal.title}</strong><span>{meal.meal_type} · {timeValue(meal.logged_at, data.profile?.extra?.timezone)} · {Number(meal.servings).toFixed(1)} serving{Number(meal.servings) === 1 ? '' : 's'}</span><span>{Number(meal.nutrition?.protein || 0).toFixed(1)} g protein{proteinPercent == null ? '' : ` (${proteinPercent}% daily target)`} · {Number(meal.nutrition?.carbs || 0).toFixed(1)} g carbs{carbsPercent == null ? '' : ` (${carbsPercent}% daily target)`} · {Number(meal.nutrition?.fats || 0).toFixed(1)} g fat{fatsPercent == null ? '' : ` (${fatsPercent}% daily target)`}</span></div><strong>{Math.round(meal.nutrition?.calories || 0)} kcal</strong></div>
          })}</div></details>
        </> : <div className="nutrition-empty"><span>No nutrition data today.</span></div>}
        {nutrition.meals?.length > 0 && <div className="flex gap-8 center wrap mt-16"><span className="card-sub">Targets use your saved weight goal, BMI, and activity level.</span><button className="btn btn-ghost btn-sm" onClick={() => onNavigate?.('health_profile', 'nutrition-targets')}>Review nutrition preferences</button></div>}
      </section>
      <div className="card mb-24"><div className="card-header"><div className="card-title">🏆 Achievements</div><span className="badge badge-success">{unlocked}/{achievements.length} unlocked</span></div><div className="ach-bar">{achievements.map((achievement) => <span className={`ach-pill ${achievement.reached ? 'reached' : ''}`} data-topic={achievement.topic} data-tip={achievement.description} title={achievement.reached && achievement.achieved_at ? `Unlocked ${new Date(achievement.achieved_at).toISOString().slice(0, 10)}` : achievement.description} aria-label={`${achievement.title}: ${achievement.reached ? 'unlocked' : 'locked'}. ${achievement.description}`} key={achievement.id}>{achievement.reached ? '' : <span className="ap-lock">🔒</span>}<span className="ap-ico">{achievement.icon}</span>{achievement.title}</span>)}</div></div>
      <div className="ai-section">
        <div className="ai-head">
          <div className="ai-title"><span className="ai-title-icon">✨</span> AI Insights</div>
          <div className="flex gap-8 center wrap">
            <span className="badge badge-muted">{dateRange}</span>
            <button className={`ai-refresh-btn${aiLoading ? ' refreshing' : ''}`} onClick={refreshAi} disabled={aiLoading} aria-busy={aiLoading}>
              <span className="refresh-icon">↺</span> {aiLoading ? 'Refreshing…' : 'Refresh AI'}
            </button>
          </div>
        </div>
        <AiAttribution metadata={aiMetadata} />
        <div id="ai-summary-container">
          {aiLoading ? <div className="ai-summary-skeleton" aria-label="Generating AI insights"><div className="ai-skeleton-line tall" /><div className="ai-skeleton-line" /><div className="ai-skeleton-line medium" /></div> : selectedSummary || progressEval ? <div className="ai-summary">
            <div className="flex gap-8 center wrap" style={{ justifyContent: 'space-between' }}><strong>{summaryPeriod === 'monthly' ? 'Monthly health summary' : 'Weekly health summary'}</strong><div className="compare-toggle"><button className={summaryPeriod === 'weekly' ? 'active' : ''} aria-pressed={summaryPeriod === 'weekly'} onClick={() => setSummaryPeriod('weekly')}>Weekly</button><button className={summaryPeriod === 'monthly' ? 'active' : ''} aria-pressed={summaryPeriod === 'monthly'} onClick={() => setSummaryPeriod('monthly')}>Monthly</button></div></div>
            {selectedSummary && <p><strong>{summaryPeriod === 'monthly' ? 'Monthly summary:' : 'Status analysis:'}</strong> {selectedSummary.observation}</p>}
            {progressEval && <p><strong>Progress evaluation:</strong> {progressEval.observation}</p>}
          </div> : aiRecommendations.length ? <div className="ai-summary"><strong>{summaryPeriod === 'monthly' ? 'Monthly health summary' : 'Weekly health summary'}</strong><div className="compare-toggle"><button className={summaryPeriod === 'weekly' ? 'active' : ''} onClick={() => setSummaryPeriod('weekly')}>Weekly</button><button className={summaryPeriod === 'monthly' ? 'active' : ''} onClick={() => setSummaryPeriod('monthly')}>Monthly</button></div><br />AI recommendations are available below.</div> : <div className="ai-summary">No insights yet.</div>}
        </div>
        <div className="ai-insights-grid" id="ai-recs-container">
          {aiLoading ? <div className="ai-rec"><div className="ai-priority-dot low" /><div className="ai-rec-body"><div className="ai-skeleton-line" /><div className="ai-skeleton-line medium" /></div></div> : aiRecommendations.length ? aiRecommendations.map((recommendation) => {
            const hasDetails = Boolean(recommendation.observation || recommendation.impact)
            const expanded = expandedAiId === recommendation.id
            const goalClass = recommendation.goal_category === 'activity_level' ? 'activity' : recommendation.goal_category
            return <div className={`ai-rec${expanded ? ' expanded' : ''}`} data-topic={recommendation.topic} key={recommendation.id}>
              <div className={`ai-priority-dot ${recommendation.priority}`} />
              <div className="ai-rec-body">
                <div className="ai-rec-header" role={hasDetails ? 'button' : undefined} tabIndex={hasDetails ? 0 : undefined} aria-expanded={hasDetails ? expanded : undefined} aria-controls={hasDetails ? `ai-rec-details-${recommendation.id}` : undefined} onClick={hasDetails ? () => setExpandedAiId(expanded ? null : recommendation.id) : undefined} onKeyDown={hasDetails ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setExpandedAiId(expanded ? null : recommendation.id) } } : undefined}>
                  <div className="ai-rec-content">
                    <div className="ai-rec-title">{recommendation.title}<span className={`badge ${recommendation.priority === 'high' ? 'badge-danger' : recommendation.priority === 'medium' ? 'badge-warning' : 'badge-info'}`}>{recommendation.priority}</span>{recommendation.goal_category && <span className={`ai-goal-capsule ${goalClass}`}>{aiGoalLabels[recommendation.goal_category] || recommendation.goal_category}</span>}</div>
                    <div className="ai-rec-text">{recommendation.body}</div>
                  </div>
                  {hasDetails && <span className="ai-rec-expand-icon">▼</span>}
                </div>
                {hasDetails && <div className="ai-rec-details" id={`ai-rec-details-${recommendation.id}`} aria-hidden={!expanded}>
                  {recommendation.observation && <p><strong>Finding:</strong> {recommendation.observation}</p>}
                  {recommendation.impact && <p><strong>Impact:</strong> {recommendation.impact}</p>}
                </div>}
              </div>
            </div>
          }) : null}
        {aiLoading ? <article className="ai-rec nutrition-ai-card" data-topic="nutrition"><div className="ai-priority-dot medium" /><div className="ai-rec-body"><div className="ai-skeleton-line" /><div className="ai-skeleton-line medium" /></div></article> : nutritionAnalysis ? <article className={`ai-rec nutrition-ai-card${nutritionAiExpanded ? ' expanded' : ''}`} data-topic="nutrition">
          <div className="ai-priority-dot medium" />
          <div className="ai-rec-body">
            <button className="ai-rec-header" type="button" aria-expanded={nutritionAiExpanded} aria-controls="nutrition-ai-details-dashboard" onClick={() => setExpandedAiId(nutritionAiExpanded ? null : 'nutrition-analysis')}>
              <div className="ai-rec-content">
                <div className="ai-rec-title">AI-driven nutrition analysis <span className="badge badge-info">nutrition</span></div>
                <div className="ai-rec-text">{nutritionAnalysis.highlights?.macronutrient_balance || ''}</div>
              </div>
              {nutritionAnalysis && <span className="ai-rec-expand-icon">▼</span>}
            </button>
            <div className="ai-rec-details" id="nutrition-ai-details-dashboard" aria-hidden={!nutritionAiExpanded}>
              <div className="nutrition-insight-grid">
                <section className="nutrition-insight-card" aria-label="Nutritional highlights">
                  <h4>Nutritional highlights</h4>
                  {nutritionHighlights.length > 0 && <ul>{nutritionHighlights.map((item) => <li key={item.label}><strong>{item.label}:</strong> {item.text}</li>)}</ul>}
                </section>
                <section className="nutrition-insight-card" aria-label="Improvement suggestions">
                  <h4>Improvement suggestions</h4>
                  {nutritionSuggestions.length > 0 && <ul>{nutritionSuggestions.map((item) => <li key={item.label}><strong>{item.label}:</strong> {item.text}</li>)}</ul>}
                </section>
              </div>
            </div>
          </div>
        </article> : null}
        </div>
      </div>
    </main>
    <footer className="footer"><span>WellnessAI</span></footer>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal === 'weight'}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    <NutritionLogModal open={modal === 'nutrition'} timezone={data.profile?.extra?.timezone} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/nutrition-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
    <span hidden>{user.display_name || user.email}</span>
  </>
}

export default Dashboard
