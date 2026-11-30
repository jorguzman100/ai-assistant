// Build daily and weekly meal plans from the saved profile and recipe catalog
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../lib/api'
import type { NavigateToPage } from '../types'

type MealPlanSettings = {
  meals_per_day: number
  snacks_per_day: number
  preferred_meal_times: Record<string, string | null>
  timezone: string | null
  dietary_preferences: string[]
  dietary_restrictions: string[]
  cuisine_preferences: string[]
  calorie_target: number | null
  macronutrient_targets: Record<string, number | null>
  bmi: number | null
  ready: boolean
}

type PlannedMeal = {
  recipe_id: string
  title: string
  meal_type: string
  slot: string
  planned_at: string
  servings: number
  nutrition: Record<string, number>
  reason: string
  alternatives: PlannedMeal[]
}

type PlannedDay = {
  date: string
  meals: PlannedMeal[]
  nutrition: Record<string, number>
}

type MealPlan = {
  id: string
  duration: 'daily' | 'weekly'
  start_date: string
  end_date: string
  timezone: string
  created_at: string
  meals_per_day: number
  snacks_per_day: number
  daily_targets: Record<string, number>
  strategy: string
  days: PlannedDay[]
}

type PlannerResponse = { settings: MealPlanSettings; plan: MealPlan | null }

type MealPlannerProps = { onNavigate?: NavigateToPage }

