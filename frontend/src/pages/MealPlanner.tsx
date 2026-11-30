// Build daily and weekly meal plans from the saved profile and recipe catalog
import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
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
  id?: string
  recipe_id: string
  title: string
  meal_type: string
  slot: string
  planned_at: string
  servings: number
  nutrition: Record<string, number>
  reason: string
  alternatives: PlannedMeal[]
  manual?: boolean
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
type PlanVersion = { id: string; duration: 'daily' | 'weekly'; start_date: string; created_at: string; meals_per_day: number; snacks_per_day: number }
type RecipeOption = { id: string; title: string; cuisine: string | null; meal_type: string; total_minutes: number | null }
type ShoppingItem = { id: string; ingredient_id: string; name: string; category: string; quantity: string | null; unit: string | null; removed: boolean }
type ShoppingList = { id: string; plan_id: string; scope: 'plan' | 'meal'; scope_key: string; source_label: string; items: ShoppingItem[] }
type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

type MealPlannerProps = { onNavigate?: NavigateToPage }
const shoppingCategories = ['Protein', 'Vegetables', 'Grains', 'Fruits & Berries', 'Dairy', 'Pantry']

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
  const [addDate, setAddDate] = useState('')
  const [versions, setVersions] = useState<PlanVersion[]>([])
  const [versionsLoading, setVersionsLoading] = useState(true)
  const [versionsError, setVersionsError] = useState('')
  const [actionError, setActionError] = useState('')
  const [savingAction, setSavingAction] = useState('')
  const [addType, setAddType] = useState<MealType>('lunch')
  const [addTime, setAddTime] = useState('12:30')
  const [addRecipeSearch, setAddRecipeSearch] = useState('')
  const [recipeOptions, setRecipeOptions] = useState<RecipeOption[]>([])
  const [recipeOptionsLoading, setRecipeOptionsLoading] = useState(false)
  const [recipeOptionsError, setRecipeOptionsError] = useState('')
  const [selectedRecipeId, setSelectedRecipeId] = useState('')
  const [addServings, setAddServings] = useState('1')
  const [swapTargets, setSwapTargets] = useState<Record<string, string>>({})
  const [shoppingScope, setShoppingScope] = useState<'plan' | 'meal'>('plan')
  const [shoppingMealKey, setShoppingMealKey] = useState('')
  const [shoppingList, setShoppingList] = useState<ShoppingList | null>(null)
  const [shoppingLoading, setShoppingLoading] = useState(false)
  const [shoppingSaving, setShoppingSaving] = useState(false)
  const [shoppingError, setShoppingError] = useState('')
  const [shoppingSelectedItems, setShoppingSelectedItems] = useState<string[]>([])

  useEffect(() => {
    setShoppingScope('plan')
    setShoppingMealKey('')
    setShoppingList(null)
    setShoppingSelectedItems([])
    setShoppingError('')
  }, [plan?.id])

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
    api<{ versions: PlanVersion[] }>('/api/meal-plans/versions')
      .then((result) => { if (active) setVersions(result.versions || []) })
      .catch((error: unknown) => { if (active) setVersionsError(error instanceof Error ? error.message : 'Could not load saved plans.') })
      .finally(() => { if (active) setVersionsLoading(false) })
    return () => { active = false }
  }, [])

  async function refreshVersions() {
    setVersionsError('')
    try {
      const result = await api<{ versions: PlanVersion[] }>('/api/meal-plans/versions')
      setVersions(result.versions || [])
    } catch (error) {
      setVersionsError(error instanceof Error ? error.message : 'Could not load saved plans.')
    }
  }

  async function savePlanAction(path: string, body: Record<string, unknown>, timeout = 15000) {
    setActionError('')
    setSavingAction(path)
    try {
      const result = await api<{ plan: MealPlan }>(path, { method: 'POST', body: JSON.stringify(body), timeout })
      setPlan(result.plan)
      setSwapTargets({})
      await refreshVersions()
      return true
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update this meal plan. Please try again.')
      return false
    } finally {
      setSavingAction('')
    }
  }

  async function generateShoppingList() {
    if (!plan) return
    setShoppingError('')
    setShoppingLoading(true)
    try {
      const request: { scope: 'plan' | 'meal'; date?: string; meal_index?: number } = { scope: shoppingScope }
      if (shoppingScope === 'meal') {
        const [date, mealIndex] = shoppingMealKey.split('|')
        if (!date || mealIndex == null || mealIndex === '') {
          setShoppingError('Choose a planned meal first.')
          return
        }
        request.date = date
        request.meal_index = Number(mealIndex)
      }
      const result = await api<{ shopping_list: ShoppingList }>(`/api/meal-plans/${encodeURIComponent(plan.id)}/shopping-list`, {
        method: 'POST',
        body: JSON.stringify(request),
      })
      setShoppingList(result.shopping_list)
      setShoppingSelectedItems([])
    } catch (error) {
      setShoppingError(error instanceof Error ? error.message : 'Could not create the shopping list. Please try again.')
    } finally {
      setShoppingLoading(false)
    }
  }

  async function persistShoppingItems(items: ShoppingItem[]) {
    if (!shoppingList) return false
    setShoppingError('')
    setShoppingSaving(true)
    try {
      const result = await api<{ shopping_list: ShoppingList }>(`/api/meal-plans/shopping-lists/${encodeURIComponent(shoppingList.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ items: items.map(({ id, quantity, removed }) => ({ id, quantity: quantity === null ? null : Number(quantity), removed })) }),
      })
      setShoppingList(result.shopping_list)
      setShoppingSelectedItems([])
      return true
    } catch (error) {
      setShoppingError(error instanceof Error ? error.message : 'Could not save shopping list changes. Please try again.')
      return false
    } finally {
      setShoppingSaving(false)
    }
  }

  async function saveShoppingChanges(removeSelected = false) {
    if (!shoppingList) return
    const selected = new Set(shoppingSelectedItems)
    const items = shoppingList.items.map((item) => ({
      ...item,
      removed: item.removed || (removeSelected && selected.has(item.id)),
    }))
    await persistShoppingItems(items)
  }

  async function restoreShoppingItem(itemId: string) {
    if (!shoppingList) return
    const items = shoppingList.items.map((item) => item.id === itemId ? { ...item, removed: false } : item)
    await persistShoppingItems(items)
  }

  async function searchRecipeOptions(mealType: MealType, query: string) {
    setRecipeOptionsLoading(true)
    setRecipeOptionsError('')
    try {
      const params = new URLSearchParams({ meal_type: mealType })
      if (query.trim()) params.set('q', query.trim())
      const result = await api<{ recipes: RecipeOption[] }>(`/api/meal-plans/recipe-options?${params.toString()}`)
      setRecipeOptions(result.recipes || [])
      setSelectedRecipeId(result.recipes?.[0]?.id || '')
    } catch (error) {
      setRecipeOptions([])
      setSelectedRecipeId('')
      setRecipeOptionsError(error instanceof Error ? error.message : 'Could not load catalog recipes.')
    } finally {
      setRecipeOptionsLoading(false)
    }
  }

  function openAddMeal(date: string) {
    setActionError('')
    setAddDate(date)
    setAddType('lunch')
    setAddTime(settings?.preferred_meal_times.lunch || '')
    setAddRecipeSearch('')
    setAddServings('1')
    void searchRecipeOptions('lunch', '')
  }

  function changeAddType(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value as MealType
    setAddType(value)
    setAddTime(settings?.preferred_meal_times[value] || '')
    void searchRecipeOptions(value, addRecipeSearch)
  }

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
      setSwapTargets({})
      await refreshVersions()
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'The meal plan could not be generated. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  async function addMeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!plan) return
    const saved = await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/meals`, {
      date: addDate,
      meal_type: addType,
      time: addTime,
      recipe_id: selectedRecipeId,
      servings: Number(addServings),
    })
    if (saved) setAddDate('')
  }

  async function swapMeals(event: FormEvent<HTMLFormElement>, date: string, mealIndex: number) {
    event.preventDefault()
    if (!plan) return
    const target = swapTargets[`${date}:${mealIndex}`] || ''
    const [targetDate, targetIndex] = target.split('|')
    if (!targetDate || targetIndex == null) return
    await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/swaps`, {
      source_date: date,
      source_index: mealIndex,
      target_date: targetDate,
      target_index: Number(targetIndex),
    })
  }

  async function regenerateMeal(date: string, mealIndex: number) {
    if (!plan) return
    await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/regenerate-meal`, { date, meal_index: mealIndex }, 300000)
  }

  async function chooseAlternative(date: string, mealIndex: number, recipeId: string) {
    if (!plan) return
    await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/alternatives`, { date, meal_index: mealIndex, recipe_id: recipeId })
  }

  async function restoreVersion(version: PlanVersion) {
    setActionError('')
    setSavingAction(version.id)
    try {
      const result = await api<{ plan: MealPlan }>(`/api/meal-plans/${encodeURIComponent(version.id)}/restore`, { method: 'POST' })
      setPlan(result.plan)
      setSwapTargets({})
      setDuration(result.plan.duration)
      setStartDate(result.plan.start_date)
      setMealsPerDay(String(result.plan.meals_per_day))
      setSnacksPerDay(String(result.plan.snacks_per_day))
      await refreshVersions()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not restore that saved plan.')
    } finally {
      setSavingAction('')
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
            <select id="meal-plan-duration" value={duration} onChange={(event) => setDuration(event.target.value as 'daily' | 'weekly')} disabled={loading || generating || savingAction !== ''}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="meal-plan-start-date">Start date</label>
            <input id="meal-plan-start-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required disabled={loading || generating || savingAction !== ''} />
          </div>
          <div className="field">
            <label htmlFor="meal-plan-meals">Meals per day</label>
            <select id="meal-plan-meals" value={mealsPerDay} onChange={(event) => setMealsPerDay(event.target.value)} required disabled={loading || generating || savingAction !== ''}>
              <option value="" disabled>Select from your saved schedule</option>
              {[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="meal-plan-snacks">Snacks per day</label>
            <select id="meal-plan-snacks" value={snacksPerDay} onChange={(event) => setSnacksPerDay(event.target.value)} required disabled={loading || generating || savingAction !== ''}>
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
          <button className="btn btn-primary" type="submit" disabled={loading || generating || savingAction !== '' || !settings?.ready || !settings.timezone || !startDate || !mealsPerDay || snacksPerDay === ''}>
            {generating ? 'Generating plan…' : plan ? 'Regenerate plan' : 'Generate plan'}
          </button>
        </div>
      </form>
    </section>

    {actionError && <div className="meal-plan-message meal-plan-error" role="alert">{actionError}</div>}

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
            <div className="meal-plan-day-tools">
              <span>{day.meals.length} planned meals</span>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => openAddMeal(day.date)} disabled={savingAction !== '' || generating}>+ Add meal</button>
            </div>
            {day.meals.map((meal, mealIndex) => <article className="meal-plan-meal" key={meal.id || `${day.date}:${mealIndex}:${meal.recipe_id}:${meal.slot}`}>
              <div className="meal-plan-time"><time dateTime={meal.planned_at}>{formatTime(meal.planned_at, plan.timezone)}</time><strong>{meal.slot}</strong></div>
              <div className="meal-plan-meal-main">
                <strong>{meal.title}</strong>
                <span>{nutritionLine(meal.nutrition).join(' · ')}</span>
                <small>{meal.reason ? `${meal.reason} · ` : ''}{meal.servings.toFixed(2)} servings</small>
              </div>
              <div className="meal-plan-meal-actions">
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => void regenerateMeal(day.date, mealIndex)} disabled={savingAction !== '' || generating}>
                  {savingAction.endsWith('/regenerate-meal') ? 'Regenerating…' : 'Regenerate'}
                </button>
                {meal.alternatives.length > 0 && <details className="meal-plan-alternatives">
                  <summary>Alternatives ({meal.alternatives.length})</summary>
                  <div className="meal-plan-alternative-list">{meal.alternatives.map((alternative) => <div className="meal-plan-alternative" key={alternative.recipe_id}>
                    <strong>{alternative.title}</strong>
                    <span>{nutritionLine(alternative.nutrition).join(' · ')}</span>
                    <button className="btn btn-ghost btn-xs" type="button" onClick={() => void chooseAlternative(day.date, mealIndex, alternative.recipe_id)} disabled={savingAction !== '' || generating}>
                      {savingAction.endsWith('/alternatives') ? 'Saving…' : 'Choose this meal'}
                    </button>
                  </div>)}</div>
                </details>}
                <details className="meal-plan-swap">
                  <summary>Move or swap</summary>
                  <form onSubmit={(event) => void swapMeals(event, day.date, mealIndex)}>
                    <label className="meal-plan-swap-label" htmlFor={`meal-plan-swap-${day.date}-${mealIndex}`}>Choose another meal slot</label>
                    <select id={`meal-plan-swap-${day.date}-${mealIndex}`} value={swapTargets[`${day.date}:${mealIndex}`] || ''} onChange={(event) => setSwapTargets((current) => ({ ...current, [`${day.date}:${mealIndex}`]: event.target.value }))} disabled={savingAction !== '' || generating}>
                      <option value="">Choose a meal slot</option>
                      {plan.days.flatMap((targetDay) => targetDay.meals.map((targetMeal, targetIndex) => ({ targetDay, targetMeal, targetIndex })))
                        .filter(({ targetDay, targetIndex }) => targetDay.date !== day.date || targetIndex !== mealIndex)
                        .map(({ targetDay, targetMeal, targetIndex }) => <option key={`${targetDay.date}|${targetIndex}`} value={`${targetDay.date}|${targetIndex}`}>{targetDay.date} · {targetMeal.slot}</option>)}
                    </select>
                    <button className="btn btn-ghost btn-xs" type="submit" disabled={savingAction !== '' || generating || !swapTargets[`${day.date}:${mealIndex}`]}>
                      {savingAction.endsWith('/swaps') ? 'Saving…' : 'Swap meals'}
                    </button>
                  </form>
                </details>
              </div>
            </article>)}
          </div>
        </details>)}
      </div>}
    </section>

    <section className="card meal-plan-shopping" id="shopping-list">
      <div className="card-header">
        <div>
          <div className="card-title">Shopping list</div>
          <div className="card-sub">Build a list from a saved meal plan or one planned meal.</div>
        </div>
      </div>
      {!plan && <div className="meal-plan-empty"><strong>No saved meal plan yet</strong><span>Generate a plan before creating its shopping list.</span></div>}
      {plan && <>
        <div className="meal-plan-shopping-controls">
          <div className="field">
            <label htmlFor="shopping-scope">Shopping for</label>
            <select id="shopping-scope" value={shoppingScope} onChange={(event) => { setShoppingScope(event.target.value as 'plan' | 'meal'); setShoppingList(null); setShoppingSelectedItems([]) }} disabled={shoppingLoading || shoppingSaving}>
              <option value="plan">Whole {plan.duration === 'weekly' ? 'week' : 'day'}</option>
              <option value="meal">Specific meal</option>
            </select>
          </div>
          {shoppingScope === 'meal' && <div className="field">
            <label htmlFor="shopping-meal">Choose a meal</label>
            <select id="shopping-meal" value={shoppingMealKey} onChange={(event) => { setShoppingMealKey(event.target.value); setShoppingList(null); setShoppingSelectedItems([]) }} disabled={shoppingLoading || shoppingSaving}>
              <option value="">Choose a planned meal</option>
              {plan.days.flatMap((day) => day.meals.map((meal, mealIndex) => ({ day, meal, mealIndex }))).map(({ day, meal, mealIndex }) => {
                const key = `${day.date}|${mealIndex}`
                return <option key={key} value={key}>{day.date} · {meal.slot} · {meal.title}</option>
              })}
            </select>
          </div>}
        </div>
        <div className="meal-plan-actions">
          <button className="btn btn-primary" type="button" onClick={() => void generateShoppingList()} disabled={shoppingLoading || shoppingSaving || generating || savingAction !== '' || (shoppingScope === 'meal' && !shoppingMealKey)}>
            {shoppingLoading ? 'Building list…' : shoppingList ? 'Refresh shopping list' : 'Generate shopping list'}
          </button>
        </div>
        {shoppingError && <div className="meal-plan-message meal-plan-error" role="alert">{shoppingError}</div>}
        {shoppingLoading && <div className="meal-plan-empty">Loading recipe ingredients…</div>}
        {!shoppingList && !shoppingLoading && <div className="meal-plan-empty"><span>Choose a source to see its ingredients.</span></div>}
        {shoppingList && <>
          <div className="meal-plan-shopping-toolbar">
            <span>{shoppingList.source_label} · {shoppingList.items.filter((item) => !item.removed).length} ingredients</span>
            <div className="meal-plan-shopping-toolbar-actions">
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void saveShoppingChanges()} disabled={shoppingSaving || shoppingLoading}>
                {shoppingSaving ? 'Saving…' : 'Save quantity changes'}
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void saveShoppingChanges(true)} disabled={shoppingSaving || shoppingLoading || shoppingSelectedItems.length === 0}>
                Remove selected
              </button>
            </div>
          </div>
          <div className="meal-plan-shopping-grid">
            {shoppingCategories.map((category) => {
              const items = shoppingList.items.filter((item) => !item.removed && item.category === category)
              if (items.length === 0) return null
              return <section className="meal-plan-shopping-category" key={category}>
                <h3>{category}</h3>
                {items.map((item) => <div className="meal-plan-shopping-item" key={item.id}>
                  <label>
                    <input type="checkbox" aria-label={`Select ${item.name} to remove`} checked={shoppingSelectedItems.includes(item.id)} onChange={(event) => setShoppingSelectedItems((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} disabled={shoppingSaving} />
                    <span>{item.name}</span>
                  </label>
                  <span className="meal-plan-shopping-quantity">
                    {item.quantity === null || item.unit === null ? <span>Quantity unavailable</span> : <>
                      <input type="number" min="0.01" step="0.01" aria-label={`${item.name} quantity in ${item.unit}`} value={item.quantity} onChange={(event) => {
                        if (event.target.value === '') return
                        const value = event.target.value
                        setShoppingList((current) => current ? { ...current, items: current.items.map((currentItem) => currentItem.id === item.id ? { ...currentItem, quantity: value } : currentItem) } : current)
                      }} disabled={shoppingSaving} />
                      {item.unit}
                    </>}
                  </span>
                </div>)}
              </section>
            })}
          </div>
          {shoppingList.items.length > 0 && shoppingList.items.every((item) => item.removed) && <div className="meal-plan-empty"><span>All ingredients in this list have been removed.</span></div>}
          {shoppingList.items.length === 0 && <div className="meal-plan-empty"><span>No catalog ingredient lines are available for this source.</span></div>}
          {shoppingList.items.some((item) => item.removed) && <details className="meal-plan-shopping-removed-count">
            <summary>Removed ingredients ({shoppingList.items.filter((item) => item.removed).length})</summary>
            <div className="meal-plan-version-list meal-plan-shopping-removed-list">{shoppingList.items.filter((item) => item.removed).map((item) => <div className="meal-plan-version" key={item.id}>
              <div><strong>{item.name}</strong><span>{item.quantity === null ? 'Quantity unavailable' : `${item.quantity} ${item.unit || ''}`}</span></div>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void restoreShoppingItem(item.id)} disabled={shoppingSaving}>Restore</button>
            </div>)}</div>
          </details>}
        </>}
      </>}
    </section>

    <section className="card meal-plan-history">
      <div className="card-header">
        <div>
          <div className="card-title">Saved plans</div>
          <div className="card-sub">Review an earlier plan or restore it as your current plan.</div>
        </div>
      </div>
      {versionsError && <div className="meal-plan-message meal-plan-error" role="alert">{versionsError}</div>}
      {versionsLoading && <div className="meal-plan-empty">Loading saved plans…</div>}
      {!versionsLoading && versions.filter((version) => version.id !== plan?.id).length === 0 && <div className="meal-plan-empty"><span>No earlier saved plans yet.</span></div>}
      {!versionsLoading && versions.filter((version) => version.id !== plan?.id).length > 0 && <div className="meal-plan-version-list">
        {versions.filter((version) => version.id !== plan?.id).map((version) => <div className="meal-plan-version" key={version.id}>
          <div><strong>{version.duration === 'daily' ? 'Daily plan' : 'Weekly plan'} · {version.start_date}</strong><span>{version.meals_per_day} meals + {version.snacks_per_day} snacks per day</span><time dateTime={version.created_at}>{new Date(version.created_at).toLocaleString()}</time></div>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void restoreVersion(version)} disabled={savingAction !== '' || generating}>
            {savingAction === version.id ? 'Restoring…' : 'Restore version'}
          </button>
        </div>)}
      </div>}
    </section>

    {addDate && <div className="modal-backdrop meal-plan-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAddDate('') }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="meal-plan-add-title">
        <header className="modal-header">
          <h2 className="modal-title" id="meal-plan-add-title">Add a meal</h2>
          <button className="icon-btn" type="button" aria-label="Close" onClick={() => setAddDate('')}>×</button>
        </header>
        <form className="modal-body" onSubmit={addMeal}>
          <div className="field">
            <label htmlFor="meal-plan-add-search">Search catalog recipes</label>
          <div className="meal-plan-recipe-search"><input id="meal-plan-add-search" type="search" value={addRecipeSearch} onChange={(event) => setAddRecipeSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchRecipeOptions(addType, addRecipeSearch) } }} placeholder="Search by recipe or cuisine" /><button className="btn btn-ghost btn-sm" type="button" onClick={() => void searchRecipeOptions(addType, addRecipeSearch)} disabled={recipeOptionsLoading || savingAction !== '' || generating}>Search</button></div>
          </div>
          {recipeOptionsError && <div className="meal-plan-message meal-plan-error" role="alert">{recipeOptionsError}</div>}
          <div className="field"><label htmlFor="meal-plan-add-recipe">Recipe</label><select id="meal-plan-add-recipe" value={selectedRecipeId} onChange={(event) => setSelectedRecipeId(event.target.value)} required disabled={recipeOptionsLoading || recipeOptions.length === 0}>
            {recipeOptionsLoading && <option value="">Loading catalog recipes…</option>}
            {!recipeOptionsLoading && recipeOptions.length === 0 && <option value="">No eligible recipes found</option>}
            {recipeOptions.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.title}{recipe.cuisine ? ` · ${recipe.cuisine}` : ''}</option>)}
          </select></div>
          <div className="meal-plan-form-grid">
            <div className="field"><label htmlFor="meal-plan-add-type">Meal or snack</label><select id="meal-plan-add-type" value={addType} onChange={changeAddType} disabled={savingAction !== ''}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option></select></div>
            <div className="field"><label htmlFor="meal-plan-add-time">Time</label><input id="meal-plan-add-time" type="time" value={addTime} onChange={(event) => setAddTime(event.target.value)} required /></div>
            <div className="field"><label htmlFor="meal-plan-add-servings">Servings</label><input id="meal-plan-add-servings" type="number" min="0.5" max="10" step="0.5" value={addServings} onChange={(event) => setAddServings(event.target.value)} required /></div>
          </div>
          <div className="meal-plan-message">Adding to <time dateTime={addDate}>{addDate}</time> · Nutrition comes from the recipe ingredients.</div>
          <div className="meal-plan-actions"><button className="btn btn-ghost" type="button" onClick={() => setAddDate('')}>Cancel</button><button className="btn btn-primary" type="submit" disabled={savingAction !== '' || generating || recipeOptionsLoading || !selectedRecipeId || !addTime || !addServings}>{savingAction.endsWith('/meals') ? 'Adding…' : 'Add to plan'}</button></div>
        </form>
      </section>
    </div>}
  </div>
}
