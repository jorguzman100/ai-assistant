// Build daily and weekly meal plans from the saved profile and recipe catalog
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { api } from '../lib/api'
import type { MarkDataChanged, NavigateToPage } from '../types'
import RecipeImage from '../components/RecipeImage'
import AiAttribution from '../components/AiAttribution'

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

type FoodPreferences = {
  dietary_preferences: string[]
  dietary_restrictions: string[]
  cuisine_preferences: string[]
  disliked_ingredients: string[]
}
type ProfileEditSection = 'preferences' | 'targets' | 'schedule'

type PlannedMeal = {
  id?: string
  slot_key: string
  recipe_id: string
  title: string
  image_url?: string | null
  meal_type: string
  slot: string
  planned_at: string
  servings: number
  nutrition: Record<string, number>
  reason: string
  alternatives: PlannedMeal[]
  allergen_data_unknown?: boolean
  generation_notice?: string | null
  manual?: boolean
  consumed?: boolean
  ai_metadata?: AiAttributionData | AiAttributionData[] | null
}

type AiAttributionData = { provider?: string; model?: string; tokens_used?: number | null; latency_ms?: number | null; steps?: AiAttributionData[] }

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
  generation_notice?: string | null
  days: PlannedDay[]
  ai_metadata?: AiAttributionData | AiAttributionData[] | null
}

type PlannerResponse = { settings: MealPlanSettings; plan: MealPlan | null; today?: string }
type PlanVersion = { id: string; duration: 'daily' | 'weekly'; start_date: string; created_at: string; meals_per_day: number; snacks_per_day: number }
type IngredientOption = { id: string; label: string; value: string }
type RecipeOption = { id: string; title: string; cuisine: string | null; meal_type: string; summary: string | null; total_minutes: number | null; dietary_tags: string[]; image_url: string | null; per_serving: Record<string, number> | null; allergen_data_unknown?: boolean }
type ShoppingItem = { id: string; ingredient_id: string; name: string; category: string; quantity: string | null; unit: string | null; removed: boolean }
type ShoppingList = { id: string; plan_id: string; scope: 'plan' | 'day' | 'meal'; scope_key: string; source_label: string; items: ShoppingItem[] }
type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