function dateInTimezone(timezone: string | null) {
  try {
    const values = new Intl.DateTimeFormat('en', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
    const part = (name: string) => values.find((item) => item.type === name)?.value || ''
    return `${part('year')}-${part('month')}-${part('day')}`
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

function formatTime(value: string, timezone: string) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  } catch {
    return value.slice(11, 16)
  }
}

function formatNutrient(value: number | undefined, unit: string) {
  return value == null ? '—' : `${Number(value).toFixed(unit === 'kcal' ? 0 : 1)} ${unit}`
}

function nutritionLine(nutrition: Record<string, number>) {
  return [
    { key: 'calories', label: 'Calories', unit: 'kcal' },
    { key: 'protein', label: 'Protein', unit: 'g' },
    { key: 'carbs', label: 'Carbs', unit: 'g' },
    { key: 'fats', label: 'Fat', unit: 'g' },
  ].map((item) => `${item.label} ${formatNutrient(nutrition[item.key], item.unit)}`)
}

export default function MealPlanner({ onNavigate }: MealPlannerProps) {
  const [settings, setSettings] = useState<MealPlanSettings | null>(null)
  const [duration, setDuration] = useState<'daily' | 'weekly'>('weekly')
  const [startDate, setStartDate] = useState('')
  const [mealsPerDay, setMealsPerDay] = useState('')
  const [snacksPerDay, setSnacksPerDay] = useState('')
  const [plan, setPlan] = useState<MealPlan | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [generationError, setGenerationError] = useState('')

  useEffect(() => {
    let active = true
    api<PlannerResponse>('/api/meal-plans/current')
      .then((result) => {
        if (!active) return
        setSettings(result.settings)
        setPlan(result.plan)
        setDuration(result.plan?.duration || 'weekly')
        setStartDate(result.plan?.start_date || dateInTimezone(result.settings.timezone))
        setMealsPerDay(String(result.plan?.meals_per_day ?? result.settings.meals_per_day ?? 3))
        setSnacksPerDay(String(result.plan?.snacks_per_day ?? result.settings.snacks_per_day ?? 0))
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Could not load your meal planner.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function generatePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setGenerationError('')
    setGenerating(true)
    try {
      const result = await api<{ plan: MealPlan }>('/api/meal-plans', {
        method: 'POST',
        body: JSON.stringify({ duration, start_date: startDate, meals_per_day: Number(mealsPerDay), snacks_per_day: Number(snacksPerDay) }),
        timeout: 300000,
      })
      setPlan(result.plan)
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'The meal plan could not be generated. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  const preferenceSummary = settings
    ? [...settings.dietary_preferences, ...settings.cuisine_preferences, ...settings.dietary_restrictions].filter(Boolean).join(', ')
    : ''
  const timeSummary = settings
    ? Object.entries(settings.preferred_meal_times).filter(([, value]) => value).map(([key, value]) => `${key.replace(/_/g, ' ')} ${value}`).join(' · ')
    : ''

  return <div className="meal-planner-page">
    <div className="meal-planner-heading">
      <div>
        <h1>Meal Planner</h1>
        <p className="card-sub">Build a daily or weekly plan around your health profile and food preferences.</p>
      </div>
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => onNavigate?.('health_profile', 'nutrition')}>Review preferences</button>
    </div>

    {loadError && <div className="meal-plan-message meal-plan-error" role="alert">{loadError}</div>}

    <section className="card mb-24 meal-plan-setup">
      <div className="card-header">
        <div>
          <div className="card-title">Plan setup</div>
          <div className="card-sub">Meal timing and nutrition targets come from your saved profile.</div>
        </div>
        {settings?.ready && <span className="badge badge-success">Profile ready</span>}
      </div>
      <form onSubmit={generatePlan}>
        <div className="meal-plan-form-grid">
          <div className="field">
            <label htmlFor="meal-plan-duration">Plan duration</label>
            <select id="meal-plan-duration" value={duration} onChange={(event) => setDuration(event.target.value as 'daily' | 'weekly')} disabled={loading || generating}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="meal-plan-start-date">Start date</label>
            <input id="meal-plan-start-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required disabled={loading || generating} />
          </div>
          <div className="field">
            <label htmlFor="meal-plan-meals">Meals per day</label>
            <select id="meal-plan-meals" value={mealsPerDay} onChange={(event) => setMealsPerDay(event.target.value)} required disabled={loading || generating}>
              <option value="" disabled>Select from your saved schedule</option>
              {[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="meal-plan-snacks">Snacks per day</label>
            <select id="meal-plan-snacks" value={snacksPerDay} onChange={(event) => setSnacksPerDay(event.target.value)} required disabled={loading || generating}>
              <option value="" disabled>Select from your saved schedule</option>
              {[0, 1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
        </div>
        <div className="meal-plan-profile-summary">
          <span>Food preferences and restrictions</span>
          <strong>{loading ? 'Loading your profile…' : preferenceSummary || 'No saved food preferences'}</strong>
          <span>Daily calorie and macronutrient targets</span>
          <strong>{settings?.calorie_target ? `${Math.round(settings.calorie_target)} kcal · Protein ${settings.macronutrient_targets.protein ?? '—'} g · Carbs ${settings.macronutrient_targets.carbs ?? '—'} g · Fat ${settings.macronutrient_targets.fats ?? '—'} g` : 'Complete your Health Profile to calculate targets'}</strong>
          <span>Preferred meal times and timezone</span>
          <strong>{[timeSummary || 'No preferred times saved', settings?.timezone].filter(Boolean).join(' · ')}</strong>
        </div>
        {!loading && settings && (!settings.ready || !settings.timezone) && <div className="meal-plan-message">Complete your Health Profile, including your timezone, to generate a personalized plan.</div>}
        {generationError && <div className="meal-plan-message meal-plan-error" role="alert">{generationError}</div>}
        <div className="meal-plan-actions">
          <button className="btn btn-primary" type="submit" disabled={loading || generating || !settings?.ready || !settings.timezone || !startDate || !mealsPerDay || snacksPerDay === ''}>
            {generating ? 'Generating plan…' : 'Generate plan'}
          </button>
        </div>
      </form>
    </section>

    <section className="card meal-plan-result" aria-live="polite">
      <div className="card-header">
        <div>
          <div className="card-title">{plan ? `${plan.duration === 'daily' ? 'Daily' : 'Weekly'} meal plan` : 'Your meal plan'}</div>
          <div className="card-sub">Meal nutrition is calculated from ingredients in the recipe catalog.</div>
        </div>
        {plan && <span className="badge badge-muted">{plan.start_date}{plan.end_date !== plan.start_date ? ` – ${plan.end_date}` : ''}</span>}
      </div>
      {loading && <div className="meal-plan-empty">Loading your saved meal plan…</div>}
      {!loading && !plan && <div className="meal-plan-empty"><strong>No saved meal plan yet</strong><span>Generate a daily or weekly plan to see meals, nutrition, and alternatives here.</span></div>}
      {plan && <div className="meal-plan-days">
        {plan.strategy && <p className="meal-plan-strategy">{plan.strategy}</p>}
        {plan.days.map((day) => <details className="meal-plan-day" key={day.date} open={plan.duration === 'daily' || day.date === plan.start_date}>
          <summary className="meal-plan-day-summary">
            <span className="meal-plan-date"><strong>{new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}</strong><time dateTime={day.date}>{day.date}</time></span>
            <span className="meal-plan-day-macros">
              <strong>{Math.round(day.nutrition.calories || 0)} / {Math.round(plan.daily_targets.calories || 0)} kcal</strong>
              <span>Protein {formatNutrient(day.nutrition.protein, 'g')}</span>
              <span>Carbs {formatNutrient(day.nutrition.carbs, 'g')}</span>
              <span>Fat {formatNutrient(day.nutrition.fats, 'g')}</span>
            </span>
            <span className="meal-plan-chevron" aria-hidden="true">⌄</span>
          </summary>
          <div className="meal-plan-meals">
            {day.meals.map((meal) => <article className="meal-plan-meal" key={meal.recipe_id + meal.slot}>
              <div className="meal-plan-time"><time dateTime={meal.planned_at}>{formatTime(meal.planned_at, plan.timezone)}</time><strong>{meal.slot}</strong></div>
              <div className="meal-plan-meal-main">
                <strong>{meal.title}</strong>
                <span>{nutritionLine(meal.nutrition).join(' · ')}</span>
                <small>{meal.reason} · {meal.servings.toFixed(2)} servings</small>
              </div>
              {meal.alternatives.length > 0 && <details className="meal-plan-alternatives">
                <summary>Alternative suggestions ({meal.alternatives.length})</summary>
                <div className="meal-plan-alternative-list">{meal.alternatives.map((alternative) => <div className="meal-plan-alternative" key={alternative.recipe_id}>
                  <strong>{alternative.title}</strong>
                  <span>{nutritionLine(alternative.nutrition).join(' · ')}</span>
                </div>)}</div>
              </details>}
            </article>)}
          </div>
        </details>)}
      </div>}
    </section>
  </div>
}
