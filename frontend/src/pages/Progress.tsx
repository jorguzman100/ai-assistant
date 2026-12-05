// Show saved health progress with browser-rendered charts and record-based comparisons
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api'
import { errorMessage, errorStatus } from '../types'
import type { ApiObject, GoalProgress, ProgressData, ProgressProps, UnitPreference } from '../types'
import ActivityLogModal from '../components/ActivityLogModal'
import LifestyleLogModal from '../components/LifestyleLogModal'
import NutritionLogModal from '../components/NutritionLogModal'
import WeightLogModal from '../components/WeightLogModal'
import AiAttribution from '../components/AiAttribution'

const ranges: Array<{ days: number; label: string }> = [{ days: 7, label: '7d' }, { days: 30, label: '30d' }, { days: 60, label: '60d' }, { days: 90, label: '90d' }, { days: 365, label: 'Year' }, { days: 0, label: 'All' }]
const topics = [{ key: 'bmi', goal: 'weight_loss', label: 'Weight loss' }, { key: 'activity', goal: 'activity', label: 'Activity' }, { key: 'muscle_gain', goal: 'muscle_gain', label: 'Muscle gain' }, { key: 'endurance', goal: 'endurance', label: 'Endurance' }, { key: 'lifestyle', goal: 'habits', label: 'Habits' }]
const goalPartLabels: Record<string, string> = { strength_pushups: 'PUSHUPS', strength_squats: 'SQUATS', endurance_run_minutes: 'RUN', endurance_walk_minutes: 'WALK', weekly_activity_sessions: 'SESSIONS', weekly_activity_minutes: 'MINUTES', sleep_hours: 'SLEEP', water_glasses: 'WATER', outdoor_minutes: 'OUTDOORS', meditation_minutes: 'MEDITATION' }

type HabitKey = 'sleep_hours' | 'water_glasses' | 'meditation_minutes' | 'outdoor_minutes'
type ChartInstance = { destroy: () => void }
type ChartConstructor = new (canvas: HTMLCanvasElement, config: ApiObject) => ChartInstance

function asDate(value: string | number | Date) { return new Date(value) }
function dateLabel(value: string | number | Date) { return asDate(value).toISOString().slice(0, 10) }
function weightValue(value: number | string, unit: UnitPreference) { return unit === 'imperial' ? Number(value) * 2.20462 : Number(value) }
function weightUnit(unit: UnitPreference) { return unit === 'imperial' ? 'lbs' : 'kg' }
function number(value: number | string | null | undefined, digits = 1) { return Number(Number(value || 0).toFixed(digits)) }
function chartLibrary(): ChartConstructor | undefined { return (window as Window & { Chart?: ChartConstructor }).Chart }
function habitGoalTarget(data: ProgressData | null, metric: HabitKey) {
  const profileFields: Record<HabitKey, string> = { sleep_hours: 'avg_sleep_hours', water_glasses: 'water_goal_glasses', meditation_minutes: 'meditation_minutes', outdoor_minutes: 'outdoor_minutes' }
  const defaults: Record<HabitKey, number> = { sleep_hours: 8, water_glasses: 8, meditation_minutes: 15, outdoor_minutes: 30 }
  const goal = (data?.goals || []).find((item) => item.status === 'active' && item.topic === 'habits' && (item.component_key || item.metric) === metric)
  return Number(goal?.target_value ?? data?.profile?.[profileFields[metric]] ?? defaults[metric])
}

// Render grouped goal progress with the existing Dashboard calculation values
function GoalProgressGroup({ goal, unit }: { goal: GoalProgress; unit: UnitPreference }) {
  const color = goal.key === 'weight_loss' || goal.key === 'muscle_gain' ? '#3b82f6' : goal.key === 'habits' ? '#a855f7' : '#10b981'
  const label = goal.key === 'activity_level' ? 'Activity level this week' : goal.label
  const summary = goal.parts.map((part) => part.metric === 'weight_kg' ? `${number(weightValue(part.start, unit))} → ${number(weightValue(part.target, unit))} ${weightUnit(unit)}` : `${Number(part.start).toFixed(1)} → ${Number(part.target).toFixed(1)}`).join(' · ')
  return <div className="goal-progress-item" data-topic={goal.key}>
    <div className="goal-progress-header"><span className="goal-progress-label">{label}</span><span className="goal-progress-pct" style={{ color }}>{goal.progress}%</span></div>
    <div className="goal-segmented-bar">{goal.segments.map((segment, index) => <div className="goal-segment" key={index}><div className="goal-segment-fill" style={{ width: `${segment}%`, background: color }} /></div>)}</div>
    <div className="goal-progress-meta"><span>{summary}</span><span>Milestones {goal.milestones_reached}/{goal.milestones_total}</span></div>
    {goal.parts.length > 1 && <div className="flex gap-8 mt-8 wrap">{goal.parts.map((part) => <span className="badge badge-muted" key={part.metric}>{goalPartLabels[part.metric]} <strong>{Number(part.current).toFixed(part.metric.includes('minutes') ? 0 : 1)}{part.metric.includes('minutes') ? ' min' : part.metric === 'sleep_hours' ? ' h' : ''}</strong></span>)}</div>}
  </div>
}

// Compare saved nutrition averages for the selected current and previous periods
function NutritionPeriodComparison({ current, previous, targets }: { current: ApiObject; previous: ApiObject; targets: ApiObject }) {
  const macros = [
    { key: 'calories', label: 'Calories', unit: 'kcal', current: current.averages?.calories, previous: previous.averages?.calories },
    { key: 'protein', label: 'Protein', unit: 'g', current: current.averages?.protein, previous: previous.averages?.protein },
    { key: 'carbs', label: 'Carbs', unit: 'g', current: current.averages?.carbs, previous: previous.averages?.carbs },
    { key: 'fats', label: 'Fats', unit: 'g', current: current.averages?.fats, previous: previous.averages?.fats },
  ]
  const micros = (targets.micronutrients || []).filter((target: ApiObject) => target.target != null).map((target: ApiObject) => ({
    key: target.key,
    label: target.label,
    unit: '%',
    current: current.averages?.micronutrients?.[target.key]?.percent,
    previous: previous.averages?.micronutrients?.[target.key]?.percent,
  }))
  const hasMacroData = Boolean(current.logged_days || previous.logged_days)
  const hasMicroData = micros.some((item: ApiObject) => item.current != null || item.previous != null)
  const formatValue = (value: number | string | null | undefined) => value == null ? '—' : Math.round(Number(value)).toLocaleString()
  const comparisonItem = (item: ApiObject) => {
    const max = Math.max(Number(item.previous) || 0, Number(item.current) || 0, 1)
    return <div className={item.unit === '%' ? 'nutrition-micro-item' : `nutrition-period-item nutrition-${item.key}`} key={item.key}>
      <span className="compare-bar-value">{formatValue(item.previous)} · {formatValue(item.current)} {item.unit}</span>
      <div className="compare-bar-pair">
        {(['previous', 'current'] as const).map((period) => {
          const value = item[period]
          return <span className={`compare-bar ${period}`} key={period} title={value == null ? `No ${period} records` : `${period === 'previous' ? 'Previous' : 'Current'}: ${Math.round(Number(value))} ${item.unit}`} style={{ height: value == null ? 0 : `${Math.max(3, Number(value) / max * 48)}px`, visibility: value == null ? 'hidden' : 'visible' }} />
        })}
      </div>
      <span className="compare-bar-label">{item.label}</span>
    </div>
  }

  return <div className="compare-item-enhanced nutrition-compare-item" data-topic="nutrition">
    <div className="ci-label">🥗 Nutrition</div>
    {!hasMacroData ? <div className="nutrition-empty"><span>No nutrition data in these periods.</span></div> : <>
      <section className="nutrition-comparison-section nutrition-comparison-macro">
        <div className="nutrition-micro-heading">Macros intake</div>
        <div className="nutrition-period-grid">{macros.map(comparisonItem)}</div>
      </section>
      {hasMicroData && <section className="nutrition-comparison-section nutrition-comparison-micro">
        <div className="nutrition-micro-heading">Micros intake as percent of target value</div>
        <div className="nutrition-micro-grid">{micros.map(comparisonItem)}</div>
      </section>}
      <div className="nutrition-period-legend"><span><i className="compare-period-swatch previous" />Previous period</span><span><i className="compare-period-swatch current" />Current period</span></div>
    </>}
  </div>
}

