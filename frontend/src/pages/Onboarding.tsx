// Coordinate consent, the profile steps, and the saved dashboard handoff
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../lib/api'
import ConsentScreen from '../components/ConsentScreen'
import AiAttribution from '../components/AiAttribution'
import { errorMessage } from '../types'
import type { ApiObject, ConsentChoices, OnboardingProps, UnitPreference } from '../types'

const dietaryOptions = ['vegetarian', 'vegan', 'pescatarian', 'keto', 'mediterranean', 'flexitarian', 'paleo', 'low_carb', 'high_protein', 'dash', 'low_fodmap', 'gluten_free', 'dairy_free', 'plant_based', 'whole30']
const allergyOptions = ['milk', 'lactose', 'eggs', 'peanuts', 'tree_nuts', 'wheat', 'soy', 'fish', 'shellfish', 'sesame', 'mustard']
const mealTimeFields = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack_1', 'Snack 1'], ['snack_2', 'Snack 2'], ['snack_3', 'Snack 3']]
const timezoneOptions = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/Tallinn', 'Europe/London', 'America/New_York', 'Asia/Tokyo']

// Keep Nutrition on step 6 while preserving the existing Health Goals step
const wizardSteps = [
  { key: 'general', title: 'About you', icon: '👤' },
  { key: 'metrics', title: 'Body metrics', icon: '⚖️' },
  { key: 'activity', title: 'Activity', icon: '🏃' },
  { key: 'fitness', title: 'Fitness assessment', icon: '💪' },
  { key: 'lifestyle', title: 'Lifestyle', icon: '💧' },
  { key: 'nutrition', title: 'Nutrition', icon: '🥗' },
  { key: 'goals', title: 'Health goals', icon: '🎯' },
]

// Start from saved profile values and leave missing answers empty
function defaultProfile(profile: ApiObject = {}, unit: UnitPreference = 'metric'): ApiObject {
  return {
    age: profile.initial_age ?? profile.age ?? null, gender: profile.initial_gender ?? profile.gender ?? '',
    height_cm: profile.initial_height_cm ?? profile.height_cm ?? null, weight_kg: profile.initial_weight_kg ?? profile.weight_kg ?? null,
    occupation_type: profile.occupation_type ?? '', activity_level: profile.initial_activity_level ?? profile.activity_level ?? '',
    weekly_activity_sessions: profile.initial_weekly_activity_sessions ?? profile.weekly_activity_sessions ?? null, exercise_types: profile.exercise_types ?? [],
    activity_level_goal_days: null, activity_level_goal_minutes: null,
    preferred_time_of_day: profile.preferred_time_of_day ?? '', fitness_level: profile.fitness_level ?? '',
    avg_session_length: profile.avg_session_length ?? '', preferred_environment: profile.preferred_environment ?? '',
    endurance_run_minutes: profile.initial_endurance_run_minutes ?? profile.endurance_run_minutes ?? null,
    endurance_walk_minutes: profile.initial_endurance_walk_minutes ?? profile.endurance_walk_minutes ?? null,
    strength_pushups: profile.initial_strength_pushups ?? profile.strength_pushups ?? null,
    strength_squats: profile.initial_strength_squats ?? profile.strength_squats ?? null,
    avg_sleep_hours: profile.avg_sleep_hours ?? null, water_goal_glasses: profile.water_goal_glasses ?? null,
    meditation_minutes: profile.meditation_minutes ?? null,
    outdoor_walking_minutes: profile.outdoor_minutes ?? profile.walking_minutes ?? null,
    dietary_preferences: profile.dietary_preferences ?? [], dietary_restrictions: profile.dietary_restrictions ?? [],
    cuisine_preferences: profile.cuisine_preferences ?? [], disliked_ingredients: profile.disliked_ingredients ?? [],
    calorie_target: profile.calorie_target ?? null,
    macronutrient_targets: profile.macronutrient_targets ?? { protein: null, carbs: null, fats: null },
    meals_per_day: profile.meals_per_day ?? null, snacks_per_day: profile.snacks_per_day ?? null,
    timezone: profile.timezone ?? '', preferred_meal_times: profile.preferred_meal_times ?? {},
    health_limitations: profile.health_limitations ?? [], unit_preference: unit, goals: {},
  }
}