type MealPlannerProps = { dataVersion: number; onDataChanged?: MarkDataChanged; onNavigate?: NavigateToPage }
const shoppingCategories = ['Protein', 'Vegetables', 'Grains', 'Fruits & Berries', 'Dairy', 'Pantry']
const dietaryOptions = ['vegetarian', 'vegan', 'pescatarian', 'keto', 'mediterranean', 'flexitarian', 'paleo', 'low-carb', 'high-protein', 'dash', 'low-fodmap', 'gluten-free', 'dairy-free', 'plant-based', 'whole30']
const allergyOptions = ['milk', 'lactose', 'eggs', 'peanuts', 'tree nuts', 'wheat', 'soy', 'fish', 'shellfish', 'sesame', 'mustard']
const micronutrients = [
  { key: 'iron', label: 'Iron', unit: 'mg' }, { key: 'vitamin_d', label: 'Vitamin D', unit: 'µg' },
  { key: 'vitamin_b12', label: 'Vitamin B12', unit: 'µg' }, { key: 'calcium', label: 'Calcium', unit: 'mg' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg' }, { key: 'potassium', label: 'Potassium', unit: 'mg' },
  { key: 'omega_3', label: 'Omega-3', unit: 'g' }, { key: 'vitamin_c', label: 'Vitamin C', unit: 'mg' },
]
const timezoneOptions = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/Tallinn', 'Europe/London', 'America/New_York', 'Asia/Tokyo']
const mealTimeFields = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack_1', 'Snack 1'], ['snack_2', 'Snack 2'], ['snack_3', 'Snack 3']]

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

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

function targetPercent(value: number | undefined, target: number | undefined) {
  if (value == null || target == null || !Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return null
  return Math.round((value / target) * 100)
}

function calorieProgressStatus(calories: number, target: number) {
  if (!target || calories < target * 0.9) return 'below'
  if (calories > target * 1.1) return 'above'
  return 'on-target'
}

function nutritionLine(nutrition: Record<string, number>) {
  return [
    { key: 'calories', label: 'Calories', unit: 'kcal' },
    { key: 'protein', label: 'Protein', unit: 'g' },
    { key: 'carbs', label: 'Carbs', unit: 'g' },
    { key: 'fats', label: 'Fat', unit: 'g' },
  ].map((item) => `${item.label} ${formatNutrient(nutrition[item.key], item.unit)}`)
}

export default function MealPlanner({ dataVersion, onDataChanged }: MealPlannerProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [preferencesLoading, setPreferencesLoading] = useState(false)
  const [preferencesSaving, setPreferencesSaving] = useState(false)
  const [preferencesError, setPreferencesError] = useState('')
  const [profileBase, setProfileBase] = useState<Record<string, unknown> | null>(null)
  const [profileEditSection, setProfileEditSection] = useState<ProfileEditSection>('preferences')
  const [preferenceDraft, setPreferenceDraft] = useState<FoodPreferences>({ dietary_preferences: [], dietary_restrictions: [], cuisine_preferences: [], disliked_ingredients: [] })
  const [targetDraft, setTargetDraft] = useState({ calorie_target: '', macronutrient_targets: { protein: '', carbs: '', fats: '' } })
  const [scheduleDraft, setScheduleDraft] = useState({ meals_per_day: '', snacks_per_day: '', timezone: '', preferred_meal_times: {} as Record<string, string> })
  const [customChip, setCustomChip] = useState<Record<string, string>>({})
  const [timezoneSearch, setTimezoneSearch] = useState('')
  const [timezoneSearchOpen, setTimezoneSearchOpen] = useState(false)
  const [cuisineSearch, setCuisineSearch] = useState('')
  const [ingredientSearch, setIngredientSearch] = useState('')
  const [cuisineOptions, setCuisineOptions] = useState<{ value: string; label: string }[]>([])
  const [ingredientOptions, setIngredientOptions] = useState<{ value: string; label: string }[]>([])
  const [cuisineMatches, setCuisineMatches] = useState<{ value: string; label: string }[]>([])
  const [ingredientMatches, setIngredientMatches] = useState<{ value: string; label: string }[]>([])
  const [preferenceSearchStatus, setPreferenceSearchStatus] = useState<Record<'cuisine' | 'ingredient', 'idle' | 'loading' | 'error'>>({ cuisine: 'idle', ingredient: 'idle' })
  const [settings, setSettings] = useState<MealPlanSettings | null>(null)
  const [today, setToday] = useState('')
  const [duration, setDuration] = useState<'daily' | 'weekly'>('weekly')
  const [startDate, setStartDate] = useState('')
  const [mealsPerDay, setMealsPerDay] = useState('')
  const [snacksPerDay, setSnacksPerDay] = useState('')
  const [savingSchedule, setSavingSchedule] = useState(false)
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
  const [actionNotice, setActionNotice] = useState('')
  const [savingAction, setSavingAction] = useState('')
  const [regeneratingMeal, setRegeneratingMeal] = useState('')
  const [addType, setAddType] = useState<MealType>('lunch')
  const [addTime, setAddTime] = useState('12:30')
  const [addRecipeSearch, setAddRecipeSearch] = useState('')
  const [addDietaryTags, setAddDietaryTags] = useState<string[]>([])
  const [addAllergens, setAddAllergens] = useState<string[]>([])
  const [addIncludeIngredient, setAddIncludeIngredient] = useState<IngredientOption | null>(null)
  const [addExcludedIngredients, setAddExcludedIngredients] = useState<IngredientOption[]>([])
  const [addIngredientSearch, setAddIngredientSearch] = useState({ include: '', exclude: '' })
  const [addIngredientOptions, setAddIngredientOptions] = useState<{ include: IngredientOption[]; exclude: IngredientOption[] }>({ include: [], exclude: [] })
  const [addNumericFilters, setAddNumericFilters] = useState<Record<string, string>>({})
  const [addMaxMinutes, setAddMaxMinutes] = useState('')
  const [addMicronutrient, setAddMicronutrient] = useState('')
  const [addMicronutrientMin, setAddMicronutrientMin] = useState('')
  const [addFiltersOpen, setAddFiltersOpen] = useState(false)
  const [recipeOptions, setRecipeOptions] = useState<RecipeOption[]>([])
  const [recipeOptionsLoading, setRecipeOptionsLoading] = useState(false)
  const [recipeOptionsError, setRecipeOptionsError] = useState('')
  const [selectedRecipeId, setSelectedRecipeId] = useState('')
  const recipeSearchRequest = useRef(0)
  const [addServings, setAddServings] = useState('1')
  const [swapTargets, setSwapTargets] = useState<Record<string, string>>({})
  const [draggedMeal, setDraggedMeal] = useState('')
  const [dropTarget, setDropTarget] = useState('')
  const [shoppingScope, setShoppingScope] = useState<'plan' | 'day' | 'meal'>('plan')
  const [shoppingDay, setShoppingDay] = useState('')
  const [shoppingMealKey, setShoppingMealKey] = useState('')
  const [shoppingList, setShoppingList] = useState<ShoppingList | null>(null)
  const [shoppingLoading, setShoppingLoading] = useState(false)
  const [shoppingSaving, setShoppingSaving] = useState(false)
  const [shoppingError, setShoppingError] = useState('')
  const [shoppingSelectedItems, setShoppingSelectedItems] = useState<string[]>([])

  useEffect(() => {
    setShoppingScope('plan')
    setShoppingMealKey('')
    setShoppingDay(plan?.days[0]?.date || '')
    setShoppingList(null)
    setShoppingSelectedItems([])
    setShoppingError('')
  }, [plan?.id])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    setVersionsError('')
    api<PlannerResponse>('/api/meal-plans/current')
      .then((result) => {
        if (!active) return
        setSettings(result.settings)
        setToday(result.today || dateInTimezone(result.settings.timezone))
        setPlan(result.plan)
        setDuration(result.plan?.duration || 'weekly')
        setStartDate(result.plan?.start_date || dateInTimezone(result.settings.timezone))
        setMealsPerDay(String(result.settings.meals_per_day ?? 3))
        setSnacksPerDay(String(result.settings.snacks_per_day ?? 0))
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
  }, [dataVersion])

  useEffect(() => {
    if (!addDate || !settings) return
    setAddDietaryTags(settings.dietary_preferences.map((value) => value.toLowerCase().replace(/_/g, '-')).filter((value) => dietaryOptions.includes(value)))
    setAddAllergens(settings.dietary_restrictions.map((value) => value.toLowerCase().replace(/_/g, ' ')).filter((value) => allergyOptions.includes(value)))
  }, [addDate, settings])

  useEffect(() => {
    if (!preferencesOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreferencesOpen(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [preferencesOpen])

  useEffect(() => {
    if (!preferencesOpen || profileEditSection !== 'preferences') return
    let cancelled = false
    const searches = ([['cuisine', cuisineSearch], ['ingredient', ingredientSearch]] as const).map(([field, query]) => {
      const trimmedQuery = query.trim()
      const setMatches = field === 'cuisine' ? setCuisineMatches : setIngredientMatches
      if (!trimmedQuery) {
        setMatches([])
        setPreferenceSearchStatus((current) => ({ ...current, [field]: 'idle' }))
        return null
      }
      setMatches([])
      setPreferenceSearchStatus((current) => ({ ...current, [field]: 'loading' }))
      return window.setTimeout(() => {
        api<{ options: { value: string; label: string }[] }>(`/api/nutrition-preferences/options?field=${field}&q=${encodeURIComponent(trimmedQuery)}`)
          .then((result) => {
            if (cancelled) return
            setMatches(result.options || [])
            setPreferenceSearchStatus((current) => ({ ...current, [field]: 'idle' }))
          })
          .catch(() => {
            if (cancelled) return
            setMatches([])
            setPreferenceSearchStatus((current) => ({ ...current, [field]: 'error' }))
          })
      }, 180)
    }).filter((timer): timer is number => timer !== null)
    return () => { cancelled = true; searches.forEach(window.clearTimeout) }
  }, [preferencesOpen, profileEditSection, cuisineSearch, ingredientSearch])

  useEffect(() => {
    if (!addDate) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAddDate('') }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [addDate])

  useEffect(() => {
    if (!addDate) return
    let cancelled = false
    const timers = (['include', 'exclude'] as const).map((kind) => {
      const text = addIngredientSearch[kind].trim()
      if (!text) {
        setAddIngredientOptions((current) => ({ ...current, [kind]: [] }))
        return null
      }
      return window.setTimeout(() => {
        api<{ options: IngredientOption[] }>(`/api/nutrition-preferences/options?field=ingredient&q=${encodeURIComponent(text)}`)
          .then((result) => { if (!cancelled) setAddIngredientOptions((current) => ({ ...current, [kind]: result.options || [] })) })
          .catch(() => { if (!cancelled) setAddIngredientOptions((current) => ({ ...current, [kind]: [] })) })
      }, 180)
    }).filter((timer): timer is number => timer !== null)
    return () => { cancelled = true; timers.forEach(window.clearTimeout) }
  }, [addDate, addIngredientSearch.include, addIngredientSearch.exclude])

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
    setActionNotice('')
    setSavingAction(path)
    try {
      const result = await api<{ plan: MealPlan }>(path, { method: 'POST', body: JSON.stringify(body), timeout })
      setPlan(result.plan)
      setSwapTargets({})
      if (path.endsWith('/swaps')) setActionNotice('Meal positions updated.')
      if (path.endsWith('/remove-meal')) setActionNotice('Meal removed from your plan.')
      await refreshVersions()
      return true
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update this meal plan. Please try again.')
      return false
    } finally {
      setSavingAction('')
    }
  }

  async function setMealConsumed(dayDate: string, slotKey: string, consumed: boolean) {
    if (!plan) return
    const previousValue = plan.days.find((day) => day.date === dayDate)?.meals.find((meal) => meal.slot_key === slotKey)?.consumed || false
    setActionError('')
    setActionNotice('')
    setSavingAction(`consumption:${slotKey}`)
    setPlan((current) => current ? {
      ...current,
      days: current.days.map((day) => day.date === dayDate
        ? { ...day, meals: day.meals.map((meal) => meal.slot_key === slotKey ? { ...meal, consumed } : meal) }
        : day),
    } : current)
    try {
      await api(`/api/meal-plans/${encodeURIComponent(plan.id)}/consumption`, {
        method: 'PATCH',
        body: JSON.stringify({ slot_key: slotKey, consumed }),
      })
      onDataChanged?.()
    } catch (error) {
      setPlan((current) => current ? {
        ...current,
        days: current.days.map((day) => day.date === dayDate
          ? { ...day, meals: day.meals.map((meal) => meal.slot_key === slotKey ? { ...meal, consumed: previousValue } : meal) }
          : day),
      } : current)
      setActionError(error instanceof Error ? error.message : 'Could not update this meal.')
    } finally {
      setSavingAction('')
    }
  }

  async function generateShoppingList() {
    if (!plan) return
    setShoppingError('')
    setShoppingLoading(true)
    try {
      const request: { scope: 'plan' | 'day' | 'meal'; date?: string; meal_index?: number } = { scope: shoppingScope }
      if (shoppingScope === 'day') {
        if (!shoppingDay) {
          setShoppingError('Choose a planned day first.')
          return
        }
        request.date = shoppingDay
      }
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

  async function searchRecipeOptions(mealType: MealType = addType, includeFilters = true, query = addRecipeSearch) {
    const requestId = ++recipeSearchRequest.current
    setAddFiltersOpen(false)
    setRecipeOptionsLoading(true)
    setRecipeOptionsError('')
    try {
      const params = new URLSearchParams({ meal_type: mealType })
      if (query.trim()) params.set('q', query.trim())
      if (includeFilters) {
        if (addDietaryTags.length) params.set('dietary_tags', addDietaryTags.join(','))
        if (addAllergens.length) params.set('allergens', addAllergens.join(','))
        if (addIncludeIngredient) params.set('include_ingredient_id', addIncludeIngredient.id)
        if (addExcludedIngredients.length) params.set('exclude_ingredient_ids', addExcludedIngredients.map((item) => item.id).join(','))
        Object.entries(addNumericFilters).forEach(([key, value]) => { if (value !== '') params.set(key, value) })
        if (addMaxMinutes) params.set('max_minutes', addMaxMinutes)
        if (addMicronutrient) params.set('micronutrient', addMicronutrient)
        if (addMicronutrientMin) params.set('micronutrient_min', addMicronutrientMin)
      }
      const result = await api<{ recipes: RecipeOption[] }>(`/api/recipes?${params.toString()}`)
      if (requestId !== recipeSearchRequest.current) return
      setRecipeOptions(result.recipes || [])
      setSelectedRecipeId(result.recipes?.[0]?.id || '')
    } catch (error) {
      if (requestId !== recipeSearchRequest.current) return
      setRecipeOptions([])
      setSelectedRecipeId('')
      setRecipeOptionsError(error instanceof Error ? error.message : 'Could not load catalog recipes.')
    } finally {
      if (requestId === recipeSearchRequest.current) setRecipeOptionsLoading(false)
    }
  }

  function openAddMeal(date: string) {
    setActionError('')
    setAddDate(date)
    setAddType('lunch')
    setAddTime(settings?.preferred_meal_times.lunch || '')
    setAddRecipeSearch('')
    setAddDietaryTags((settings?.dietary_preferences || []).map((value) => value.toLowerCase().replace(/_/g, '-')).filter((value) => dietaryOptions.includes(value)))
    setAddAllergens((settings?.dietary_restrictions || []).map((value) => value.toLowerCase().replace(/_/g, ' ')).filter((value) => allergyOptions.includes(value)))
    setAddIncludeIngredient(null)
    setAddExcludedIngredients([])
    setAddIngredientSearch({ include: '', exclude: '' })
    setAddNumericFilters({})
    setAddMaxMinutes('')
    setAddMicronutrient('')
    setAddMicronutrientMin('')
    setAddFiltersOpen(false)
    setAddServings('1')
    setRecipeOptions([])
    setSelectedRecipeId('')
    void searchRecipeOptions('lunch', false, '')
  }

  function changeAddType(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value as MealType
    setAddType(value)
    setAddTime(settings?.preferred_meal_times[value === 'snack' ? 'snack_1' : value] || '')
    void searchRecipeOptions(value)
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
      const message = error instanceof Error ? error.message : ''
      setGenerationError(/429|rate.?limit|quota/i.test(message)
        ? 'Meal plan generation is temporarily rate-limited by the AI providers. Your saved plans are unchanged; please try again later.'
        : message || 'The meal plan could not be generated. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  async function savePlanSchedule(nextMeals: string, nextSnacks: string) {
    setMealsPerDay(nextMeals)
    setSnacksPerDay(nextSnacks)
    setPreferencesError('')
    setSavingSchedule(true)
    try {
      const current = await api<{ profile: Record<string, unknown>; unit_preference?: string }>('/api/health_profile')
      await api('/api/health_profile', {
        method: 'PUT',
        body: JSON.stringify({
          profile: {
            ...current.profile,
            outdoor_walking_minutes: current.profile.outdoor_walking_minutes ?? current.profile.outdoor_minutes ?? current.profile.walking_minutes ?? null,
            unit_preference: current.unit_preference || 'metric',
            meals_per_day: Number(nextMeals),
            snacks_per_day: Number(nextSnacks),
          },
        }),
      })
      onDataChanged?.()
    } catch (error) {
      setMealsPerDay(String(settings?.meals_per_day ?? 3))
      setSnacksPerDay(String(settings?.snacks_per_day ?? 0))
      setPreferencesError(error instanceof Error ? error.message : 'Meal schedule could not be saved.')
    } finally {
      setSavingSchedule(false)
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

  async function moveMeal(sourceDate: string, sourceIndex: number, targetDate: string, targetIndex: number) {
    if (!plan) return
    await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/swaps`, {
      source_date: sourceDate,
      source_index: sourceIndex,
      target_date: targetDate,
      target_index: targetIndex,
    })
    setDraggedMeal('')
    setDropTarget('')
  }

  async function swapMeals(event: FormEvent<HTMLFormElement>, date: string, mealIndex: number) {
    event.preventDefault()
    const target = swapTargets[`${date}:${mealIndex}`] || ''
    const [targetDate, targetIndex] = target.split('|')
    if (!targetDate || targetIndex == null) return
    const disclosure = event.currentTarget.closest('details')
    await moveMeal(date, mealIndex, targetDate, Number(targetIndex))
    if (disclosure instanceof HTMLDetailsElement) disclosure.open = false
  }

  async function regenerateMeal(date: string, mealIndex: number) {
    if (!plan) return
    const key = `${date}|${mealIndex}`
    setRegeneratingMeal(key)
    try {
      await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/regenerate-meal`, { date, meal_index: mealIndex }, 300000)
    } finally {
      setRegeneratingMeal('')
    }
  }

  async function removeMeal(date: string, mealIndex: number) {
    if (!plan) return
    await savePlanAction(`/api/meal-plans/${encodeURIComponent(plan.id)}/remove-meal`, { date, meal_index: mealIndex })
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

  async function openPreferences(section: ProfileEditSection = 'preferences') {
    setPreferencesError('')
    setPreferencesLoading(true)
    try {
      const [profileResult, cuisines, ingredients] = await Promise.all([
        api<{ profile: Record<string, unknown>; unit_preference?: string }>('/api/health_profile'),
        api<{ options: { value: string; label: string }[] }>('/api/nutrition-preferences/options?field=cuisine'),
        api<{ options: { value: string; label: string }[] }>('/api/nutrition-preferences/options?field=ingredient'),
      ])
      const profile = profileResult.profile || {}
      const macros = profile.macronutrient_targets && typeof profile.macronutrient_targets === 'object' ? profile.macronutrient_targets as Record<string, number | null> : {}
      const mealTimes = profile.preferred_meal_times && typeof profile.preferred_meal_times === 'object' ? profile.preferred_meal_times as Record<string, string | null> : {}
      setProfileBase({ ...profile, outdoor_walking_minutes: profile.outdoor_walking_minutes ?? profile.outdoor_minutes ?? profile.walking_minutes ?? null, unit_preference: profileResult.unit_preference || 'metric' })
      setProfileEditSection(section)
      setPreferenceDraft({
        dietary_preferences: stringList(profile.dietary_preferences),
        dietary_restrictions: stringList(profile.dietary_restrictions),
        cuisine_preferences: stringList(profile.cuisine_preferences),
        disliked_ingredients: stringList(profile.disliked_ingredients),
      })
      setTargetDraft({
        calorie_target: profile.calorie_target == null ? '' : String(profile.calorie_target),
        macronutrient_targets: { protein: macros.protein == null ? '' : String(macros.protein), carbs: macros.carbs == null ? '' : String(macros.carbs), fats: macros.fats == null ? '' : String(macros.fats) },
      })
      setScheduleDraft({
        meals_per_day: profile.meals_per_day == null ? '' : String(profile.meals_per_day),
        snacks_per_day: profile.snacks_per_day == null ? '' : String(profile.snacks_per_day),
        timezone: typeof profile.timezone === 'string' ? profile.timezone : '',
        preferred_meal_times: Object.fromEntries(mealTimeFields.map(([key]) => [key, mealTimes[key] || ''])),
      })
      setCuisineOptions(cuisines.options || [])
      setIngredientOptions(ingredients.options || [])
      setTimezoneSearch(typeof profile.timezone === 'string' ? profile.timezone : '')
      setPreferencesOpen(true)
    } catch (error) {
      setPreferencesError(error instanceof Error ? error.message : 'Food preferences could not be loaded.')
    } finally {
      setPreferencesLoading(false)
    }
  }

  function togglePreference(field: keyof FoodPreferences, value: string) {
    setPreferenceDraft((current) => ({
      ...current,
      [field]: current[field].includes(value) ? current[field].filter((item) => item !== value) : [...current[field], value],
    }))
  }

  function addCustomPreference(field: 'dietary_preferences' | 'dietary_restrictions') {
    const value = (customChip[field] || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!value) return
    setPreferenceDraft((current) => ({ ...current, [field]: [...new Set([...current[field], value])] }))
    setCustomChip((current) => ({ ...current, [field]: '' }))
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profileBase) return
    setPreferencesError('')
    setPreferencesSaving(true)
    try {
      let updatedProfile = { ...profileBase }
      if (profileEditSection === 'preferences') {
        updatedProfile = { ...updatedProfile, ...preferenceDraft }
      } else if (profileEditSection === 'targets') {
        updatedProfile = {
          ...updatedProfile,
          calorie_target: targetDraft.calorie_target === '' ? null : Number(targetDraft.calorie_target),
          macronutrient_targets: Object.fromEntries(Object.entries(targetDraft.macronutrient_targets).map(([key, value]) => [key, value === '' ? null : Number(value)])),
        }
      } else {
        updatedProfile = {
          ...updatedProfile,
          meals_per_day: scheduleDraft.meals_per_day === '' ? null : Number(scheduleDraft.meals_per_day),
          snacks_per_day: scheduleDraft.snacks_per_day === '' ? null : Number(scheduleDraft.snacks_per_day),
          timezone: scheduleDraft.timezone || null,
          preferred_meal_times: Object.fromEntries(mealTimeFields.map(([key]) => [key, scheduleDraft.preferred_meal_times[key] || null])),
        }
      }
      await api('/api/health_profile', {
        method: 'PUT',
        body: JSON.stringify({ profile: updatedProfile }),
      })
      onDataChanged?.()
      setPreferencesOpen(false)
    } catch (error) {
      setPreferencesError(error instanceof Error ? error.message : 'Food preferences could not be saved.')
    } finally {
      setPreferencesSaving(false)
    }
  }

  function preferenceChipGroup(title: string, field: 'dietary_preferences' | 'dietary_restrictions', choices: string[]) {
    const values = [...new Set([...choices, ...preferenceDraft[field]])]
    return <div className="pf-field span-2"><label>{title}</label><div className="chip-grid" data-topic="nutrition">{values.map((value) => <label className="chip" key={value}><input type="checkbox" checked={preferenceDraft[field].includes(value)} onChange={() => togglePreference(field, value)} /><span>{value.replace(/_/g, ' ')}</span></label>)}</div><div className="chip-add-row"><input type="text" className="chip-add-input" placeholder="Add custom…" value={customChip[field] || ''} onChange={(event) => setCustomChip((current) => ({ ...current, [field]: event.target.value }))} /><button type="button" className="btn btn-ghost btn-xs" onClick={() => addCustomPreference(field)}>+ Add</button></div></div>
  }

  function catalogPreferenceGroup(title: string, field: 'cuisine_preferences' | 'disliked_ingredients', options: { value: string; label: string }[], matches: { value: string; label: string }[], query: string, setQuery: (value: string) => void, catalogField: 'cuisine' | 'ingredient') {
    const selected = preferenceDraft[field]
    const suggestions = matches.filter((choice) => !selected.includes(choice.value))
    const status = preferenceSearchStatus[catalogField]
    return <div className="pf-field span-2 catalog-field"><label htmlFor={`planner-catalog-${field}`}>{title}</label><div className="chip-grid" data-topic="nutrition">{[...new Set([...options.map((option) => option.value), ...selected])].map((value) => { const option = options.find((item) => item.value === value); return <label className="chip" key={value}><input type="checkbox" checked={selected.includes(value)} onChange={() => togglePreference(field, value)} /><span>{option?.label || value.replace(/_/g, ' ')}</span></label> })}</div><div className="catalog-search-wrap"><input id={`planner-catalog-${field}`} type="text" className="catalog-search-input" value={query} placeholder={catalogField === 'cuisine' ? 'Search cuisines in the recipe catalog' : 'Search ingredients in the catalog'} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} onBlur={(event) => { const container = event.currentTarget.closest('.catalog-field'); if (event.relatedTarget && container?.contains(event.relatedTarget as Node)) return; setQuery('') }} />{query.trim() && <div className="catalog-suggestions" role="listbox">{status === 'loading' ? <span>Searching catalog…</span> : status === 'error' ? <span>Could not search the catalog. Try again.</span> : suggestions.length ? suggestions.map((choice) => <button type="button" role="option" key={choice.value} onMouseDown={(event) => event.preventDefault()} onClick={() => { togglePreference(field, choice.value); setQuery('') }}>{choice.label}</button>) : <span>No matching items in the catalog</span>}</div>}</div></div>
  }

  const preferenceSummary = settings ? [...new Set([...settings.dietary_preferences, ...settings.cuisine_preferences, ...settings.dietary_restrictions])] : []
  const timeSummary = settings ? Object.entries(settings.preferred_meal_times).filter(([, value]) => value).map(([key, value]) => ({ label: key.replace(/_/g, ' '), value })) : []
  const timezoneMatches = timezoneOptions.filter((zone) => zone.toLowerCase().includes(timezoneSearch.trim().toLowerCase()) || zone.replace(/_/g, ' ').toLowerCase().includes(timezoneSearch.trim().toLowerCase())).slice(0, 8)
  const profileModalTitle = profileEditSection === 'targets' ? 'Daily nutrition targets' : profileEditSection === 'schedule' ? 'Meal schedule' : 'Food preferences'
  const addFilterCount = addDietaryTags.length + addAllergens.length + Number(Boolean(addIncludeIngredient)) + addExcludedIngredients.length
    + Object.values(addNumericFilters).filter(Boolean).length + Number(Boolean(addMaxMinutes)) + Number(Boolean(addMicronutrient))

  return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button>
      <div className="topbar-title">Meal Planner</div>
      <div className="topbar-actions" />
    </header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view meal-planner-page">
      <section className="planner-intro"><p>Build a day or week around your saved nutrition goals and food preferences.</p></section>
      {loadError && <div className="meal-plan-message meal-plan-error" role="alert">{loadError}</div>}

      <section className="card planner-setup" id="meal-plan-setup">
        <div className="planner-section-heading"><div><h2>Plan setup</h2><p>Your targets, preferences, and meal times come from your saved profile.</p></div>{settings?.ready && <span className="badge badge-success">Profile ready</span>}</div>
        <form onSubmit={generatePlan}>
          <div className="planner-settings-grid">
            <div className="field"><label htmlFor="meal-plan-duration">Plan length</label><select id="meal-plan-duration" value={duration} onChange={(event) => setDuration(event.target.value as 'daily' | 'weekly')} disabled={loading || generating || savingAction !== ''}><option value="daily">One day</option><option value="weekly">One week</option></select></div>
            <div className="field"><label htmlFor="meal-plan-start-date">Start date</label><input id="meal-plan-start-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required disabled={loading || generating || savingAction !== ''} /></div>
            <div className="field"><label htmlFor="meal-plan-meals">Meals per day</label><select id="meal-plan-meals" value={mealsPerDay} onChange={(event) => void savePlanSchedule(event.target.value, snacksPerDay)} required disabled={loading || generating || savingAction !== '' || savingSchedule}><option value="" disabled>Select meals</option>{[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} meals</option>)}</select></div>
            <div className="field"><label htmlFor="meal-plan-snacks">Snacks per day</label><select id="meal-plan-snacks" value={snacksPerDay} onChange={(event) => void savePlanSchedule(mealsPerDay, event.target.value)} required disabled={loading || generating || savingAction !== '' || savingSchedule}><option value="" disabled>Select snacks</option>{[0, 1, 2, 3].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'snack' : 'snacks'}</option>)}</select></div>
          </div>
          {savingSchedule && <div className="planner-loading-note" role="status">Saving meal schedule…</div>}
          <div className="planner-profile-grid">
            <div className="planner-profile-item"><div className="planner-profile-label"><span>Daily targets</span><button className="btn btn-ghost btn-xs" type="button" onClick={() => void openPreferences('targets')} disabled={preferencesLoading}>{preferencesLoading ? 'Loading…' : 'Edit'}</button></div><strong>{settings?.calorie_target ? `${Math.round(settings.calorie_target).toLocaleString()} kcal` : 'Complete your Health Profile to calculate targets'}</strong><small>{settings?.calorie_target ? `Protein ${settings.macronutrient_targets.protein ?? '—'} g · Carbs ${settings.macronutrient_targets.carbs ?? '—'} g · Fat ${settings.macronutrient_targets.fats ?? '—'} g` : 'Your saved targets will appear here'}</small></div>
            <div className="planner-profile-item"><div className="planner-profile-label"><span>Food preferences</span><button className="btn btn-ghost btn-xs" type="button" onClick={() => void openPreferences()} disabled={preferencesLoading}>{preferencesLoading ? 'Loading…' : 'Edit'}</button></div><div className="planner-preference-chips">{preferenceSummary.length ? preferenceSummary.map((value) => <span className="planner-chip" key={value}>{value.replace(/_/g, ' ')}</span>) : <span className="planner-muted">No saved food preferences</span>}</div></div>
            <div className="planner-profile-item"><div className="planner-profile-label"><span>Meal times · {settings?.timezone || 'timezone not set'}</span><button className="btn btn-ghost btn-xs" type="button" onClick={() => void openPreferences('schedule')} disabled={preferencesLoading}>{preferencesLoading ? 'Loading…' : 'Edit'}</button></div><div className="planner-time-chips">{timeSummary.length ? timeSummary.map(({ label, value }) => <span className="planner-time-chip" key={label}><strong>{label}</strong><time>{value}</time></span>) : <span className="planner-muted">No preferred times saved</span>}</div></div>
          </div>
          {preferencesError && !preferencesOpen && <div className="meal-plan-message meal-plan-error" role="alert">{preferencesError}</div>}
          {!loading && settings && (!settings.ready || !settings.timezone) && <div className="meal-plan-message">Add your nutrition targets and timezone in Health Profile to generate a personalized plan.</div>}
          {generationError && <div className="meal-plan-message meal-plan-error planner-generation-diagnostic" role="alert">{generationError}</div>}
          {generating && <div className="planner-loading-note" role="status">Building your plan from eligible catalog recipes…</div>}
          <div className="planner-form-actions"><button className="btn btn-primary" type="submit" disabled={loading || generating || savingAction !== '' || savingSchedule || !settings?.ready || !settings.timezone || !startDate || !mealsPerDay || snacksPerDay === ''}>{generating ? 'Building plan…' : plan ? 'Regenerate plan' : 'Generate plan'}</button></div>
        </form>
      </section>

      {actionError && <div className="meal-plan-message meal-plan-error" role="alert">{actionError}</div>}
      {actionNotice && <div className="meal-plan-message" role="status">{actionNotice}</div>}
      <section className="card planner-plan-section" aria-live="polite">
        <div className="planner-section-heading"><div><h2>{plan ? `${plan.duration === 'daily' ? 'Your day' : 'Your week'}` : 'Your meal plan'}</h2><p>Nutrition is calculated in the app from the recipe catalog ingredients.</p></div>{plan && <span className="planner-date-range"><time dateTime={plan.start_date}>{plan.start_date}</time>{plan.end_date !== plan.start_date && <> <span aria-hidden="true">—</span> <time dateTime={plan.end_date}>{plan.end_date}</time></>}</span>}</div>
        {loading && <div className="meal-plan-empty">Loading your saved meal plan…</div>}
        {!loading && !plan && <div className="planner-empty"><span className="planner-empty-icon" aria-hidden="true">♧</span><strong>No plan yet</strong><p>Choose your schedule above to build a day or week of meals from your catalog.</p></div>}
        {plan && <div className="meal-plan-days">
          <AiAttribution metadata={plan.ai_metadata} />
          {plan.generation_notice && <div className="meal-plan-message" role="status">{plan.generation_notice}</div>}
          {plan.strategy && <p className="meal-plan-strategy">{plan.strategy}</p>}
          {plan.days.map((day) => {
            const calories = Number(day.nutrition.calories || 0)
            const dailyTargets = {
              calories: settings?.calorie_target ?? plan.daily_targets.calories,
              protein: settings?.macronutrient_targets.protein ?? plan.daily_targets.protein,
              carbs: settings?.macronutrient_targets.carbs ?? plan.daily_targets.carbs,
              fats: settings?.macronutrient_targets.fats ?? plan.daily_targets.fats,
            }
            const calorieTarget = Number(dailyTargets.calories || 0)
            const caloriePercent = targetPercent(calories, calorieTarget) ?? 0
            const calorieStatus = calorieProgressStatus(calories, calorieTarget)
            const macroEnergy = [
              { key: 'protein', label: 'Protein', energy: Math.max(0, Number(day.nutrition.protein || 0) * 4), color: '#ec4899' },
              { key: 'carbs', label: 'Carbs', energy: Math.max(0, Number(day.nutrition.carbs || 0) * 4), color: '#10b981' },
              { key: 'fats', label: 'Fat', energy: Math.max(0, Number(day.nutrition.fats || 0) * 9), color: '#60a5fa' },
            ]
            const macroTotal = macroEnergy.reduce((total, item) => total + item.energy, 0)
            let macroStart = 0
            const macroStops = macroEnergy.map((item) => {
              const end = macroStart + (macroTotal ? item.energy / macroTotal * 100 : 0)
              const stop = `${item.color} ${macroStart}% ${end}%`
              macroStart = end
              return stop
            }).join(', ')
            return <details className="meal-plan-day" key={day.date} open={plan.duration === 'daily'}>
              <summary className="meal-plan-day-summary">
                <span className="meal-plan-date"><strong>{new Date(`${day.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long' })}</strong><time dateTime={day.date}>{day.date}</time></span>
                <span className="meal-plan-day-macros"><strong>{Math.round(calories).toLocaleString()} <small>/ {Math.round(calorieTarget).toLocaleString()} kcal</small></strong><span className="macro-protein">Protein {formatNutrient(day.nutrition.protein, 'g')} · {targetPercent(day.nutrition.protein, dailyTargets.protein) ?? '—'}%</span><span className="macro-carbs">Carbs {formatNutrient(day.nutrition.carbs, 'g')} · {targetPercent(day.nutrition.carbs, dailyTargets.carbs) ?? '—'}%</span><span className="macro-fat">Fat {formatNutrient(day.nutrition.fats, 'g')} · {targetPercent(day.nutrition.fats, dailyTargets.fats) ?? '—'}%</span></span>
                <span className="meal-plan-chevron" aria-hidden="true">⌄</span>
              </summary>
              <div className="meal-plan-day-progress" data-status={calorieStatus}><span className="meal-plan-progress-label">{caloriePercent}% of calorie target · {calorieStatus === 'below' ? 'Below target' : calorieStatus === 'above' ? 'Above target' : 'Near target'}</span><span className="meal-plan-progress-track" role="meter" aria-label={`${day.date} calories compared with daily target`} aria-valuemin={0} aria-valuemax={calorieTarget} aria-valuenow={Math.min(calories, calorieTarget)}><span className="meal-plan-progress-fill" style={{ width: `${Math.min(caloriePercent, 100)}%` }} /></span></div>
              <div className="planner-day-macro-split"><div className="planner-macro-donut" role="img" aria-label={`Daily macro split for ${day.date}`} style={{ background: macroTotal ? `conic-gradient(${macroStops})` : 'var(--border)' }}><span>{formatNutrient(calories, 'kcal')}</span></div><div className="planner-macro-legend"><strong>Daily macro split</strong>{macroEnergy.map((item) => <span key={item.key}><i style={{ background: item.color }} />{item.label} · {formatNutrient(day.nutrition[item.key], 'g')} <small>{macroTotal ? Math.round(item.energy / macroTotal * 100) : 0}%</small></span>)}</div></div>
              <div className="meal-plan-meals"><div className="meal-plan-day-tools"><span>{day.meals.length} planned meals</span><button className="btn btn-ghost btn-sm" type="button" onClick={() => openAddMeal(day.date)} disabled={loading || savingSchedule || savingAction !== '' || generating}>+ Add meal</button></div>
                {day.meals.map((meal, mealIndex) => {
                  const mealKey = `${day.date}|${mealIndex}`
                  const dropClass = dropTarget === mealKey ? ' is-drop-target' : ''
                  const dragClass = draggedMeal === mealKey ? ' is-dragging' : ''
                  const isCurrentDay = day.date === (today || dateInTimezone(plan.timezone))
                  return <article className={`planner-meal-card${dropClass}${dragClass}${meal.consumed ? ' is-consumed' : ''}`} key={meal.id || meal.slot_key || `${day.date}:${meal.meal_type}:${meal.slot}:${meal.planned_at}`}
                    onDragOver={(event) => { if (draggedMeal && draggedMeal !== mealKey) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (dropTarget !== mealKey) setDropTarget(mealKey) } }}
                    onDrop={(event) => { event.preventDefault(); const [sourceDate, sourceIndex] = event.dataTransfer.getData('text/plain').split('|'); const sourcePosition = Number(sourceIndex); if (sourceDate && Number.isInteger(sourcePosition) && draggedMeal !== mealKey) void moveMeal(sourceDate, sourcePosition, day.date, mealIndex); setDraggedMeal(''); setDropTarget('') }}>
                  <details className="planner-swap-disclosure planner-reorder-control"><summary className="planner-reorder-handle" draggable={!generating && savingAction === ''} onDragStart={(event) => { event.dataTransfer.setData('text/plain', mealKey); event.dataTransfer.effectAllowed = 'move'; const card = event.currentTarget.closest('.planner-meal-card'); if (card) { const bounds = card.getBoundingClientRect(); event.dataTransfer.setDragImage(card, event.clientX - bounds.left, event.clientY - bounds.top) } setDraggedMeal(mealKey) }} onDragEnd={() => { setDraggedMeal(''); setDropTarget('') }} aria-label={`Move or swap ${meal.slot}; drag to reorder or open to choose a position`} title="Drag to reorder or select to choose a position">≡</summary><form onSubmit={(event) => void swapMeals(event, day.date, mealIndex)}><div className="field"><label htmlFor={`meal-plan-swap-${day.date}-${mealIndex}`}>Choose a day and meal</label><select id={`meal-plan-swap-${day.date}-${mealIndex}`} value={swapTargets[`${day.date}:${mealIndex}`] || ''} onChange={(event) => setSwapTargets((current) => ({ ...current, [`${day.date}:${mealIndex}`]: event.target.value }))} disabled={savingAction !== '' || generating}><option value="">Choose a day and slot</option>{plan.days.flatMap((targetDay) => targetDay.meals.map((targetMeal, targetIndex) => ({ targetDay, targetMeal, targetIndex }))).filter(({ targetDay, targetIndex }) => targetDay.date !== day.date || targetIndex !== mealIndex).map(({ targetDay, targetIndex, targetMeal }) => <option key={`${targetDay.date}|${targetIndex}`} value={`${targetDay.date}|${targetIndex}`}>{targetDay.date} · {targetMeal.slot}</option>)}</select></div><button className="btn btn-ghost btn-sm" type="submit" disabled={savingAction !== '' || generating || !swapTargets[`${day.date}:${mealIndex}`]}>{savingAction.endsWith('/swaps') ? 'Saving…' : 'Move meal'}</button><span className="planner-swap-hint">The target meal moves into this position.</span></form></details>
                  <RecipeImage className="planner-meal-photo" src={meal.image_url} alt={meal.title} />
                  <div className="planner-meal-main"><div className="planner-meal-meta"><time dateTime={meal.planned_at}>{formatTime(meal.planned_at, plan.timezone)}</time><span>{meal.slot}</span>{isCurrentDay && <label className="planner-consumed-control"><input type="checkbox" checked={Boolean(meal.consumed)} onChange={(event) => void setMealConsumed(day.date, meal.slot_key, event.target.checked)} disabled={savingAction !== '' || generating} /><span>Consumed</span></label>}</div><h3>{meal.title}</h3>{meal.allergen_data_unknown && <small className="planner-allergen-warning" role="note">Allergen data incomplete · check ingredients</small>}{meal.reason && <p>{meal.reason}</p>}{meal.generation_notice && <p className="planner-refinement-note" role="status">{meal.generation_notice}</p>}<small>{meal.servings.toFixed(2)} servings</small><AiAttribution metadata={meal.ai_metadata} />
                    <div className="planner-meal-nutrition">{[
                      { key: 'calories', label: 'Calories', unit: 'kcal' }, { key: 'protein', label: 'Protein', unit: 'g' }, { key: 'carbs', label: 'Carbs', unit: 'g' }, { key: 'fats', label: 'Fat', unit: 'g' },
                    ].map((item) => <div key={item.key}><span className={item.key === 'protein' ? 'macro-protein' : item.key === 'carbs' ? 'macro-carbs' : item.key === 'fats' ? 'macro-fat' : ''}>{item.label}</span><strong>{formatNutrient(meal.nutrition[item.key], item.unit)}</strong></div>)}</div>
                  </div>
                  <div className="planner-meal-actions"><button className="btn btn-ghost btn-sm" type="button" onClick={() => void regenerateMeal(day.date, mealIndex)} disabled={savingAction !== '' || generating}>{regeneratingMeal === mealKey ? 'Regenerating…' : 'Regenerate meal'}</button><button className="planner-remove-meal" type="button" onClick={() => void removeMeal(day.date, mealIndex)} disabled={savingAction !== '' || generating} aria-label={`Remove ${meal.slot} ${meal.title}`} title="Remove meal"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></svg></button></div>
                  {meal.alternatives.length > 0 && <details className="planner-meal-disclosure"><summary>See {meal.alternatives.length} alternative{meal.alternatives.length === 1 ? '' : 's'}</summary><div className="planner-alternative-grid">{meal.alternatives.map((alternative) => <article className="planner-alternative-card" key={alternative.recipe_id}><RecipeImage className="planner-alternative-photo" src={alternative.image_url} alt={alternative.title} /><div><h4>{alternative.title}</h4>{alternative.allergen_data_unknown && <small className="planner-allergen-warning" role="note">Allergen data incomplete · check ingredients</small>}<div className="planner-alternative-stats">{nutritionLine(alternative.nutrition).map((item) => <span key={item}>{item}</span>)}</div><button className="btn btn-ghost btn-xs" type="button" onClick={() => void chooseAlternative(day.date, mealIndex, alternative.recipe_id)} disabled={savingAction !== '' || generating}>{savingAction.endsWith('/alternatives') ? 'Saving…' : 'Choose this meal'}</button></div></article>)}</div></details>}
                </article>
                })}
              </div>
            </details>
          })}
        </div>}
      </section>

      <section className="card meal-plan-shopping" id="shopping-list"><div className="planner-section-heading"><div><h2>Shopping list</h2><p>Build a list for your whole plan or a single meal.</p></div></div>
        {!plan && <div className="planner-empty"><strong>Start with a meal plan</strong><p>Your recipe ingredients will be grouped into useful shopping categories.</p></div>}
        {plan && <><div className="meal-plan-shopping-controls"><div className="field"><label htmlFor="shopping-scope">Shopping for</label><select id="shopping-scope" value={shoppingScope} onChange={(event) => { setShoppingScope(event.target.value as 'plan' | 'day' | 'meal'); setShoppingList(null); setShoppingSelectedItems([]) }} disabled={shoppingLoading || shoppingSaving}><option value="plan">Whole {plan.duration === 'weekly' ? 'week' : 'day'}</option>{plan.duration === 'weekly' && <option value="day">One day</option>}<option value="meal">One meal</option></select></div>
          {shoppingScope === 'day' && <div className="field"><label htmlFor="shopping-day">Choose a day</label><select id="shopping-day" value={shoppingDay} onChange={(event) => { setShoppingDay(event.target.value); setShoppingList(null); setShoppingSelectedItems([]) }} disabled={shoppingLoading || shoppingSaving}><option value="">Choose a planned day</option>{plan.days.map((day) => <option key={day.date} value={day.date}>{day.date}</option>)}</select></div>}
          {shoppingScope === 'meal' && <div className="field"><label htmlFor="shopping-meal">Choose a meal</label><select id="shopping-meal" value={shoppingMealKey} onChange={(event) => { setShoppingMealKey(event.target.value); setShoppingList(null); setShoppingSelectedItems([]) }} disabled={shoppingLoading || shoppingSaving}><option value="">Choose a planned meal</option>{plan.days.flatMap((day) => day.meals.map((meal, mealIndex) => ({ day, meal, mealIndex }))).map(({ day, meal, mealIndex }) => { const key = `${day.date}|${mealIndex}`; return <option key={key} value={key}>{day.date} · {meal.slot} · {meal.title}</option> })}</select></div>}</div>
          <div className="planner-form-actions"><button className="btn btn-primary" type="button" onClick={() => void generateShoppingList()} disabled={shoppingLoading || shoppingSaving || generating || savingAction !== '' || (shoppingScope === 'day' && !shoppingDay) || (shoppingScope === 'meal' && !shoppingMealKey)}>{shoppingLoading ? 'Building list…' : shoppingList ? 'Refresh list' : 'Generate shopping list'}</button></div>
          {shoppingError && <div className="meal-plan-message meal-plan-error" role="alert">{shoppingError}</div>}{shoppingLoading && <div className="meal-plan-empty">Loading recipe ingredients…</div>}
          {!shoppingList && !shoppingLoading && <div className="planner-shopping-empty">Generate a list to see ingredients grouped by food type.</div>}
          {shoppingList && <><div className="meal-plan-shopping-toolbar"><span>{shoppingList.source_label} · {shoppingList.items.filter((item) => !item.removed).length} ingredients</span><div className="meal-plan-shopping-toolbar-actions"><button className="btn btn-ghost btn-sm" type="button" onClick={() => void saveShoppingChanges()} disabled={shoppingSaving || shoppingLoading}>{shoppingSaving ? 'Saving…' : 'Save quantities'}</button><button className="btn btn-ghost btn-sm" type="button" onClick={() => void saveShoppingChanges(true)} disabled={shoppingSaving || shoppingLoading || shoppingSelectedItems.length === 0}>Remove selected</button></div></div>
            <div className="meal-plan-shopping-grid">{shoppingCategories.map((category, categoryIndex) => { const items = shoppingList.items.filter((item) => !item.removed && item.category === category); if (items.length === 0) return null; const firstCategory = shoppingCategories.findIndex((name) => shoppingList.items.some((item) => !item.removed && item.category === name)); return <details className="meal-plan-shopping-category" key={category} open={categoryIndex === firstCategory}><summary><h3>{category}</h3><span>{items.length}</span></summary>{items.map((item) => <div className="meal-plan-shopping-item" key={item.id}><label><input type="checkbox" aria-label={`Select ${item.name} to remove`} checked={shoppingSelectedItems.includes(item.id)} onChange={(event) => setShoppingSelectedItems((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} disabled={shoppingSaving} /><span>{item.name}</span></label><span className="meal-plan-shopping-quantity">{item.quantity === null || item.unit === null ? <span>Quantity unavailable</span> : <><input type="number" min="0.01" step="0.01" aria-label={`${item.name} quantity in ${item.unit}`} value={item.quantity} onChange={(event) => { if (event.target.value === '') return; const value = event.target.value; setShoppingList((current) => current ? { ...current, items: current.items.map((currentItem) => currentItem.id === item.id ? { ...currentItem, quantity: value } : currentItem) } : current) }} disabled={shoppingSaving} />{item.unit}</>}</span></div>)}</details> })}</div>
            {shoppingList.items.length > 0 && shoppingList.items.every((item) => item.removed) && <div className="meal-plan-empty"><span>All ingredients in this list have been removed.</span></div>}{shoppingList.items.length === 0 && <div className="meal-plan-empty"><span>No catalog ingredient lines are available for this source.</span></div>}{shoppingList.items.some((item) => item.removed) && <details className="meal-plan-shopping-removed-count"><summary>Removed ingredients ({shoppingList.items.filter((item) => item.removed).length})</summary><div className="meal-plan-version-list meal-plan-shopping-removed-list">{shoppingList.items.filter((item) => item.removed).map((item) => <div className="meal-plan-version" key={item.id}><div><strong>{item.name}</strong><span>{item.quantity === null ? 'Quantity unavailable' : `${item.quantity} ${item.unit || ''}`}</span></div><button className="btn btn-ghost btn-sm" type="button" onClick={() => void restoreShoppingItem(item.id)} disabled={shoppingSaving}>Restore</button></div>)}</div></details>}</>}
        </>}
      </section>

      <section className="card meal-plan-history" id="meal-plan-history"><div className="planner-section-heading"><div><h2>Saved plans</h2><p>Open an earlier version or restore it as your current plan.</p></div></div>
        {versionsError && versionsError !== loadError && <div className="meal-plan-message meal-plan-error" role="alert">{versionsError}</div>}{versionsLoading && <div className="meal-plan-empty">Loading saved plans…</div>}{!versionsLoading && versions.filter((version) => version.id !== plan?.id).length === 0 && <div className="planner-shopping-empty">No earlier saved plans yet.</div>}
        {!versionsLoading && versions.filter((version) => version.id !== plan?.id).length > 0 && <div className="meal-plan-version-list">{versions.filter((version) => version.id !== plan?.id).map((version) => <div className="meal-plan-version" key={version.id}><div><strong>{version.duration === 'daily' ? 'Daily plan' : 'Weekly plan'} · {version.start_date}</strong><span>{version.meals_per_day} meals + {version.snacks_per_day} snacks per day</span><time dateTime={version.created_at}>{new Date(version.created_at).toLocaleString()}</time></div><button className="btn btn-ghost btn-sm" type="button" onClick={() => void restoreVersion(version)} disabled={savingAction !== '' || generating}>{savingAction === version.id ? 'Restoring…' : 'Restore version'}</button></div>)}</div>}
      </section>

      {preferencesOpen && <div className="modal-backdrop meal-plan-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !preferencesSaving) setPreferencesOpen(false) }}><section className="modal planner-preferences-modal" role="dialog" aria-modal="true" aria-labelledby="planner-preferences-title"><header className="modal-header"><div><h2 className="modal-title" id="planner-preferences-title">{profileModalTitle}</h2><p className="card-sub">Edit the same saved profile fields used by Health Profile.</p></div><button className="icon-btn" type="button" aria-label={`Close ${profileModalTitle.toLowerCase()}`} onClick={() => setPreferencesOpen(false)} disabled={preferencesSaving}>×</button></header><form className="modal-body planner-preferences-form" onSubmit={savePreferences}>
        {profileEditSection === 'preferences' && <>
          <div className="profile-section" data-topic="nutrition"><div className="profile-section-head"><div><div className="profile-section-title"><span className="topic-dot" />Food preferences</div></div></div><div className="profile-form-grid">{preferenceChipGroup('Dietary preferences', 'dietary_preferences', dietaryOptions)}{catalogPreferenceGroup('Cuisine preferences', 'cuisine_preferences', cuisineOptions, cuisineMatches, cuisineSearch, setCuisineSearch, 'cuisine')}{catalogPreferenceGroup('Ingredients to avoid', 'disliked_ingredients', ingredientOptions, ingredientMatches, ingredientSearch, setIngredientSearch, 'ingredient')}</div></div>
          <div className="profile-section" data-topic="nutrition"><div className="profile-section-head"><div><div className="profile-section-title"><span className="topic-dot" />Restrictions</div><div className="profile-section-desc">Select known allergies and intolerances; only saved selections are used.</div></div></div><div className="profile-form-grid">{preferenceChipGroup('Allergies and intolerances', 'dietary_restrictions', allergyOptions)}</div></div>
        </>}
        {profileEditSection === 'targets' && <div className="profile-section" data-topic="nutrition"><div className="profile-section-head"><div><div className="profile-section-title"><span className="topic-dot" />Daily nutrition targets</div><div className="profile-section-desc">Recommended values use your profile and activity; macros use a 30/40/30 split.</div></div></div><div className="nutrition-target-group"><h4 className="nutrition-group-title">Calories and macronutrients</h4><div className="profile-form-grid"><div className="pf-field"><label htmlFor="planner-target-calories">Calories (kcal)</label><input id="planner-target-calories" type="number" min="0" max="10000" placeholder={settings?.calorie_target == null ? undefined : String(settings.calorie_target)} value={targetDraft.calorie_target} onChange={(event) => setTargetDraft((current) => ({ ...current, calorie_target: event.target.value }))} /></div>{([['protein', 'Protein (g)'], ['carbs', 'Carbohydrates (g)'], ['fats', 'Fat (g)']] as const).map(([key, label]) => <div className="pf-field" key={key}><label htmlFor={`planner-target-${key}`}>{label}</label><input id={`planner-target-${key}`} type="number" min="0" max="10000" placeholder={settings?.macronutrient_targets[key] == null ? undefined : String(settings.macronutrient_targets[key])} value={targetDraft.macronutrient_targets[key]} onChange={(event) => setTargetDraft((current) => ({ ...current, macronutrient_targets: { ...current.macronutrient_targets, [key]: event.target.value } }))} /></div>)}</div></div></div>}
        {profileEditSection === 'schedule' && <div className="profile-section" data-topic="nutrition"><div className="profile-section-head"><div><div className="profile-section-title"><span className="topic-dot" />Meal schedule</div></div></div>
          <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Meals and snacks per day</h4><div className="profile-form-grid"><div className="pf-field"><label htmlFor="planner-meals-per-day">Meals per day</label><select id="planner-meals-per-day" value={scheduleDraft.meals_per_day} onChange={(event) => setScheduleDraft((current) => ({ ...current, meals_per_day: event.target.value }))}><option value="">— Select —</option>{[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select></div><div className="pf-field"><label htmlFor="planner-snacks-per-day">Snacks per day</label><select id="planner-snacks-per-day" value={scheduleDraft.snacks_per_day} onChange={(event) => setScheduleDraft((current) => ({ ...current, snacks_per_day: event.target.value }))}><option value="">— Select —</option>{[0, 1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}</select></div><div className="pf-field timezone-search-field"><label htmlFor="planner-timezone">Time zone</label><div className="timezone-search-wrap"><input id="planner-timezone" type="text" value={timezoneSearch} placeholder="Search by city or region" onFocus={() => setTimezoneSearchOpen(true)} onChange={(event) => { setTimezoneSearch(event.target.value); setTimezoneSearchOpen(true) }} onBlur={() => { window.setTimeout(() => { setTimezoneSearchOpen(false); if (!timezoneOptions.some((zone) => zone.toLowerCase() === timezoneSearch.trim().toLowerCase() || zone.replace(/_/g, ' ').toLowerCase() === timezoneSearch.trim().toLowerCase())) setTimezoneSearch(scheduleDraft.timezone) }, 100) }} />{timezoneSearchOpen && <div className="catalog-suggestions" role="listbox">{timezoneSearch.trim() ? timezoneMatches.length ? timezoneMatches.map((zone) => <button type="button" role="option" key={zone} onMouseDown={(event) => event.preventDefault()} onClick={() => { setScheduleDraft((current) => ({ ...current, timezone: zone })); setTimezoneSearch(zone); setTimezoneSearchOpen(false) }}>{zone.replace(/_/g, ' ')}</button>) : <span>No matching time zones</span> : <span>Type a city or region to search</span>}<button type="button" role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => { setScheduleDraft((current) => ({ ...current, timezone: '' })); setTimezoneSearch(''); setTimezoneSearchOpen(false) }}>Clear time zone</button></div>}</div></div></div></div>
          <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Preferred meal times</h4><div className="profile-form-grid">{mealTimeFields.map(([key, label]) => <div className="pf-field" key={key}><label htmlFor={`planner-time-${key}`}>{label}</label><input id={`planner-time-${key}`} type="text" inputMode="numeric" maxLength={5} pattern="(?:[01]\d|2[0-3]):[0-5]\d" placeholder={settings?.preferred_meal_times[key] || ''} value={scheduleDraft.preferred_meal_times[key] || ''} onChange={(event) => setScheduleDraft((current) => ({ ...current, preferred_meal_times: { ...current.preferred_meal_times, [key]: event.target.value } }))} /></div>)}</div></div>
        </div>}
        {preferencesError && <p className="meal-plan-message meal-plan-error" role="alert">{preferencesError}</p>}
        <div className="meal-plan-actions"><button className="btn btn-ghost" type="button" onClick={() => setPreferencesOpen(false)} disabled={preferencesSaving}>Discard</button><button className="btn btn-primary" type="submit" disabled={preferencesSaving || !profileBase}>{preferencesSaving ? 'Saving…' : 'Save changes'}</button></div>
      </form></section></div>}

      {addDate && <div className="modal-backdrop meal-plan-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAddDate('') }}><section className="modal planner-add-meal-modal" role="dialog" aria-modal="true" aria-labelledby="meal-plan-add-title"><header className="modal-header"><div><h2 className="modal-title" id="meal-plan-add-title">Add a meal</h2><p className="card-sub">Search and filter catalog recipes or recipes you created.</p></div><button className="icon-btn" type="button" aria-label="Close" onClick={() => setAddDate('')}>×</button></header>
        <form className="modal-body planner-add-meal-form" onSubmit={addMeal}>
          <section className="recipes-search-panel" aria-label="Search and filter catalog recipes">
            <div className="recipes-search-form"><label htmlFor="meal-plan-add-search">Search by recipe, ingredient, or cuisine</label><div><input id="meal-plan-add-search" type="search" value={addRecipeSearch} onChange={(event) => setAddRecipeSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchRecipeOptions() } }} placeholder="Try ‘lentils’, ‘breakfast’, or ‘Moroccan’" /><button className="btn btn-primary" type="button" onClick={() => void searchRecipeOptions()} disabled={loading || recipeOptionsLoading || savingAction !== '' || generating}>{recipeOptionsLoading ? 'Searching…' : 'Search'}</button></div></div>
            <details className="recipes-filter-panel" open={addFiltersOpen} onToggle={(event) => setAddFiltersOpen(event.currentTarget.open)}><summary><span>Filters</span><span className="recipes-filter-summary">{addFilterCount ? `${addFilterCount} selected` : 'Diet, ingredients, nutrition'}</span></summary><div className="recipes-filter-body"><p className="recipes-filter-note">Saved allergies and ingredients to avoid from your Health Profile are applied automatically.</p><div className="recipes-filter-columns">
              <details className="recipe-filter" open><summary>Dietary preferences</summary><div className="chip-grid">{dietaryOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={addDietaryTags.includes(value)} onChange={() => setAddDietaryTags((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])} /><span>{value.replace(/-/g, ' ')}</span></label>)}</div></details>
              <details className="recipe-filter"><summary>Allergies and intolerances</summary><div className="chip-grid">{allergyOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={addAllergens.includes(value)} onChange={() => setAddAllergens((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])} /><span>{value}</span></label>)}</div></details>
              <details className="recipe-filter"><summary>Ingredients</summary>
                <div className="field catalog-search-wrap"><label htmlFor="meal-add-include-ingredient">Include an ingredient</label><input id="meal-add-include-ingredient" type="search" value={addIngredientSearch.include} onChange={(event) => setAddIngredientSearch((current) => ({ ...current, include: event.target.value }))} placeholder="Search the ingredient catalog" />{addIngredientOptions.include.length > 0 && <div className="catalog-suggestions" role="listbox">{addIngredientOptions.include.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => { setAddIncludeIngredient(ingredient); setAddIngredientSearch((current) => ({ ...current, include: '' })) }}>{ingredient.label}</button>)}</div>}{addIncludeIngredient && <div className="recipe-selected-ingredient"><span>{addIncludeIngredient.label}</span><button type="button" aria-label={`Remove ${addIncludeIngredient.label}`} onClick={() => setAddIncludeIngredient(null)}>×</button></div>}</div>
                <div className="field catalog-search-wrap"><label htmlFor="meal-add-exclude-ingredient">Leave out ingredients</label><input id="meal-add-exclude-ingredient" type="search" value={addIngredientSearch.exclude} onChange={(event) => setAddIngredientSearch((current) => ({ ...current, exclude: event.target.value }))} placeholder="Search the ingredient catalog" />{addIngredientOptions.exclude.length > 0 && <div className="catalog-suggestions" role="listbox">{addIngredientOptions.exclude.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => { setAddExcludedIngredients((current) => current.some((item) => item.id === ingredient.id) ? current : [...current, ingredient]); setAddIngredientSearch((current) => ({ ...current, exclude: '' })) }}>{ingredient.label}</button>)}</div>}{addExcludedIngredients.length > 0 && <div className="recipe-selected-list">{addExcludedIngredients.map((ingredient) => <div className="recipe-selected-ingredient" key={ingredient.id}><span>{ingredient.label}</span><button type="button" aria-label={`Remove ${ingredient.label}`} onClick={() => setAddExcludedIngredients((current) => current.filter((item) => item.id !== ingredient.id))}>×</button></div>)}</div>}</div>
              </details>
              <details className="recipe-filter"><summary>Nutrition and prep time</summary><div className="recipe-filter-grid">{[
                ['calories_min', 'Calories min (kcal)'], ['calories_max', 'Calories max (kcal)'], ['protein_min', 'Protein min (g)'], ['protein_max', 'Protein max (g)'],
                ['carbs_min', 'Carbs min (g)'], ['carbs_max', 'Carbs max (g)'], ['fats_min', 'Fat min (g)'], ['fats_max', 'Fat max (g)'],
              ].map(([key, label]) => <div className="field" key={key}><label htmlFor={`meal-add-${key}`}>{label}</label><input id={`meal-add-${key}`} type="number" min="0" value={addNumericFilters[key] || ''} onChange={(event) => setAddNumericFilters((current) => ({ ...current, [key]: event.target.value }))} /></div>)}
                <div className="field"><label htmlFor="meal-add-time-filter">Maximum prep time</label><select id="meal-add-time-filter" value={addMaxMinutes} onChange={(event) => setAddMaxMinutes(event.target.value)}><option value="">Any time</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></div>
                <div className="field"><label htmlFor="meal-add-micronutrient">Micronutrient</label><select id="meal-add-micronutrient" value={addMicronutrient} onChange={(event) => { setAddMicronutrient(event.target.value); setAddMicronutrientMin('') }}><option value="">Any nutrient</option>{micronutrients.map((value) => <option key={value.key} value={value.key}>{value.label} ({value.unit})</option>)}</select></div>
                <div className="field"><label htmlFor="meal-add-micronutrient-min">Minimum per serving</label><input id="meal-add-micronutrient-min" type="number" min="0" step="any" disabled={!addMicronutrient} value={addMicronutrientMin} onChange={(event) => setAddMicronutrientMin(event.target.value)} placeholder={micronutrients.find((item) => item.key === addMicronutrient)?.unit || 'Select a nutrient'} /></div>
              </div></details>
            </div></div></details>
          </section>
          <section className="planner-add-recipe-results" aria-live="polite"><div className="recipes-section-heading"><div><h3>Choose a recipe</h3><p>Search catalog recipes and recipes you created.</p></div>{!recipeOptionsLoading && <span className="recipes-count" role="status">{recipeOptions.length} found</span>}</div>{recipeOptionsError && <div className="meal-plan-message meal-plan-error" role="alert">{recipeOptionsError}</div>}
            {recipeOptionsLoading && <div className="recipes-empty" role="status">Finding recipes…</div>}
            {!recipeOptionsLoading && recipeOptions.length === 0 && <div className="recipes-empty">No recipes match those terms. Try removing a filter or searching for another ingredient.</div>}
            {!recipeOptionsLoading && recipeOptions.length > 0 && <div className="recipe-result-list">{recipeOptions.map((recipe) => <button className={`recipe-result planner-add-recipe-option${selectedRecipeId === recipe.id ? ' is-selected' : ''}`} type="button" key={recipe.id} aria-pressed={selectedRecipeId === recipe.id} onClick={() => setSelectedRecipeId(recipe.id)}>
              <RecipeImage className="planner-add-result-photo" src={recipe.image_url} alt={recipe.title} />
              <span className="planner-add-recipe-copy">
                <strong>{recipe.title}</strong>
                <span className="planner-add-recipe-meta">{[recipe.cuisine, recipe.meal_type, recipe.total_minutes == null ? null : `${recipe.total_minutes} min`].filter(Boolean).join(' · ')}</span>
                <span className="planner-add-recipe-description">{recipe.allergen_data_unknown && <span className="planner-allergen-warning">Allergen data incomplete · check ingredients</span>}{recipe.summary && <span className="planner-add-recipe-summary">{recipe.summary}</span>}</span>
                {recipe.per_serving && <span className="recipe-result-nutrition"><strong>{Math.round(recipe.per_serving.calories || 0)} kcal</strong> · Protein {Number(recipe.per_serving.protein || 0).toFixed(1)} g · Carbs {Number(recipe.per_serving.carbs || 0).toFixed(1)} g · Fat {Number(recipe.per_serving.fats || 0).toFixed(1)} g</span>}
                {recipe.dietary_tags?.length > 0 && <span className="recipe-result-tags">{recipe.dietary_tags.slice(0, 4).map((tag) => <span key={tag}>{tag.replace(/-/g, ' ')}</span>)}</span>}
              </span>
              <span className="planner-add-recipe-choice">{selectedRecipeId === recipe.id ? 'Selected' : 'Choose'}</span>
            </button>)}</div>}
          </section>
          <div className="meal-plan-form-grid"><div className="field"><label htmlFor="meal-plan-add-type">Meal or snack</label><select id="meal-plan-add-type" value={addType} onChange={changeAddType} disabled={savingAction !== ''}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option></select></div><div className="field"><label htmlFor="meal-plan-add-time">Time</label><input id="meal-plan-add-time" type="time" value={addTime} onChange={(event) => setAddTime(event.target.value)} required /></div><div className="field"><label htmlFor="meal-plan-add-servings">Servings</label><input id="meal-plan-add-servings" type="number" min="0.01" max="10" step="0.01" value={addServings} onChange={(event) => setAddServings(event.target.value)} required /></div></div>
          <div className="meal-plan-message">Adding to <time dateTime={addDate}>{addDate}</time> · Nutrition comes from the recipe ingredients.</div><div className="meal-plan-actions"><button className="btn btn-ghost" type="button" onClick={() => setAddDate('')}>Cancel</button><button className="btn btn-primary" type="submit" disabled={savingAction !== '' || generating || recipeOptionsLoading || !selectedRecipeId || !addTime || !addServings}>{savingAction.endsWith('/meals') ? 'Adding…' : 'Add to plan'}</button></div>
        </form></section></div>}
    </main>
  </>
}