// Load the Chart.js browser build used by the app

function Progress({ dataVersion, onDataChanged }: ProgressProps) {
  const [data, setData] = useState<ProgressData | null>(null)
  const [goalProgress, setGoalProgress] = useState<GoalProgress[]>([])
  const [dashboardNutrition, setDashboardNutrition] = useState<ApiObject | null>(null)
  const [goalProgressReady, setGoalProgressReady] = useState(false)
  const [goalError, setGoalError] = useState('')
  const [error, setError] = useState('')
  const [range, setRange] = useState(30)
  const [compare, setCompare] = useState('weekly')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [modal, setModal] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [expandedAiId, setExpandedAiId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [chartReady, setChartReady] = useState(Boolean(chartLibrary()))
  const wellnessCanvas = useRef<HTMLCanvasElement | null>(null)
  const weightCanvas = useRef<HTMLCanvasElement | null>(null)
  const radarCanvas = useRef<HTMLCanvasElement | null>(null)
  const nutritionCanvas = useRef<HTMLCanvasElement | null>(null)
  const nutritionMicroCanvas = useRef<HTMLCanvasElement | null>(null)
  const macroCanvas = useRef<HTMLCanvasElement | null>(null)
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

  async function refreshAi() {
    setAiLoading(true)
    try {
      const result = await api<ApiObject>('/api/ai/refresh', { method: 'POST', timeout: 300000 })
      setData((current) => current ? { ...current, insights: result.insights || [], recommendations: result.recommendations || [], ai_metadata: result.metadata || null, nutrition_analysis: result.nutrition_analysis || null } : current)
      setToast(result.available ? 'AI insights refreshed' : 'AI is temporarily unavailable. Showing cached insights.')
    } catch (requestError) {
      setToast(errorStatus(requestError) === 403 || errorStatus(requestError) === 429 ? errorMessage(requestError) : 'AI is temporarily unavailable. Showing cached insights.')
    } finally {
      setAiLoading(false)
      window.setTimeout(() => setToast(''), 4000)
    }
  }
  useEffect(() => {
    let active = true
    setData(null)
    setGoalProgress([])
    setDashboardNutrition(null)
    setGoalProgressReady(false)
    setGoalError('')
    setError('')
    api<ProgressData>('/api/progress').then((result) => { if (active) setData(result) }).catch((requestError) => { if (active) setError(errorMessage(requestError)) })
    api<ApiObject>('/api/dashboard').then((dashboard) => { if (active) { setGoalProgress(dashboard.goal_progress || []); setDashboardNutrition(dashboard.nutrition || null); setGoalProgressReady(true) } }).catch((requestError) => { if (active) { setGoalError(errorMessage(requestError)); setGoalProgressReady(true) } })
    return () => { active = false }
  }, [dataVersion])
  useEffect(() => {
    if (chartLibrary()) { setChartReady(true); return }
    const script = document.createElement('script')
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'
    script.onload = () => setChartReady(true)
    script.onerror = () => setError('Could not load charts. Check your connection and refresh.')
    document.head.appendChild(script)
    return () => { if (script.parentNode) script.parentNode.removeChild(script) }
  }, [])

  const [now] = useState(() => new Date())
  const progressEnd = now
  const nutrition = dashboardNutrition || {}
  const nutritionComparison = nutrition.periods?.[compare] || {}
  const comparisonNutritionCurrent = nutritionComparison.current || {}
  const comparisonNutritionPrevious = nutritionComparison.previous || {}
  const nutritionDays = useMemo(() => {
    const days = nutrition.daily || []
    if (!nutrition.today) return days
    const periodDays = compare === 'weekly' ? 7 : 30
    const start = new Date(`${nutrition.today}T00:00:00Z`)
    start.setUTCDate(start.getUTCDate() - periodDays + 1)
    const firstDate = start.toISOString().slice(0, 10)
    return days.filter((item: ApiObject) => item.date >= firstDate && item.date <= nutrition.today)
  }, [nutrition.daily, nutrition.today, compare])
  const selectedNutritionPeriod = nutrition.periods?.[compare]?.current || {}
  const nutritionGoalProgress = selectedNutritionPeriod.goal_progress || null
  const nutritionAnalysis = data?.nutrition_analysis || null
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

  const filteredMetrics = useMemo(() => {
    if (!data) return []
    const earliest = range === 0 ? null : new Date(progressEnd.getTime() - range * 86400000)
    return data.metrics.filter((metric) => asDate(metric.recorded_at) <= progressEnd && (!earliest || asDate(metric.recorded_at) >= earliest))
  }, [data, range, progressEnd])
  const goals = data?.goals || []
  const weightGoal = goals.find((goal) => goal.status === 'active' && (goal.component_key || goal.metric) === 'weight_kg')
  const wellnessGoal = goals.find((goal) => goal.status === 'active' && (goal.component_key || goal.metric) === 'wellness_score')
  const targetWeightRaw = weightGoal?.target_value ?? data?.profile?.target_weight_kg
  const periodLength = compare === 'weekly' ? 7 : 30
  const currentStart = new Date(progressEnd.getTime() - (periodLength - 1) * 86400000)
  const previousStart = new Date(progressEnd.getTime() - (periodLength * 2 - 1) * 86400000)
  const currentActivities = (data?.activities || []).filter((item) => asDate(item.performed_at) >= currentStart && asDate(item.performed_at) <= progressEnd)
  const previousActivities = (data?.activities || []).filter((item) => asDate(item.performed_at) >= previousStart && asDate(item.performed_at) < currentStart)
  const currentHabits = (data?.habits || []).filter((item) => asDate(item.logged_at) >= currentStart && asDate(item.logged_at) <= progressEnd)
  const previousHabits = (data?.habits || []).filter((item) => asDate(item.logged_at) >= previousStart && asDate(item.logged_at) < currentStart)
  const selectedRange = useMemo(() => {
    const dates = [...(data?.activities || []).map((item) => item.performed_at), ...(data?.habits || []).map((item) => item.logged_at)].map(asDate).filter((date) => !Number.isNaN(date.getTime()))
    const start = range === 0 ? new Date(dates.length ? Math.min(...dates.map((date) => date.getTime())) : progressEnd.getTime()) : new Date(progressEnd.getTime() - range * 86400000)
    const days = range || Math.max(1, Math.ceil((progressEnd.getTime() - start.getTime()) / 86400000))
    return { start, days }
  }, [data, range, progressEnd])
  const selectedRangeActivities = useMemo(() => (data?.activities || []).filter((item) => asDate(item.performed_at) >= selectedRange.start && asDate(item.performed_at) <= progressEnd), [data, selectedRange, progressEnd])
  const selectedRangeHabits = useMemo(() => (data?.habits || []).filter((item) => asDate(item.logged_at) >= selectedRange.start && asDate(item.logged_at) <= progressEnd), [data, selectedRange, progressEnd])
  const selectedRangeActivityDays = new Set(selectedRangeActivities.map((item) => asDate(item.performed_at).toISOString().slice(0, 10))).size

  function periodStats(activityRows: ApiObject[], habitRows: ApiObject[]) {
    const days = new Set(activityRows.map((item) => asDate(item.performed_at).toISOString().slice(0, 10))).size
    const minutes = activityRows.reduce((sum, item) => sum + Number(item.duration_minutes), 0)
    const habits: Record<string, number[]> = {}
    habitRows.forEach((item) => { habits[item.habit_type] = habits[item.habit_type] || []; habits[item.habit_type].push(Number(item.value)) })
    return { days, minutes, habits }
  }

  const currentStats = periodStats(currentActivities, currentHabits)
  const previousStats = periodStats(previousActivities, previousHabits)
  const activityDays = (items: ApiObject[]) => new Set(items.map((item) => asDate(item.performed_at).toISOString().slice(0, 10))).size
  const habitScore = (items: ApiObject[]) => {
    const targets = Object.fromEntries((['sleep_hours', 'water_glasses', 'meditation_minutes', 'outdoor_minutes'] as HabitKey[]).map((key) => [key, habitGoalTarget(data, key)]))
    const recognized = items.filter((item) => targets[item.habit_type])
    return recognized.length ? Math.round(recognized.reduce((sum, item) => sum + Math.min(100, Number(item.value) / targets[item.habit_type] * 100), 0) / recognized.length) : 0
  }
  const currentHabitScore = habitScore(currentHabits)
  const previousHabitScore = habitScore(previousHabits)
  const delta = (current: number, previous: number | null, lowerIsBetter = false) => {
    if (previous == null) return null
    if (previous == null || previous === 0) return null
    const change = Math.round((current - previous) / Math.abs(previous) * 100)
    if (!change) return { value: 0, label: 'on track', className: 'is-neutral' }
    const good = lowerIsBetter ? change < 0 : change > 0
    return { value: Math.abs(change), label: good ? 'ahead' : 'behind', className: good ? 'is-up' : 'is-down' }
  }

  const profileHistory = data?.profile_history || []
  const currentWeight = [...(data?.metrics || [])].reverse().find((item) => item.weight_kg != null && asDate(item.recorded_at) >= currentStart && asDate(item.recorded_at) <= progressEnd)?.weight_kg
  const previousWeight = [...(data?.metrics || [])].reverse().find((item) => item.weight_kg != null && asDate(item.recorded_at) >= previousStart && asDate(item.recorded_at) < currentStart)?.weight_kg
  const comparisonItems = [
    { title: '⚖️ Weight loss', topic: 'bmi', entries: currentWeight != null || previousWeight != null ? [{ label: weightUnit(unit), current: currentWeight == null ? null : number(weightValue(currentWeight, unit)), previous: previousWeight == null ? null : number(weightValue(previousWeight, unit)) }] : [], down: true },
    { title: '💪 Muscle gain', topic: 'activity', entries: ['strength_pushups', 'strength_squats'].map((key) => { const current = [...profileHistory].reverse().find((item) => asDate(item.recorded_at) >= currentStart && asDate(item.recorded_at) <= progressEnd && item.profile_snapshot?.[key] != null); const old = [...profileHistory].reverse().find((item) => asDate(item.recorded_at) >= previousStart && asDate(item.recorded_at) < currentStart && item.profile_snapshot?.[key] != null); return { label: key === 'strength_pushups' ? 'Pushups' : 'Squats', current: current ? number(current.profile_snapshot[key], 0) : null, previous: old ? number(old.profile_snapshot[key], 0) : null } }).filter((entry) => entry.current != null || entry.previous != null), down: false },
    { title: '🏃 Endurance', topic: 'activity', entries: ['endurance_walk_minutes', 'endurance_run_minutes'].map((key) => { const current = [...profileHistory].reverse().find((item) => asDate(item.recorded_at) >= currentStart && asDate(item.recorded_at) <= progressEnd && item.profile_snapshot?.[key] != null); const old = [...profileHistory].reverse().find((item) => asDate(item.recorded_at) >= previousStart && asDate(item.recorded_at) < currentStart && item.profile_snapshot?.[key] != null); return { label: key.includes('walk') ? 'Walk min' : 'Run min', current: current ? number(current.profile_snapshot[key], 0) : null, previous: old ? number(old.profile_snapshot[key], 0) : null } }).filter((entry) => entry.current != null || entry.previous != null), down: false },
    { title: '📅 Activity level', topic: 'activity', entries: currentActivities.length || previousActivities.length ? [{ label: 'Days', current: currentActivities.length ? currentStats.days : null, previous: previousActivities.length ? activityDays(previousActivities) : null }, { label: 'Duration', current: currentActivities.length ? currentStats.minutes : null, previous: previousActivities.length ? previousStats.minutes : null }] : [], down: false },
    { title: '💧 Lifestyle', topic: 'lifestyle', entries: currentHabits.length || previousHabits.length ? [{ label: 'Score', current: currentHabits.length ? currentHabitScore : null, previous: previousHabits.length ? previousHabitScore : null }] : [], down: false },
  ]
  const latestScore = [...filteredMetrics].reverse().find((item) => item.wellness_score != null)?.wellness_score
  const wellnessTarget = wellnessGoal ? Number(wellnessGoal.target_value) : 80
  const wellnessStatus = latestScore == null ? null : Number(latestScore) > wellnessTarget ? { label: 'ahead', className: 'is-up' } : Number(latestScore) < wellnessTarget ? { label: 'behind', className: 'is-down' } : { label: 'on track', className: 'is-neutral' }
  const latestBmi = [...filteredMetrics].reverse().find((item) => item.bmi != null)?.bmi
  const bmiStatus = latestBmi == null ? null : Number(latestBmi) >= 18.5 && Number(latestBmi) < 25 ? { label: 'on track', className: 'is-neutral' } : { label: 'behind', className: 'is-down' }
  const activityStatus = data?.goal_milestone_statuses?.activity
  const lifestyleStatus = data?.goal_milestone_statuses?.lifestyle
  const statusCapsule = (status: ApiObject | null | undefined) => status && <span className={`ci-capsule ${status.className}`}>{status.label === 'behind' ? '↘' : status.label === 'ahead' ? '↗' : '→'} {status.label}</span>

  const heatmapDays = useMemo(() => {
    if (!data) return []
    const days = []
    for (const day = new Date(selectedRange.start); day <= progressEnd; day.setDate(day.getDate() + 1)) {
      const key = day.toISOString().slice(0, 10)
      const minutes = selectedRangeActivities.filter((item) => asDate(item.performed_at).toISOString().slice(0, 10) === key).reduce((sum, item) => sum + Number(item.duration_minutes), 0)
      days.push({ date: new Date(day), minutes })
    }
    return days
  }, [data, selectedRange, selectedRangeActivities, progressEnd])
  const heatMax = Math.max(1, ...heatmapDays.map((day) => day.minutes))
  const heatCellHeight = range <= 7 ? 42 : range <= 30 ? 32 : range <= 90 ? 24 : 18
  const heatGap = range <= 7 ? 8 : range <= 30 ? 6 : 4
  const heatmapWeeks = useMemo(() => {
    const weeks: Array<{ key: string; start: Date; days: Array<{ date: Date; minutes: number } | null> }> = []
    heatmapDays.forEach((day) => {
      const monday = new Date(day.date)
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
      const key = monday.toISOString().slice(0, 10)
      let week = weeks.find((item) => item.key === key)
      if (!week) {
        week = { key, start: monday, days: Array(7).fill(null) }
        weeks.push(week)
      }
      week.days[(day.date.getDay() + 6) % 7] = day
    })
    return weeks.map((week, index) => ({ ...week, monthStart: index === 0 || week.start.getMonth() !== weeks[index - 1].start.getMonth() }))
  }, [heatmapDays])
  const radar = useMemo(() => (['sleep_hours', 'water_glasses', 'meditation_minutes', 'outdoor_minutes'] as HabitKey[]).map((key) => {
    const values = selectedRangeHabits.filter((item) => item.habit_type === key).map((item) => Number(item.value))
    const goal = habitGoalTarget(data, key)
    return values.length && goal > 0 ? Math.min(100, values.reduce((sum, value) => sum + value, 0) / values.length / goal * 100) : null
  }).concat([selectedRangeActivities.length ? Math.min(100, selectedRangeActivityDays / selectedRange.days * 100) : null]), [data, goals, selectedRangeHabits, selectedRangeActivities, selectedRangeActivityDays, selectedRange])

  function insightFor(topic: typeof topics[number]) {
    const insightTopic = topic.goal === 'habits' ? 'lifestyle' : topic.key
    const recommendations = data?.recommendations || []
    const recommendation = recommendations.find((item) => item.goal_category === topic.goal) || recommendations.find((item) => item.topic === insightTopic)
    if (aiLoading) return <div className="ai-summary-skeleton" aria-label="Generating AI insights"><div className="ai-skeleton-line" /><div className="ai-skeleton-line medium" /></div>
    if (recommendation) {
      const hasDetails = Boolean(recommendation.observation || recommendation.impact)
      const expanded = expandedAiId === recommendation.id
      const goalClass = topic.goal === 'activity_level' ? 'activity' : topic.goal
      return <div className={`ai-rec${expanded ? ' expanded' : ''}`}>
        <div className={`ai-priority-dot ${recommendation.priority}`} />
        <div className="ai-rec-body">
          <div className="ai-rec-header" role={hasDetails ? 'button' : undefined} tabIndex={hasDetails ? 0 : undefined} aria-expanded={hasDetails ? expanded : undefined} aria-controls={hasDetails ? `progress-ai-rec-details-${recommendation.id}` : undefined} onClick={hasDetails ? () => setExpandedAiId(expanded ? null : recommendation.id) : undefined} onKeyDown={hasDetails ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setExpandedAiId(expanded ? null : recommendation.id) } } : undefined}>
            <div className="ai-rec-content">
              <div className="ai-rec-title">{recommendation.title}<span className={`badge ${recommendation.priority === 'high' ? 'badge-danger' : recommendation.priority === 'medium' ? 'badge-warning' : 'badge-info'}`}>{recommendation.priority}</span><span className={`ai-goal-capsule ${goalClass}`}>{topic.label}</span></div>
              <div className="ai-rec-text">{recommendation.body}</div>
            </div>
            {hasDetails && <span className="ai-rec-expand-icon">▼</span>}
          </div>
          {hasDetails && <div className="ai-rec-details" id={`progress-ai-rec-details-${recommendation.id}`} aria-hidden={!expanded}>
            {recommendation.observation && <p><strong>Finding:</strong> {recommendation.observation}</p>}
            {recommendation.impact && <p><strong>Impact:</strong> {recommendation.impact}</p>}
          </div>}
        </div>
      </div>
    }
    return null
  }

  // Use the app chart types, labels, targets, and colors
  useEffect(() => {
    const Chart = chartLibrary()
    if (!chartReady || !Chart || !data) return
    const charts: ChartInstance[] = []
    const scoreMetrics = filteredMetrics.filter((item) => item.wellness_score != null && item.score_components)
    const weightMetrics = filteredMetrics.filter((item) => item.weight_kg != null)
    const scoreWeights = data.score_weights || {}
    const labels = scoreMetrics.map((item) => dateLabel(item.recorded_at))
    const wellnessChart = {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: `BMI (${Math.round(Number(scoreWeights.bmi || 0) * 100)}%)`, data: scoreMetrics.map((item) => Number(item.score_components.bmi || 0) * Number(scoreWeights.bmi || 0)), borderColor: 'transparent', backgroundColor: 'rgba(59,130,246,.35)', fill: true, tension: 0.3, pointRadius: 0, stack: 'components' },
          { label: `Activity (${Math.round(Number(scoreWeights.activity || 0) * 100)}%)`, data: scoreMetrics.map((item) => Number(item.score_components.activity || 0) * Number(scoreWeights.activity || 0)), borderColor: 'transparent', backgroundColor: 'rgba(16,185,129,.35)', fill: true, tension: 0.3, pointRadius: 0, stack: 'components' },
          { label: `Progress (${Math.round(Number(scoreWeights.progress || 0) * 100)}%)`, data: scoreMetrics.map((item) => Number(item.score_components.progress || 0) * Number(scoreWeights.progress || 0)), borderColor: 'transparent', backgroundColor: 'rgba(245,158,11,.35)', fill: true, tension: 0.3, pointRadius: 0, stack: 'components' },
          { label: `Habits (${Math.round(Number(scoreWeights.habits || 0) * 100)}%)`, data: scoreMetrics.map((item) => Number(item.score_components.habits || 0) * Number(scoreWeights.habits || 0)), borderColor: 'transparent', backgroundColor: 'rgba(168,85,247,.35)', fill: true, tension: 0.3, pointRadius: 0, stack: 'components' },
          { label: `Nutrition (${Math.round(Number(scoreWeights.nutrition || 0) * 100)}%)`, data: scoreMetrics.map((item) => Number(item.score_components.nutrition || 0) * Number(scoreWeights.nutrition || 0)), borderColor: 'transparent', backgroundColor: 'rgba(236,72,153,.35)', fill: true, tension: 0.3, pointRadius: 0, stack: 'components' },
          { label: 'Total', data: scoreMetrics.map((item) => item.wellness_score), borderColor: '#f1f5f9', borderWidth: 2.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 3, pointHitRadius: 8, fill: false, stack: 'total' },
          { label: 'Target', data: scoreMetrics.map(() => wellnessGoal ? Number(wellnessGoal.target_value) : 80), borderColor: '#3b82f6', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5, stack: 'target' },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom', labels: { color: '#94a3b8', boxWidth: 12, font: { size: 11 }, usePointStyle: true } } }, scales: { y: { stacked: true, suggestedMin: 0, suggestedMax: 100, grid: { color: 'rgba(45,58,82,.5)' }, ticks: { color: '#94a3b8' } }, x: { grid: { color: 'rgba(45,58,82,.25)' }, ticks: { color: '#94a3b8' } } } },
    }
    if (wellnessCanvas.current) charts.push(new Chart(wellnessCanvas.current, wellnessChart))

    const weightLabels = weightMetrics.map((item) => dateLabel(item.recorded_at))
    const weights = weightMetrics.map((item) => number(weightValue(item.weight_kg, unit)))
    const bmis = weightMetrics.map((item) => Number(item.bmi || 0))
    const trend = (values: number[]) => values.length < 2 ? values.slice() : values.map((_, index) => values[0] + ((values[values.length - 1] - values[0]) * index / (values.length - 1)))
    const weightChart = {
      type: 'line',
      data: {
        labels: weightLabels,
        datasets: [
          { label: `Weight (${weightUnit(unit)})`, data: weights, borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,.15)', fill: true, tension: 0.45, pointRadius: 0, pointHoverRadius: 3, pointHitRadius: 8, borderWidth: 2.4, yAxisID: 'y' },
          { label: 'BMI', data: bmis, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,.10)', fill: true, tension: 0.45, pointRadius: 0, pointHoverRadius: 3, pointHitRadius: 8, borderWidth: 2, yAxisID: 'y1' },
          { label: 'Weight trend', data: trend(weights), borderColor: '#10b981', borderDash: [4, 4], pointRadius: 0, borderWidth: 1.6, yAxisID: 'y' },
          { label: 'BMI trend', data: trend(bmis), borderColor: '#10b981', borderDash: [4, 4], pointRadius: 0, borderWidth: 1.3, yAxisID: 'y1' },
          { label: 'Weight target', data: weightMetrics.map(() => targetWeightRaw == null ? null : weightValue(targetWeightRaw, unit)), borderColor: '#3b82f6', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.6, yAxisID: 'y' },
          { label: 'BMI target', data: weightMetrics.map(() => 24.9), borderColor: '#f59e0b', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.6, yAxisID: 'y1' },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom', labels: { color: '#94a3b8', boxWidth: 12, font: { size: 10 }, usePointStyle: true } } }, scales: { y: { position: 'left', title: { display: true, text: `Weight (${weightUnit(unit)})`, color: '#3b82f6' }, ticks: { color: '#3b82f6' }, grid: { color: 'rgba(45,58,82,.5)' } }, y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'BMI', color: '#f59e0b' }, ticks: { color: '#f59e0b' } }, x: { ticks: { color: '#94a3b8' } } } },
    }
    if (weightCanvas.current) charts.push(new Chart(weightCanvas.current, weightChart))

    const radarChart = {
      type: 'radar',
      data: { labels: ['Sleep', 'Water', 'Meditation', 'Outdoors', 'Activity'], datasets: [{ label: 'Selected range', data: radar.map((value) => value == null ? null : Math.round(value)), spanGaps: false, borderColor: '#a855f7', backgroundColor: 'rgba(168,85,247,.25)', pointBackgroundColor: '#a855f7', pointBorderColor: '#fff', pointRadius: 4, pointHoverRadius: 6, borderWidth: 2.5 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: () => '', label: (context: { label: string; raw: unknown }) => `${context.label} ${ranges.find((item) => item.days === range)?.label || 'All'} score: ${context.raw}` } } }, scales: { r: { min: 0, max: 100, ticks: { display: false, stepSize: 25 }, grid: { color: 'rgba(168,85,247,.25)' }, angleLines: { color: 'rgba(168,85,247,.25)' }, pointLabels: { color: '#a855f7', font: { size: 11, weight: '600' } } } } },
    }
    if (radarCanvas.current) charts.push(new Chart(radarCanvas.current, radarChart))

    const nutritionLabels = nutritionDays.map((item: ApiObject) => compare === 'weekly'
      ? new Date(`${item.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
      : item.date)
    const macroTargets = nutrition.targets?.macros || {}
    const nutritionChart = {
      type: 'line',
      data: { labels: nutritionLabels, datasets: [
        { label: 'Protein', data: nutritionDays.map((item: ApiObject) => item.protein), borderColor: '#ec4899', backgroundColor: 'rgba(236,72,153,.16)', fill: true, tension: 0.25, pointRadius: 0, borderWidth: 1.8 },
        { label: 'Carbohydrates', data: nutritionDays.map((item: ApiObject) => item.carbs), borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.12)', fill: true, tension: 0.25, pointRadius: 0, borderWidth: 1.8 },
        { label: 'Fat', data: nutritionDays.map((item: ApiObject) => item.fats), borderColor: '#60a5fa', backgroundColor: 'rgba(96,165,250,.12)', fill: true, tension: 0.25, pointRadius: 0, borderWidth: 1.8 },
        { label: 'Calories · right axis', data: nutritionDays.map((item: ApiObject) => item.calories), borderColor: '#3b82f6', tension: 0.25, pointRadius: 0, borderWidth: 2.2, yAxisID: 'y1' },
        { label: 'Protein target', data: nutritionDays.map(() => macroTargets.protein), borderColor: 'rgba(236,72,153,.55)', borderDash: [3, 5], pointRadius: 0, borderWidth: 1, fill: false },
        { label: 'Carbohydrates target', data: nutritionDays.map(() => macroTargets.carbs), borderColor: 'rgba(16,185,129,.55)', borderDash: [3, 5], pointRadius: 0, borderWidth: 1, fill: false },
        { label: 'Fat target', data: nutritionDays.map(() => macroTargets.fats), borderColor: 'rgba(96,165,250,.55)', borderDash: [3, 5], pointRadius: 0, borderWidth: 1, fill: false },
        { label: 'Calories target', data: nutritionDays.map((item: ApiObject) => item.calorie_target), borderColor: '#3b82f6', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.3, yAxisID: 'y1' },
        { label: 'Calorie deficit/surplus', data: nutritionDays.map((item: ApiObject) => item.calorie_gap), borderColor: '#a855f7', tension: 0.25, pointRadius: 0, borderWidth: 1.6, yAxisID: 'y2' },
      ] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'grams', color: '#94a3b8' }, grid: { color: 'rgba(45,58,82,.5)' }, ticks: { color: '#94a3b8' } }, y1: { position: 'right', beginAtZero: true, title: { display: true, text: 'kcal', color: '#3b82f6' }, grid: { display: false }, ticks: { color: '#3b82f6' } }, y2: { display: false, suggestedMin: -1000, suggestedMax: 1000, grid: { display: false } }, x: { grid: { color: 'rgba(45,58,82,.25)' }, ticks: { color: '#94a3b8', autoSkip: true, maxTicksLimit: compare === 'weekly' ? 7 : 8, maxRotation: compare === 'weekly' ? 0 : 45, minRotation: compare === 'weekly' ? 0 : 45 } } } },
    }
    if (nutritionCanvas.current && nutritionDays.length) charts.push(new Chart(nutritionCanvas.current, nutritionChart))
    const micronutrientTargets = (nutrition.targets?.micronutrients || []).filter((target: ApiObject) => target.target != null)
    if (nutritionMicroCanvas.current && selectedNutritionPeriod.logged_days && micronutrientTargets.length) {
      const microChart = {
        type: 'radar',
        data: { labels: micronutrientTargets.map((target: ApiObject) => target.label), datasets: [
          { label: 'Average intake', data: micronutrientTargets.map((target: ApiObject) => Math.min(100, Number(selectedNutritionPeriod.averages?.micronutrients?.[target.key]?.percent || 0))), borderColor: '#f43f8e', backgroundColor: 'rgba(244,63,142,.24)', pointBackgroundColor: '#f43f8e', pointBorderColor: '#182235', pointRadius: 4, borderWidth: 2.5 },
          { label: '100% reference', data: micronutrientTargets.map(() => 100), borderColor: '#3b82f6', borderDash: [2, 5], backgroundColor: 'transparent', pointRadius: 0, borderWidth: 1.3 },
        ] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { r: { min: 0, max: 100, ticks: { display: false, stepSize: 25 }, grid: { color: 'rgba(244,63,142,.20)' }, angleLines: { color: 'rgba(244,63,142,.20)' }, pointLabels: { color: '#f43f8e', font: { size: 10, weight: '600' } } } } },
      }
      charts.push(new Chart(nutritionMicroCanvas.current, microChart))
    }
    const averageMacros = selectedNutritionPeriod.averages || {}
    const averageMacroEnergy = {
      protein: Number(averageMacros.protein || 0) * 4,
      carbs: Number(averageMacros.carbs || 0) * 4,
      fats: Number(averageMacros.fats || 0) * 9,
    }
    const averageMacroEnergyTotal = Object.values(averageMacroEnergy).reduce((total, value) => total + value, 0)
    if (macroCanvas.current && selectedNutritionPeriod.logged_days > 0) {
      const macroChart = {
        type: 'doughnut',
        data: { labels: ['Protein', 'Carbohydrates', 'Fat'], datasets: [{ data: [averageMacroEnergy.protein, averageMacroEnergy.carbs, averageMacroEnergy.fats], backgroundColor: ['#ec4899', '#10b981', '#60a5fa'], borderColor: '#182235', borderWidth: 3, hoverOffset: 7 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: '58%', plugins: { legend: { display: true, position: 'bottom', labels: { color: '#94a3b8', boxWidth: 12, font: { size: 10 }, usePointStyle: true } }, tooltip: { callbacks: { label: (context: { label: string; raw: unknown }) => `${context.label}: ${Number(context.raw).toFixed(1)}% of macro calories` } } } },
      }
      macroChart.options.plugins.tooltip.callbacks.label = (context: { label: string; raw: unknown }) => `${context.label}: ${averageMacroEnergyTotal ? (Number(context.raw) / averageMacroEnergyTotal * 100).toFixed(1) : '0.0'}% of average macro calories`
      charts.push(new Chart(macroCanvas.current, macroChart))
    }
    return () => charts.forEach((chart) => chart.destroy())
  }, [chartReady, data, filteredMetrics, radar, targetWeightRaw, unit, wellnessGoal, range, nutritionDays, nutrition.meals, nutrition.macro_percentages, compare, selectedNutritionPeriod])

  if (!data) return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button>
      <div className="topbar-title">Progress</div>
      <div className="topbar-actions">
        <button id="progress-ai-refresh" className={`progress-ai-refresh${aiLoading ? ' refreshing' : ''}`} onClick={refreshAi} disabled={!data || aiLoading} aria-busy={aiLoading}><span className="refresh-icon">↺</span> {aiLoading ? 'Refreshing…' : 'Refresh AI'}</button>
        <div className="add-menu">
          <button className="btn btn-primary btn-sm add-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="add-plus">+</span><span className="add-label">Add entry</span><span className="add-caret">▾</span></button>
          {menuOpen && <div className="add-menu-panel">
            <button className="add-menu-item" onClick={() => { setModal('weight'); setMenuOpen(false) }}><span className="add-ico" data-topic="bmi">⚖️</span><span><span className="add-title">Log weight</span><span className="add-sub">Track a measurement</span></span></button>
            <button className="add-menu-item" onClick={() => { setModal('activity'); setMenuOpen(false) }}><span className="add-ico" data-topic="activity">🏃</span><span><span className="add-title">Log activity</span><span className="add-sub">Session, strength &amp; endurance</span></span></button>
            <button className="add-menu-item" onClick={() => { setModal('lifestyle'); setMenuOpen(false) }}><span className="add-ico" data-topic="lifestyle">💧</span><span><span className="add-title">Log lifestyle habit</span><span className="add-sub">Sleep, water, meditation…</span></span></button>
          </div>}
        </div>
      </div>
    </header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view"><div className="empty">{error || 'Loading your progress…'}</div></main>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
  </>

  return <><header className="topbar">
    <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button>
    <div className="topbar-title">Progress</div>
    <div className="topbar-actions">
      <button id="progress-ai-refresh" className={`progress-ai-refresh${aiLoading ? ' refreshing' : ''}`} onClick={refreshAi} disabled={aiLoading} aria-busy={aiLoading}><span className="refresh-icon">↺</span> {aiLoading ? 'Refreshing…' : 'Refresh AI'}</button>
      <div className="add-menu">
        <button className="btn btn-primary btn-sm add-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="add-plus">+</span><span className="add-label">Add entry</span><span className="add-caret">▾</span></button>
        {menuOpen && <div className="add-menu-panel">
          <button className="add-menu-item" onClick={() => { setModal('weight'); setMenuOpen(false) }}><span className="add-ico" data-topic="bmi">⚖️</span><span><span className="add-title">Log weight</span><span className="add-sub">Track a measurement</span></span></button>
          <button className="add-menu-item" onClick={() => { setModal('activity'); setMenuOpen(false) }}><span className="add-ico" data-topic="activity">🏃</span><span><span className="add-title">Log activity</span><span className="add-sub">Session, strength &amp; endurance</span></span></button>
          <button className="add-menu-item" onClick={() => { setModal('nutrition'); setMenuOpen(false) }}><span className="add-ico" data-topic="nutrition">🍽️</span><span><span className="add-title">Log a meal</span><span className="add-sub">Track calories and nutrients</span></span></button>
          <button className="add-menu-item" onClick={() => { setModal('lifestyle'); setMenuOpen(false) }}><span className="add-ico" data-topic="lifestyle">💧</span><span><span className="add-title">Log lifestyle habit</span><span className="add-sub">Sleep, water, meditation…</span></span></button>
        </div>}
      </div>
    </div>
  </header>{sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view">
      <div className="progress-header-controls" style={{ justifyContent: 'flex-start', marginBottom: 16 }}>
        <p className="muted" style={{ margin: 0 }}>Goals, charts, and AI insights for each topic — side by side.</p>
      </div>
      <AiAttribution metadata={data.ai_metadata} />
      <div className="card mb-24">
        <div className="card-header">
          <div>
            <div className="card-title">📊 Goal comparison and nutrition · this {compare === 'weekly' ? 'week' : 'month'} vs previous</div>
            <div className="card-sub">{dateLabel(currentStart)}–{dateLabel(progressEnd)} vs {dateLabel(previousStart)}–{dateLabel(new Date(currentStart.getTime() - 86400000))} · cards compare these periods; charts below use the selected range</div>
          </div>
          <div className="compare-toggle"><button className={compare === 'weekly' ? 'active' : ''} onClick={() => setCompare('weekly')}>Weekly</button><button className={compare === 'monthly' ? 'active' : ''} onClick={() => setCompare('monthly')}>Monthly</button></div>
        </div>
        <div className="compare-cards-grid">
          {comparisonItems.map((item) => {
            const known = item.entries.filter((entry) => entry.current != null && entry.previous != null)
            const change = known.length ? delta(Number(known[0].current), Number(known[0].previous), item.down) : null
            return <div className="compare-item-enhanced" data-topic={item.topic} key={item.title}>
              <div className="ci-label">{item.title}</div>
              {item.entries.length ? <div className="compare-bars-chart">
                {item.entries.map((entry) => {
                  const max = Math.max(entry.current || 0, entry.previous || 0, 1)
                  return <div className="compare-bar-group" key={entry.label}>
                    <div className="compare-bar-pair" style={{ height: '72px' }}>
                      {[{ type: 'previous', value: entry.previous }, { type: 'current', value: entry.current }].map((bar) => <div key={bar.type} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '72px' }}>
                        <span className="compare-bar-value">{bar.value == null ? '—' : bar.value}</span>
                        <div className={`compare-bar ${bar.type}`} style={{ height: `${bar.value == null ? 0 : Math.max(6, bar.value / max * 52)}px`, width: '18px' }} title={bar.value == null ? `No ${bar.type} record` : `${bar.type === 'previous' ? 'Previous' : 'Current'}: ${bar.value}`} />
                      </div>)}
                    </div>
                    <div className="compare-bar-label">{entry.label}</div>
                    {entry.current == null && <span className="hint">No current-period record</span>}
                    {entry.current != null && entry.previous == null && <span className="hint">No previous-period record</span>}
                  </div>
                })}
              </div> : <div className="empty" style={{ padding: 16 }}>No records in these periods</div>}
              {change && <div className="ci-delta"><span className={`ci-capsule ${change.className}`}>{change.value ? '↗' : '●'} {change.value}% · {change.label}</span></div>}
            </div>
          })}
          <NutritionPeriodComparison current={comparisonNutritionCurrent} previous={comparisonNutritionPrevious} targets={nutrition.targets || {}} />
        </div>
      </div>
      <div className="flex mb-16" style={{ justifyContent: 'flex-end' }}><div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}><span className="hint">Time range applies to charts and heatmap below</span><div className="segmented">{ranges.map((item) => <button className={`seg ${range === item.days ? 'active' : ''}`} onClick={() => setRange(item.days)} key={item.days}>{item.label}</button>)}</div></div></div>
      <div className="card mb-24" data-topic="general"><div className="card-header"><div className="card-title"><span className="topic-dot" />Wellness score</div>{statusCapsule(wellnessStatus)}</div>{filteredMetrics.some((item) => item.wellness_score != null && item.score_components) ? chartReady ? <div className="chart-wrap tall"><canvas ref={wellnessCanvas} /></div> : <div className="empty">Loading charts…</div> : <div className="empty"><div className="empty-icon">📭</div>No progress records yet.</div>}</div>
      <div className="card mb-24" data-topic="bmi"><div className="card-header"><div className="card-title"><span className="topic-dot" />BMI · Weight</div>{statusCapsule(bmiStatus)}</div><div className="topic-card"><div className="topic-main">{filteredMetrics.some((item) => item.weight_kg != null) && chartReady ? <div className="chart-wrap tall"><canvas ref={weightCanvas} /></div> : <div className="empty"><div className="empty-icon">📭</div>{filteredMetrics.some((item) => item.weight_kg != null) ? error || 'Loading charts…' : 'No weight records yet.'}</div>}</div><div className="topic-side">{goalError ? <div className="empty">{goalError}</div> : !goalProgressReady ? <div className="muted" style={{ fontSize: 13 }}>Loading goal progress…</div> : goalProgress.find((goal) => goal.key === 'weight_loss') ? <GoalProgressGroup goal={goalProgress.find((goal) => goal.key === 'weight_loss')!} unit={unit} /> : <div className="muted" style={{ fontSize: 13 }}>No weight goal set.</div>}<div className="progress-side-section"><div className="progress-side-label"><span className="icon">✨</span> AI insight</div>{insightFor(topics[0])}</div></div></div></div>
      <div className="card mb-24" data-topic="activity">
        <div className="card-header"><div className="card-title"><span className="topic-dot" />Activity</div>{statusCapsule(activityStatus)}</div>
        {heatmapDays.length ? <>
          <div className="hint mb-8">Activity minutes by week</div>
          <div style={{ display: 'grid', gap: heatGap }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(56px, auto) repeat(7, minmax(0, 1fr))', gap: heatGap }}><span />{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => <span className="hint" style={{ textAlign: 'center' }} key={`${label}-${index}`}>{label}</span>)}</div>
            {heatmapWeeks.map((week) => <div key={week.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(56px, auto) repeat(7, minmax(0, 1fr))', gap: heatGap, borderTop: week.monthStart ? '1px solid var(--border)' : '1px solid transparent', paddingTop: 4 }}>
              <span className="hint" style={{ whiteSpace: 'nowrap', alignSelf: 'center' }}>{dateLabel(week.start)}</span>
              {week.days.map((day, index) => day ? <div key={day.date.toISOString()} className="heatmap-cell-full" style={{ background: day.minutes ? `rgba(16,185,129,${0.15 + day.minutes / heatMax * 0.85})` : 'var(--surface-2)', color: day.minutes / heatMax > 0.45 ? '#fff' : 'var(--text)', minWidth: 0, height: heatCellHeight, aspectRatio: 'auto', borderRadius: 4 }} title={`${dateLabel(day.date)} · ${day.minutes} min`}>{day.minutes || ''}</div> : <div key={`${week.key}-${index}`} className="heatmap-cell-full" style={{ background: 'transparent', border: '1px solid transparent', minWidth: 0, height: heatCellHeight }} />)}
            </div>)}
          </div>
          <div className="heatmap-legend-row"><span>Less</span>{[0, 1, 2, 3].map((level) => <span key={level} className="heatmap-legend-swatch" style={{ background: level ? `rgba(16,185,129,${0.15 + level / 3 * 0.85})` : 'var(--surface-2)' }} />)}<span>More</span></div>
          <div className="hint mt-8">Darker = more minutes logged that day. Weeks run Monday to Sunday; dates follow the selected range.</div>
        </> : <div className="empty"><div className="empty-icon">📭</div>No activity records yet.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', columnGap: 28, rowGap: 32, marginTop: 28 }}>
          {goalError ? <div className="empty">{goalError}</div> : !goalProgressReady ? <div className="muted" style={{ fontSize: 13 }}>Loading goal progress…</div> : goalProgress.filter((goal) => ['activity_level', 'muscle_gain', 'endurance'].includes(goal.key)).length ? goalProgress.filter((goal) => ['activity_level', 'muscle_gain', 'endurance'].includes(goal.key)).map((goal) => {
            const topic = topics.find((item) => item.goal === goal.key) || { ...topics[1], goal: goal.key, label: goal.label }
            return <div key={goal.key}><GoalProgressGroup goal={goal} unit={unit} /><div className="progress-side-section"><div className="progress-side-label"><span className="icon">✨</span> AI insight</div>{insightFor(topic)}</div></div>
          }) : <div className="muted" style={{ fontSize: 13 }}>No activity goals set.</div>}
        </div>
      </div>
      <div className="card mb-24" data-topic="lifestyle"><div className="card-header"><div className="card-title"><span className="topic-dot" />Lifestyle habits</div>{statusCapsule(lifestyleStatus)}</div><div className="topic-card"><div className="topic-main">{selectedRangeHabits.length || selectedRangeActivities.length ? chartReady ? <div className="chart-wrap tall"><canvas ref={radarCanvas} /></div> : <div className="empty">{error || 'Loading charts…'}</div> : <div className="empty"><div className="empty-icon">📭</div>No lifestyle or activity records in this range.</div>}<div className="hint mt-8">Radar uses average logged habit values and activity days within the selected range.</div></div><div className="topic-side">{goalError ? <div className="empty">{goalError}</div> : !goalProgressReady ? <div className="muted" style={{ fontSize: 13 }}>Loading goal progress…</div> : goalProgress.find((goal) => goal.key === 'habits') ? <GoalProgressGroup goal={goalProgress.find((goal) => goal.key === 'habits')!} unit={unit} /> : <div className="muted" style={{ fontSize: 13 }}>No habits goal set.</div>}<div className="progress-side-section"><div className="progress-side-label"><span className="icon">✨</span> AI insight</div>{insightFor(topics[4])}</div></div></div></div>
      <section className="card mb-24 nutrition-progress-card" data-topic="nutrition">
        <div className="card-header"><div><div className="card-title"><span className="topic-dot" />Nutrition progress</div>{selectedNutritionPeriod.logged_days > 0 && <div className="card-sub">Macronutrients and calories over time, plus average micronutrient intake compared with targets.</div>}</div>{selectedNutritionPeriod.logged_days > 0 && <span className="badge badge-muted">{compare === 'weekly' ? 'This week' : 'This month'}</span>}</div>
        {selectedNutritionPeriod.logged_days ? <>
          <div className="nutrition-overview-grid"><div className="nutrition-chart-column">
            <section className="nutrition-chart-block nutrition-macro-panel">
              <h3 className="nutrition-chart-title">Macronutrient intake</h3><p className="card-sub">Daily grams and calories {compare === 'weekly' ? 'across the week.' : 'across the month.'}</p>
              {nutritionDays.length ? <>
                <div className="nutrition-chart-legend"><span><i className="nutrition-legend-swatch" style={{ background: '#ec4899' }} />Protein</span><span><i className="nutrition-legend-swatch" style={{ background: '#10b981' }} />Carbohydrates</span><span><i className="nutrition-legend-swatch" style={{ background: '#60a5fa' }} />Fat</span><span><i className="nutrition-chart-line" style={{ borderColor: '#3b82f6' }} />Calories · right axis</span><span><i className="nutrition-chart-line" style={{ borderColor: '#a855f7' }} />Deficit/surplus</span></div>
                <div className="nutrition-chart-legend nutrition-chart-targets"><span><i className="nutrition-legend-line" />Daily targets: protein {nutrition.targets?.macros?.protein ?? '—'} g · carbs {nutrition.targets?.macros?.carbs ?? '—'} g · fat {nutrition.targets?.macros?.fats ?? '—'} g · calories {nutrition.targets?.calories ?? '—'} kcal</span></div>
                {chartReady ? <div className="chart-wrap short nutrition-area-chart"><canvas ref={nutritionCanvas} /></div> : <div className="empty">{error || 'Loading charts…'}</div>}
              </> : <div className="nutrition-empty"><span>No nutrition data in this range.</span></div>}
            </section>
            <section className="nutrition-chart-block nutrition-micro-panel">
              <h3 className="nutrition-chart-title">Micronutrients</h3><p className="card-sub">Average intake compared with reference values.</p>
              {(nutrition.targets?.micronutrients || []).some((target: ApiObject) => target.target != null) ? chartReady ? <><div className="nutrition-chart-legend"><span><i className="nutrition-legend-swatch" style={{ background: '#ec4899' }} />Intake</span><span><i className="nutrition-legend-line" />100% target</span></div><div className="chart-wrap nutrition-radar-wrap"><canvas ref={nutritionMicroCanvas} /></div></> : <div className="empty">{error || 'Loading charts…'}</div> : <div className="nutrition-empty"><span>No micronutrient target data.</span></div>}
            </section>
          </div><div className="nutrition-summary-column">
            {nutritionGoalProgress ? <div className="goal-progress-item" data-topic="nutrition">
              <div className="goal-progress-header"><span className="goal-progress-label">Nutrition</span><span className="goal-progress-pct" style={{ color: 'var(--t-nutrition)' }}>{nutritionGoalProgress.percent}%</span></div>
              <div className="goal-segmented-bar">{nutritionGoalProgress.segments.map((width: number, segment: number) => <span className="goal-segment" key={segment}><span className="goal-segment-fill" style={{ display: 'block', width: `${width}%`, background: 'var(--t-nutrition)' }} /></span>)}</div>
              <div className="goal-progress-meta"><span>Average of calories, macros &amp; micros</span><span>Milestones {nutritionGoalProgress.milestones_reached}/{nutritionGoalProgress.milestones_total}</span></div>
              <div className="goal-fitness-metrics"><span className="goal-fitness-metric">CALORIES <b className="goal-fitness-metric-value">{nutritionGoalProgress.calories_percent == null ? '—' : `${nutritionGoalProgress.calories_percent}%`}</b></span><span className="goal-fitness-metric">MACROS <b className="goal-fitness-metric-value">{nutritionGoalProgress.macros_percent == null ? '—' : `${nutritionGoalProgress.macros_percent}%`}</b></span><span className="goal-fitness-metric">MICROS <b className="goal-fitness-metric-value">{nutritionGoalProgress.micronutrients_percent == null ? '—' : `${nutritionGoalProgress.micronutrients_percent}%`}</b></span></div>
            </div> : <div className="nutrition-empty"><span>No nutrition targets.</span></div>}
            <div className="nutrition-donut-block"><div className="nutrition-section-title">{compare === 'weekly' ? 'Weekly average macro split' : 'Monthly average macro split'}</div>{selectedNutritionPeriod.logged_days > 0 ? <><p className="card-sub">Average per day · {selectedNutritionPeriod.logged_days} logged days</p><div className="nutrition-donut-wrap"><canvas ref={macroCanvas} /></div></> : <div className="nutrition-empty"><span>No nutrition logs in this period.</span></div>}</div>
            <div className="nutrition-insight-panel">
              <div className="nutrition-section-title">AI insight</div>
              {aiLoading ? <article className="ai-rec" data-topic="nutrition"><div className="ai-priority-dot medium" /><div className="ai-rec-body"><div className="ai-skeleton-line" /><div className="ai-skeleton-line medium" /></div></article> : nutritionAnalysis ? <article className={`ai-rec${nutritionAiExpanded ? ' expanded' : ''}`} data-topic="nutrition">
                <div className="ai-priority-dot medium" />
                <div className="ai-rec-body">
                  <button className="ai-rec-header" type="button" aria-expanded={nutritionAiExpanded} aria-controls="nutrition-ai-details-progress" onClick={() => setExpandedAiId(nutritionAiExpanded ? null : 'nutrition-analysis')}>
                    <div className="ai-rec-content">
                      <div className="ai-rec-title">AI-driven nutrition analysis <span className="badge badge-info">nutrition</span></div>
                      <div className="ai-rec-text">{nutritionAnalysis.highlights?.macronutrient_balance || ''}</div>
                    </div>
                    <span className="ai-rec-expand-icon">▼</span>
                  </button>
                  <div className="ai-rec-details" id="nutrition-ai-details-progress" aria-hidden={!nutritionAiExpanded}>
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
              </article> : <div className="nutrition-ai-empty">No nutrition insights yet.</div>}
            </div>
          </div></div>
        </> : <div className="nutrition-empty"><span>No nutrition data in this period.</span></div>}
      </section>
    </main>
    <footer className="footer"><span>WellnessAI</span></footer>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    <NutritionLogModal open={modal === 'nutrition'} timezone={data.profile?.extra?.timezone} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/nutrition-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
  </>
}

export default Progress