// Keep option text readable while sending the schema's underscore values
function optionLabel(value: string) {
  const labels: Record<string, string> = { '15_30': '15 - 30 min', '30_60': '30 - 60 min', '60_plus': '60+ min' }
  return labels[value] || value.replace(/[_-]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

// Convert the displayed weight into the schema's kilogram value
function weightToKg(value: number | null, unit: UnitPreference) {
  if (value == null) return null
  return unit === 'metric' ? Number(value) : Number(value) / 2.20462
}

// Convert the displayed height into the schema's centimeter value
function heightToCm(value: number | null, unit: UnitPreference) {
  if (value == null) return null
  return unit === 'metric' ? Number(value) : Number(value) * 2.54
}

// Keep the text being edited as a string until the user leaves the number field
interface NumberInputProps {
  value: number | string | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  step?: number | string
  placeholder?: string
}

function NumberInput({ value, onChange, min, max, step, placeholder }: NumberInputProps) {
  const [draft, setDraft] = useState(value == null ? '' : String(value))

  useEffect(() => {
    setDraft(value == null ? '' : String(value))
  }, [value])

  function commitValue() {
    if (draft === '') onChange(null)
    else if (Number.isFinite(Number(draft))) onChange(Number(draft))
  }

  return <input type="number" lang="en-US" value={draft} min={min} max={max} step={step} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commitValue} />
}

// Keep the numeric field layout the same across the wizard
interface WizardNumberProps extends NumberInputProps {
  label: string
  required?: boolean
}

function WizardNumber({ label, value, onChange, min, max, step, placeholder, required = true }: WizardNumberProps) {
  return <div className="wizard-field"><label>{label}{required && <span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}</label><NumberInput value={value} min={min} max={max} step={step} placeholder={placeholder} onChange={onChange} /></div>
}

// Keep the onboarding flow state separate from authentication and page routing
export default function Onboarding({ onComplete, onSignOut }: OnboardingProps) {
  const [onboardingStage, setOnboardingStage] = useState('loading')
  const [onboardingLoading, setOnboardingLoading] = useState(true)
  const [onboardingError, setOnboardingError] = useState('')
  const [busy, setBusy] = useState(false)
  const [consentChecks, setConsentChecks] = useState<ConsentChoices>({ terms_of_service: false, health_data: false, ai_processing: false })
  const [wizardData, setWizardData] = useState<ApiObject>(defaultProfile())
  const [currentStep, setCurrentStep] = useState(0)
  const [customChips, setCustomChips] = useState<Record<string, string>>({ dietary_preferences: '', dietary_restrictions: '', health_limitations: '' })
  const [nutritionTab, setNutritionTab] = useState('preferences')
  const [nutritionSuggestions, setNutritionSuggestions] = useState<ApiObject | null>(null)
  const [nutritionSuggestionMetadata, setNutritionSuggestionMetadata] = useState<ApiObject | null>(null)
  const [nutritionSuggestionMessage, setNutritionSuggestionMessage] = useState('')
  const [nutritionSuggestionBusy, setNutritionSuggestionBusy] = useState(false)
  const [catalogSearch, setCatalogSearch] = useState({ cuisine: '', ingredient: '' })
  const [catalogOptions, setCatalogOptions] = useState<Record<string, Array<{ value: string; label: string }>>>({ cuisine: [], ingredient: [] })
  const [catalogPopular, setCatalogPopular] = useState<Record<string, Array<{ value: string; label: string }>>>({ cuisine: [], ingredient: [] })
  const [catalogPopularStatus, setCatalogPopularStatus] = useState('loading')
  const [catalogErrors, setCatalogErrors] = useState<Record<string, string>>({ cuisine: '', ingredient: '' })
  const [nutritionTargets, setNutritionTargets] = useState<ApiObject | null>(null)
  const [nutritionTargetsStatus, setNutritionTargetsStatus] = useState('idle')
  const [timezoneSearch, setTimezoneSearch] = useState('')
  const [timezoneSearchOpen, setTimezoneSearchOpen] = useState(false)

  // Load saved consent and profile information before choosing the first screen
  async function loadProfile() {
    setOnboardingLoading(true)
    setOnboardingError('')
    try {
      const data = await api('/api/health_profile')
      setConsentChecks({ terms_of_service: data.consents?.terms_of_service === true, health_data: data.consents?.health_data === true, ai_processing: data.consents?.ai_processing === true })
      setWizardData({ ...defaultProfile(data.profile, data.unit_preference), goals: data.onboarding_completed ? data.onboarding_goals ?? {} : {} })
      setTimezoneSearch(data.profile?.timezone || '')
      if (data.onboarding_completed) onComplete()
      else setOnboardingStage('consent')
    } catch (error) {
      setOnboardingError(errorMessage(error))
    } finally {
      setOnboardingLoading(false)
    }
  }

  useEffect(() => { loadProfile() }, [])

  useEffect(() => {
    let cancelled = false
    const timers = (Object.entries(catalogSearch) as Array<[string, string]>).map(([field, query]) => {
      if (!query.trim()) {
        setCatalogOptions((current) => ({ ...current, [field]: [] }))
        setCatalogErrors((current) => ({ ...current, [field]: '' }))
        return null
      }
      return window.setTimeout(() => {
        api(`/api/nutrition-preferences/options?field=${field}&q=${encodeURIComponent(query.trim())}`)
          .then((result) => { if (!cancelled) { setCatalogOptions((current) => ({ ...current, [field]: result.options || [] })); setCatalogErrors((current) => ({ ...current, [field]: '' })) } })
          .catch(() => { if (!cancelled) { setCatalogOptions((current) => ({ ...current, [field]: [] })); setCatalogErrors((current) => ({ ...current, [field]: 'Could not search the catalog. Try again.' })) } })
      }, 180)
    }).filter((timer): timer is number => timer !== null)
    return () => { cancelled = true; timers.forEach(window.clearTimeout) }
  }, [catalogSearch.cuisine, catalogSearch.ingredient])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api('/api/nutrition-preferences/options?field=cuisine'),
      api('/api/nutrition-preferences/options?field=ingredient'),
    ]).then(([cuisines, ingredients]) => {
      if (cancelled) return
      setCatalogPopular({ cuisine: cuisines.options || [], ingredient: ingredients.options || [] })
      setCatalogPopularStatus('ready')
    }).catch(() => {
      if (!cancelled) setCatalogPopularStatus('error')
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (onboardingStage !== 'wizard' || wizardSteps[currentStep]?.key !== 'nutrition' || nutritionTab === 'preferences') return
    setNutritionTargets(null)
    setNutritionTargetsStatus('loading')
    let cancelled = false
    const weightGoal = wizardData.goals?.weight_loss ? weightToKg(wizardData.goals.weight_loss_value ?? null, wizardData.unit_preference) : null
    const request = {
      age: wizardData.age || null,
      gender: wizardData.gender || null,
      height_cm: wizardData.height_cm || null,
      weight_kg: wizardData.weight_kg || null,
      activity_level: wizardData.activity_level || null,
      weight_goal_kg: weightGoal || null,
    }
    const timer = window.setTimeout(() => {
      api('/api/nutrition-targets/recommendations', { method: 'POST', body: JSON.stringify(request) })
        .then((result) => {
          if (cancelled) return
          setNutritionTargets(result)
          setNutritionTargetsStatus(result.ready ? 'ready' : 'incomplete')
        })
        .catch(() => {
          if (cancelled) return
          setNutritionTargets(null)
          setNutritionTargetsStatus('error')
        })
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [onboardingStage, currentStep, nutritionTab, wizardData.age, wizardData.gender, wizardData.height_cm, wizardData.weight_kg, wizardData.activity_level, wizardData.unit_preference, wizardData.goals?.weight_loss, wizardData.goals?.weight_loss_value])

  // Save required and optional consent choices before showing the wizard
  async function continueFromConsent() {
    setBusy(true)
    setOnboardingError('')
    try {
      await api('/api/health_profile', { method: 'PUT', body: JSON.stringify({ consents: consentChecks }) })
      setOnboardingStage('wizard')
      setCurrentStep(0)
    } catch (error) {
      setOnboardingError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  // Save the completed profile and enabled goals before opening the dashboard placeholder
  async function finishOnboarding() {
    const data = { ...wizardData }
    const requiredProfileFields: Array<[string, number]> = [['age', 0], ['gender', 0], ['height_cm', 1], ['weight_kg', 1], ['endurance_run_minutes', 3], ['endurance_walk_minutes', 3], ['strength_pushups', 3], ['strength_squats', 3]]
    const missingProfile = requiredProfileFields.find(([field]) => data[field] === null || data[field] === '')
    if (missingProfile) {
      setCurrentStep(missingProfile[1])
      setOnboardingError('Complete the required profile fields before saving.')
      return
    }
    const goalFields: Record<string, string[]> = {
      weight_loss: ['weight_loss_value'], muscle_gain: ['muscle_gain_pushups', 'muscle_gain_squats'],
      general_fitness: ['general_fitness_run', 'general_fitness_walk'],
      activity_level_goal: ['activity_level_goal_days', 'activity_level_goal_minutes'],
      habits: ['habit_sleep_target', 'habit_water_target', 'habit_outdoor_target', 'habit_meditation_target'],
    }
    const missingGoal = Object.entries(goalFields).find(([name, fields]) => data.goals[name] && fields.some((field) => data.goals[field] == null || data.goals[field] === ''))
    if (missingGoal) {
      setOnboardingError('Enter a target for each enabled health goal.')
      return
    }
    const goals: ApiObject[] = []
    const goalDefinitions: Array<[string, string]> = [['weight_loss', 'weight_kg'], ['muscle_gain', 'strength_pushups'], ['muscle_gain', 'strength_squats'], ['general_fitness', 'endurance_run_minutes'], ['general_fitness', 'endurance_walk_minutes'], ['activity_level_goal', 'weekly_activity_sessions'], ['activity_level_goal', 'weekly_activity_minutes'], ['habits', 'sleep_hours'], ['habits', 'water_glasses'], ['habits', 'outdoor_minutes'], ['habits', 'meditation_minutes']]
    for (const [name, key] of goalDefinitions) {
      const isCategoryEnabled = !!data.goals[name]
      if (!isCategoryEnabled) continue
      const goalDetails: Record<string, ApiObject> = {
        weight_kg: { start: data.weight_kg, target: weightToKg(data.goals.weight_loss_value, data.unit_preference), direction: 'decrease', topic: 'weight_loss' },
        strength_pushups: { start: data.strength_pushups, target: Number(data.goals.muscle_gain_pushups), direction: 'increase', topic: 'muscle_gain' },
        strength_squats: { start: data.strength_squats, target: Number(data.goals.muscle_gain_squats), direction: 'increase', topic: 'muscle_gain' },
        endurance_run_minutes: { start: data.endurance_run_minutes, target: Number(data.goals.general_fitness_run), direction: 'increase', topic: 'endurance' },
        endurance_walk_minutes: { start: data.endurance_walk_minutes, target: Number(data.goals.general_fitness_walk), direction: 'increase', topic: 'endurance' },
        weekly_activity_sessions: { start: 0, target: Number(data.goals.activity_level_goal_days), direction: 'increase', topic: 'activity_level' },
        weekly_activity_minutes: { start: 0, target: Number(data.goals.activity_level_goal_minutes), direction: 'increase', topic: 'activity_level' },
        sleep_hours: { start: 0, target: Number(data.goals.habit_sleep_target), direction: 'increase', topic: 'habits' },
        water_glasses: { start: 0, target: Number(data.goals.habit_water_target), direction: 'increase', topic: 'habits' },
        outdoor_minutes: { start: 0, target: Number(data.goals.habit_outdoor_target), direction: 'increase', topic: 'habits' },
        meditation_minutes: { start: 0, target: Number(data.goals.habit_meditation_target), direction: 'increase', topic: 'habits' },
      }
      const details = goalDetails[key]
      goals.push({ topic: details.topic, goal_key: details.topic, metric: key, component_key: key, direction: details.direction, enabled: isCategoryEnabled, start_value: details.start, target_value: details.target })
    }
    setBusy(true)
    setOnboardingError('')
    try {
      const profile = { ...data }
      ;['occupation_type', 'activity_level', 'avg_session_length', 'fitness_level', 'preferred_environment', 'preferred_time_of_day'].forEach((field) => { if (profile[field] === '') profile[field] = null })
      await api('/api/health_profile', { method: 'PUT', body: JSON.stringify({ profile, goals, onboarding: true }) })
      onComplete()
    } catch (error) {
      setOnboardingError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  // Update one value while keeping the remaining onboarding answers intact
  function updateWizard(name: string, value: unknown) {
    setWizardData((current) => ({ ...current, [name]: value }))
    setOnboardingError('')
  }

  // Update goal switches and their paired target values
  function updateGoal(name: string, value: unknown) {
    setWizardData((current) => ({ ...current, goals: { ...current.goals, [name]: value } }))
  }

  // Keep macro targets together in the saved nutrition profile
  function updateMacroTarget(name: string, value: number | null) {
    setWizardData((current) => ({ ...current, macronutrient_targets: { ...current.macronutrient_targets, [name]: value } }))
  }

  // Ask the existing AI service for optional food and schedule suggestions
  async function suggestNutritionDefaults() {
    setNutritionSuggestionBusy(true)
    setNutritionSuggestionMessage('')
    try {
      const result = await api('/api/nutrition-preferences/suggestions', { method: 'POST', body: JSON.stringify({}) })
      setNutritionSuggestions(result.suggestions)
      setNutritionSuggestionMetadata(result.ai_metadata)
      setNutritionSuggestionMessage('Suggestions are ready to review.')
    } catch (error) {
      setNutritionSuggestionMessage(errorMessage(error))
    } finally {
      setNutritionSuggestionBusy(false)
    }
  }

  // Apply suggestions only to fields that do not already have saved or selected values
  function applyNutritionSuggestions() {
    if (!nutritionSuggestions) return
    setWizardData((current) => ({
      ...current,
      dietary_preferences: current.dietary_preferences.length ? current.dietary_preferences : nutritionSuggestions.dietary_preferences,
      cuisine_preferences: current.cuisine_preferences.length ? current.cuisine_preferences : nutritionSuggestions.cuisine_preferences,
      meals_per_day: current.meals_per_day ?? nutritionSuggestions.meals_per_day,
      snacks_per_day: current.snacks_per_day ?? nutritionSuggestions.snacks_per_day,
      preferred_meal_times: Object.fromEntries(mealTimeFields.map(([key]) => [key, current.preferred_meal_times[key] || nutritionSuggestions.preferred_meal_times[key]])),
    }))
    setNutritionSuggestionMessage('Suggestions filled empty fields. Review them before saving.')
  }

  // Toggle a selected chip value in one of the multi-select fields
  function toggleWizardChip(field: string, value: string) {
    setWizardData((current) => {
      const values = current[field]
      return { ...current, [field]: values.includes(value) ? values.filter((item: string) => item !== value) : [...values, value] }
    })
  }

  // Add a custom chip using the same normalized value format as the prototype
  function addCustomWizardChip(field: string) {
    const value = customChips[field].trim().toLowerCase().replace(/\s+/g, '_')
    if (!value) return
    setWizardData((current) => ({ ...current, [field]: [...new Set([...current[field], value])] }))
    setCustomChips((current) => ({ ...current, [field]: '' }))
  }

  // Render the active step using the prototype's fields and class names
  function renderWizard() {
    const step = wizardSteps[currentStep]
    const unit = wizardData.unit_preference
    const simpleNumber = (name: string, label: string, min = 0, max?: number, increment = 1) => <WizardNumber label={label} value={wizardData[name]} min={min} max={max} step={increment} onChange={(value) => updateWizard(name, value)} />
    const selectField = (label: string, name: string, options: string[], optional = false) => <div className="wizard-field"><label>{label}{!optional && <span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}</label><select value={wizardData[name] ?? ''} onChange={(event) => updateWizard(name, event.target.value)}><option value="">{optional ? '— None —' : '— Select —'}</option>{options.map((value) => <option key={value} value={value}>{optionLabel(value)}</option>)}</select></div>
    const chips = (field: string, values: string[], topic: string, radio = false) => <div className="chip-grid" data-topic={topic}>{values.map((value) => <label className="chip" key={value}><input type={radio ? 'radio' : 'checkbox'} name={radio ? field : undefined} checked={radio ? wizardData[field] === value : wizardData[field].includes(value)} onChange={() => radio ? updateWizard(field, value) : toggleWizardChip(field, value)} value={value} /><span>{optionLabel(value)}</span></label>)}</div>
    const customChipsField = (field: string, label: string, defaults: string[]) => <div className="wizard-field"><label>{label}</label><div className="chip-grid" data-topic="lifestyle">{[...new Set([...defaults, ...(wizardData[field] || [])])].map((value: string) => <label className="chip" key={value}><input type="checkbox" checked={(wizardData[field] || []).includes(value)} onChange={() => toggleWizardChip(field, value)} /><span>{optionLabel(value)}</span></label>)}</div><div className="chip-add-row"><input type="text" className="chip-add-input" placeholder={field === 'dietary_preferences' ? 'Add custom preference…' : field === 'dietary_restrictions' ? 'Add an allergy or intolerance…' : 'Add custom limitation…'} value={customChips[field]} onChange={(event) => setCustomChips((current) => ({ ...current, [field]: event.target.value }))} /><button type="button" className="btn btn-ghost btn-xs" onClick={() => addCustomWizardChip(field)}>+ Add</button></div><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard(field, [])}>Clear selection</button></div>
    const nutritionChipField = (field: string, label: string, choices: string[]) => {
      if (field === 'cuisine_preferences' || field === 'disliked_ingredients') {
        const catalogType = field === 'cuisine_preferences' ? 'cuisine' : 'ingredient'
        const query = catalogSearch[catalogType]
        const selected = (wizardData[field] as string[] | undefined) || []
        const popular = catalogPopular[catalogType] || []
        const options = catalogOptions[catalogType] || []
        const matches = options.filter((option) => !selected.includes(option.value))
        const displayedValues = [...new Set([...popular.map((option) => option.value), ...selected])]

        return (
          <div className="wizard-field catalog-field">
            <label htmlFor={'onboard-catalog-' + field}>{label}</label>
            <div className="chip-grid" data-topic="nutrition">
              {displayedValues.map((value) => {
                const option = popular.find((item) => item.value === value)
                return <label className="chip" key={value}>
                  <input type="checkbox" checked={selected.includes(value)} onChange={() => toggleWizardChip(field, value)} />
                  <span>{option?.label || optionLabel(value)}</span>
                </label>
              })}
            </div>
            {catalogPopularStatus === 'loading' && <p className="card-sub" role="status">Loading catalog choices…</p>}
            {catalogPopularStatus === 'error' && <p className="card-sub" role="status">Catalog choices could not be loaded. Search the catalog below.</p>}
            <div className="catalog-search-wrap">
              <input
                id={'onboard-catalog-' + field}
                type="text"
                className="catalog-search-input"
                value={query}
                placeholder={catalogType === 'cuisine' ? 'Search cuisines in the recipe catalog' : 'Search ingredients in the catalog'}
                onChange={(event) => setCatalogSearch((current) => ({ ...current, [catalogType]: event.target.value }))}
                onBlur={(event) => {
                  const catalogField = event.currentTarget.closest('.catalog-field')
                  if (event.relatedTarget && catalogField?.contains(event.relatedTarget as Node)) return
                  setCatalogSearch((current) => ({ ...current, [catalogType]: '' }))
                }}
              />
            </div>
            {query.trim() && (
              <div className="catalog-suggestions" role="listbox">
                {catalogErrors[catalogType]
                  ? <span>{catalogErrors[catalogType]}</span>
                  : matches.length
                    ? matches.map((option) => (
                      <button
                        type="button"
                        role="option"
                        key={option.value}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          toggleWizardChip(field, option.value)
                          setCatalogSearch((current) => ({ ...current, [catalogType]: '' }))
                        }}
                      >
                        {option.label}
                      </button>
                    ))
                    : <span>No matching items in the catalog</span>}
              </div>
            )}
          </div>
        )
      }

      const selected = (wizardData[field] as string[] | undefined) || []
      return (
        <div className="wizard-field">
          <label>{label}</label>
          <div className="chip-grid" data-topic="nutrition">
            {[...new Set([...choices, ...selected])].map((value) => (
              <label className="chip" key={value}>
                <input type="checkbox" checked={selected.includes(value)} onChange={() => toggleWizardChip(field, value)} />
                <span>{optionLabel(value)}</span>
              </label>
            ))}
          </div>
          <div className="chip-add-row">
            <input
              type="text"
              className="chip-add-input"
              placeholder={field === 'dietary_preferences' ? 'Add a dietary preference' : 'Add an allergy or intolerance'}
              value={customChips[field] || ''}
              onChange={(event) => setCustomChips((current) => ({ ...current, [field]: event.target.value }))}
            />
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => addCustomWizardChip(field)}>+ Add</button>
          </div>
        </div>
      )
    }
    const scheduleRadios = (field: string, label: string, values: number[]) => <div className="wizard-field"><label>{label}</label><div className="chip-grid" data-topic="nutrition">{values.map((value) => <label className="chip" key={value}><input type="radio" name={`onboard-${field}`} checked={wizardData[field] === value} onChange={() => updateWizard(field, value)} /><span>{value}</span></label>)}</div></div>
    const goalCard = (key: string, topic: string, icon: string, label: string, fields: Array<[string, string, number | null, boolean?]>) => <div className={`goal-form-card ${wizardData.goals[key] ? 'selected' : ''}`} data-goal={key} style={{ borderLeftColor: `var(--t-${topic})`, background: wizardData.goals[key] ? 'var(--primary-soft)' : '' }}>
      <div className="goal-form-head"><div className="goal-form-title">{icon} {label}</div><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400, margin: 0, cursor: 'pointer' }}><input type="checkbox" checked={!!wizardData.goals[key]} onChange={(event) => updateGoal(key, event.target.checked)} style={{ width: 'auto' }} /><span>Enable</span></label></div>
      <div className="goal-inputs" style={{ display: wizardData.goals[key] ? 'grid' : 'none' }}>{fields.map(([name, text, initial]) => <div className="field" key={name}><label>{text}<span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span></label><NumberInput step="1" value={wizardData.goals[name] === undefined ? initial : wizardData.goals[name]} onChange={(value) => updateGoal(name, value)} /></div>)}</div>
    </div>

    let content: ReactNode
    if (step.key === 'general') content = <div className="wizard-field-row"><WizardNumber label="Age" value={wizardData.age} min={13} max={120} onChange={(value) => updateWizard('age', value)} />{selectField('Gender', 'gender', ['female', 'male', 'other', 'prefer_not_to_say'])}</div>
    if (step.key === 'metrics') content = <><div className="unit-toggle" id="wiz-unit-toggle"><button type="button" data-unit="metric" className={unit === 'metric' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'metric')}>Metric</button><button type="button" data-unit="imperial" className={unit === 'imperial' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'imperial')}>Imperial</button></div><div className="wizard-field-row"><WizardNumber label={`Height (${unit === 'metric' ? 'cm' : 'in'})`} value={wizardData.height_cm == null ? null : unit === 'metric' ? wizardData.height_cm : Number((wizardData.height_cm / 2.54).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('height_cm', heightToCm(value, unit))} /><WizardNumber label={`Weight (${unit === 'metric' ? 'kg' : 'lbs'})`} value={wizardData.weight_kg == null ? null : unit === 'metric' ? wizardData.weight_kg : Number((wizardData.weight_kg * 2.20462).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('weight_kg', weightToKg(value, unit))} /></div></>
    if (step.key === 'activity') content = <><div className="wizard-field-row">{selectField('Occupation type', 'occupation_type', ['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'], true)}{selectField('Current activity level', 'activity_level', ['sedentary', 'light', 'moderate', 'active', 'very_active'], true)}</div><div className="wizard-field"><label>Weekly activity sessions (0-7)</label><div className="weekly-days-wrap"><input type="range" min="0" max="7" value={wizardData.weekly_activity_sessions ?? 0} onChange={(event) => updateWizard('weekly_activity_sessions', Number(event.target.value))} /><div className="weekly-days-value">{wizardData.weekly_activity_sessions ?? '—'} / 7</div></div><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('weekly_activity_sessions', null)}>Clear</button></div><div className="wizard-field"><label>Exercise types you enjoy</label>{chips('exercise_types', ['cardio', 'strength', 'flexibility', 'sports'], 'activity')}<button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('exercise_types', [])}>Clear selection</button></div><div className="wizard-field"><label>Preferred time to exercise</label><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('preferred_time_of_day', '')}>Clear selection</button>{chips('preferred_time_of_day', ['morning', 'afternoon', 'evening', 'flexible'], 'activity', true)}</div></>
    if (step.key === 'fitness') content = <><div className="wizard-field-row">{selectField('Fitness level', 'fitness_level', ['beginner', 'intermediate', 'advanced'], true)}{selectField('Average session length', 'avg_session_length', ['15_30', '30_60', '60_plus'], true)}</div>{selectField('Preferred environment', 'preferred_environment', ['home', 'gym', 'outdoors', 'mixed'], true)}<div className="wizard-field-row">{simpleNumber('endurance_run_minutes', 'Can run (minutes)', 0)}{simpleNumber('endurance_walk_minutes', 'Can walk (minutes)', 0)}</div><div className="wizard-field-row">{simpleNumber('strength_pushups', 'Push-ups in a row', 0)}{simpleNumber('strength_squats', 'Squats in a row', 0)}</div></>
    if (step.key === 'lifestyle') content = <><WizardNumber label="Average sleep (hours)" value={wizardData.avg_sleep_hours} min={0} max={24} step={0.1} onChange={(value) => updateWizard('avg_sleep_hours', value)} required={false} /><WizardNumber label="Water (glasses/day)" value={wizardData.water_goal_glasses} min={1} onChange={(value) => updateWizard('water_goal_glasses', value)} required={false} /><WizardNumber label="Meditation (min/day)" value={wizardData.meditation_minutes} min={0} onChange={(value) => updateWizard('meditation_minutes', value)} required={false} /><WizardNumber label="Outdoors / walking time (min/day)" value={wizardData.outdoor_walking_minutes} min={0} onChange={(value) => updateWizard('outdoor_walking_minutes', value)} required={false} />{customChipsField('health_limitations', 'Health limitations', ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma'])}</>
    const timezoneMatches = timezoneOptions.filter((zone) => zone.toLowerCase().includes(timezoneSearch.trim().toLowerCase()) || zone.replace(/_/g, ' ').toLowerCase().includes(timezoneSearch.trim().toLowerCase())).slice(0, 8)
    if (step.key === 'nutrition') content = <fieldset className="nutrition-tabs nutrition-form-card" data-topic="nutrition">
      <legend className="nutrition-tabs-legend">Nutrition sections</legend>
      <input className="nutrition-tab-input" id="nutrition-tab-preferences" type="radio" name="onboard-nutrition-tab" checked={nutritionTab === 'preferences'} onChange={() => setNutritionTab('preferences')} /><label className="nutrition-tab-button" htmlFor="nutrition-tab-preferences">Preferences</label>
      <input className="nutrition-tab-input" id="nutrition-tab-targets" type="radio" name="onboard-nutrition-tab" checked={nutritionTab === 'targets'} onChange={() => setNutritionTab('targets')} /><label className="nutrition-tab-button" htmlFor="nutrition-tab-targets">Targets</label>
      <input className="nutrition-tab-input" id="nutrition-tab-schedule" type="radio" name="onboard-nutrition-tab" checked={nutritionTab === 'schedule'} onChange={() => setNutritionTab('schedule')} /><label className="nutrition-tab-button" htmlFor="nutrition-tab-schedule">Schedule</label>
      <div className="nutrition-tab-panels">
        <section className="nutrition-tab-panel" id="nutrition-panel-preferences" data-tab-panel="preferences">
          <h3 className="nutrition-panel-title">Food preferences and restrictions</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={suggestNutritionDefaults} disabled={nutritionSuggestionBusy}>{nutritionSuggestionBusy ? 'Thinking…' : 'Suggest defaults'}</button>
          {nutritionSuggestionMessage && <p className="card-sub" role="status">{nutritionSuggestionMessage}</p>}
          {nutritionSuggestions && <div className="info-box"><strong>Suggested preferences:</strong> {[...nutritionSuggestions.dietary_preferences, ...nutritionSuggestions.cuisine_preferences].map(optionLabel).join(', ')} · {nutritionSuggestions.meals_per_day} meals and {nutritionSuggestions.snacks_per_day} snacks per day <button type="button" className="btn btn-ghost btn-xs" onClick={applyNutritionSuggestions}>Use suggestions</button><AiAttribution metadata={nutritionSuggestionMetadata as { provider?: string; model?: string; tokens_used?: number; latency_ms?: number; steps?: { provider?: string; model?: string; tokens_used?: number; latency_ms?: number }[] | undefined } | null} /></div>}
          <div className="nutrition-panel-section"><div className="wizard-subsection-grid">
            <div>{nutritionChipField('dietary_preferences', 'Dietary preferences', dietaryOptions)}{nutritionChipField('cuisine_preferences', 'Cuisine preferences', [])}</div>
            <div>{nutritionChipField('dietary_restrictions', 'Allergies and intolerances', allergyOptions)}{nutritionChipField('disliked_ingredients', 'Ingredients to avoid', [])}</div>
          </div></div>
        </section>
        <section className="nutrition-tab-panel" id="nutrition-panel-targets" data-tab-panel="targets">
          <h3 className="nutrition-panel-title">Daily nutrition targets</h3>
          <p className="card-sub">Leave a field blank to use the profile-based estimate. Suggested macros use a 30/40/30 calorie split.</p>
          {nutritionTargetsStatus === 'loading' && <p className="card-sub" role="status">Calculating recommended values from your profile…</p>}
          {nutritionTargetsStatus === 'incomplete' && <p className="card-sub" role="status">Add age, gender, height, and weight to see recommended values.</p>}
          {nutritionTargetsStatus === 'error' && <p className="card-sub" role="alert">Recommended values could not be loaded. Switch tabs and return to retry.</p>}
          <div className="nutrition-target-group"><h4 className="nutrition-group-title">Calories and macronutrients</h4><div className="nutrition-target-grid">
            <WizardNumber label="Calories (kcal)" value={wizardData.calorie_target} min={0} placeholder={nutritionTargets?.calorie_target == null ? undefined : String(nutritionTargets.calorie_target)} onChange={(value) => updateWizard('calorie_target', value)} required={false} />
            <WizardNumber label="Protein (g)" value={wizardData.macronutrient_targets.protein} min={0} placeholder={nutritionTargets?.macronutrient_targets?.protein == null ? undefined : String(nutritionTargets.macronutrient_targets.protein)} onChange={(value) => updateMacroTarget('protein', value)} required={false} />
            <WizardNumber label="Carbohydrates (g)" value={wizardData.macronutrient_targets.carbs} min={0} placeholder={nutritionTargets?.macronutrient_targets?.carbs == null ? undefined : String(nutritionTargets.macronutrient_targets.carbs)} onChange={(value) => updateMacroTarget('carbs', value)} required={false} />
            <WizardNumber label="Fat (g)" value={wizardData.macronutrient_targets.fats} min={0} placeholder={nutritionTargets?.macronutrient_targets?.fats == null ? undefined : String(nutritionTargets.macronutrient_targets.fats)} onChange={(value) => updateMacroTarget('fats', value)} required={false} />
          </div></div>
        </section>
        <section className="nutrition-tab-panel" id="nutrition-panel-schedule" data-tab-panel="schedule">
          <h3 className="nutrition-panel-title">Meal schedule</h3>
          <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Meals and snacks per day</h4><div className="nutrition-target-grid">
            {scheduleRadios('meals_per_day', 'Meals per day', [2, 3, 4, 5])}{scheduleRadios('snacks_per_day', 'Snacks per day', [0, 1, 2, 3])}
            <div className="wizard-field timezone-search-field"><label htmlFor="onboard-timezone">Time zone</label><div className="timezone-search-wrap">
              <input id="onboard-timezone" type="text" value={timezoneSearch} placeholder="Search by city or region" onFocus={() => setTimezoneSearchOpen(true)} onChange={(event) => { setTimezoneSearch(event.target.value); setTimezoneSearchOpen(true) }} onBlur={(event) => { const field = event.currentTarget.closest('.timezone-search-wrap'); if (event.relatedTarget && field?.contains(event.relatedTarget as Node)) return; window.setTimeout(() => { setTimezoneSearchOpen(false); if (!timezoneOptions.includes(timezoneSearch)) setTimezoneSearch(wizardData.timezone || '') }, 100) }} />
              {timezoneSearchOpen && timezoneSearch.trim() && <div className="catalog-suggestions" role="listbox">{timezoneMatches.length ? timezoneMatches.map((zone) => <button type="button" role="option" key={zone} onMouseDown={(event) => event.preventDefault()} onClick={() => { updateWizard('timezone', zone); setTimezoneSearch(zone); setTimezoneSearchOpen(false) }}>{zone.replace(/_/g, ' ')}</button>) : <span>No matching time zones</span>}</div>}
              {wizardData.timezone && <button type="button" className="btn btn-ghost btn-xs" onClick={() => { updateWizard('timezone', ''); setTimezoneSearch(''); setTimezoneSearchOpen(false) }}>Clear time zone</button>}
            </div></div>
          </div></div>
          <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Preferred meal times</h4><div className="nutrition-target-grid">
            {mealTimeFields.map(([key, label]) => <div className="wizard-field" key={key}><label htmlFor={'onboard-time-' + key}>{label}</label><input id={'onboard-time-' + key} type="text" inputMode="numeric" maxLength={5} pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder={nutritionTargets?.preferred_meal_times?.[key] || ''} value={String(wizardData.preferred_meal_times[key] || '').slice(0, 5)} onChange={(event) => updateWizard('preferred_meal_times', { ...wizardData.preferred_meal_times, [key]: event.target.value || null })} /></div>)}
          </div></div>
        </section>
      </div>
    </fieldset>
    if (step.key === 'goals') content = <><p className="muted" style={{ marginBottom: 16 }}>Choose any health goals and enter the target values you want to work toward.</p>{goalCard('weight_loss', 'bmi', '⚖️', 'Weight loss', [[ 'weight_loss_value', `Target weight (${unit === 'metric' ? 'kg' : 'lbs'})`, null, true ]])}{goalCard('muscle_gain', 'bmi', '💪', 'Muscle gain', [['muscle_gain_pushups', 'Target pushups in a row', null], ['muscle_gain_squats', 'Target squats in a row', null]])}{goalCard('general_fitness', 'activity', '🏃', 'Endurance', [['general_fitness_run', 'Target run (minutes in a row)', null], ['general_fitness_walk', 'Target walk (minutes in a row)', null]])}{goalCard('activity_level_goal', 'activity', '📅', 'Activity level', [['activity_level_goal_days', 'Weekly days', null], ['activity_level_goal_minutes', 'Weekly duration (min)', null]])}{goalCard('habits', 'lifestyle', '💧', 'Habits', [['habit_sleep_target', 'Sleep target (hours/day)', null], ['habit_water_target', 'Water target (glasses/day)', null], ['habit_outdoor_target', 'Outdoors/Walking target (minutes/day)', null], ['habit_meditation_target', 'Meditation target (minutes/day)', null]])}</>

    return <main className="auth-shell"><div className="auth-bg" /><div className="auth-container wizard-container"><div className="wizard-header"><h1 className="wizard-title">Let's build your health profile</h1><p className="wizard-sub">A few questions give us a baseline for your BMI, wellness score, and personalised guidance.</p></div><div className="wizard-card">
      <div className="wizard-progress"><div className="wizard-progress-bar"><div className="wizard-progress-fill" style={{ width: `${((currentStep + 1) / wizardSteps.length) * 100}%` }} /></div><div className="wizard-steps">{wizardSteps.map((item, index) => <div key={item.key} className={`wizard-step ${index === currentStep ? 'active' : index < currentStep ? 'done' : ''}`}>{item.title}</div>)}</div></div>
      <h2 className="wizard-section-title">{step.icon} {step.title}</h2><div id="wizard-content">{content}</div>
      {onboardingError && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{onboardingError}</div></div>}
      <div className="wizard-nav">{currentStep > 0 ? <button className="btn btn-ghost" onClick={() => setCurrentStep((value) => value - 1)}>← Back</button> : <div />}{currentStep < wizardSteps.length - 1 ? <button className="btn btn-primary btn-lg" onClick={() => setCurrentStep((value) => value + 1)}>Next →</button> : <button className="btn btn-primary btn-lg" onClick={finishOnboarding} disabled={busy}>{busy ? 'Saving…' : 'Finish & open dashboard'}</button>}</div>
    </div></div></main>
  }

  if (onboardingLoading) return <main className="auth-shell"><div className="auth-bg" /><div className="auth-container"><div className="auth-card"><p>Loading your profile…</p></div></div></main>
  if (onboardingError && onboardingStage === 'loading') return <main className="auth-shell"><div className="auth-bg" /><div className="auth-container"><div className="auth-card"><div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{onboardingError}</div></div><button className="btn btn-primary" onClick={loadProfile}>Retry</button></div></div></main>
  if (onboardingStage === 'consent') return <ConsentScreen checks={consentChecks} setChecks={setConsentChecks} onContinue={continueFromConsent} onDecline={onSignOut} busy={busy} error={onboardingError} />
  return renderWizard()
}
