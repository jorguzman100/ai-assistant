// Coordinate consent, the six profile steps, and the saved dashboard handoff
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../lib/api'
import ConsentScreen from '../components/ConsentScreen'
import { errorMessage } from '../types'
import type { ApiObject, ConsentChoices, OnboardingProps, UnitPreference } from '../types'

// Match the six onboarding steps and their prototype labels
const wizardSteps = [
  { key: 'general', title: 'About you', icon: '👤' },
  { key: 'metrics', title: 'Body metrics', icon: '⚖️' },
  { key: 'activity', title: 'Activity', icon: '🏃' },
  { key: 'fitness', title: 'Fitness assessment', icon: '💪' },
  { key: 'lifestyle', title: 'Lifestyle', icon: '💧' },
  { key: 'goals', title: 'Your goals', icon: '🎯' },
]

// Build the same starting values the prototype uses for a new profile
function defaultProfile(profile: ApiObject = {}, unit: UnitPreference = 'metric'): ApiObject {
  return {
    age: profile.initial_age ?? profile.age ?? 30, gender: profile.initial_gender ?? profile.gender ?? 'female',
    height_cm: profile.initial_height_cm ?? profile.height_cm ?? 168, weight_kg: profile.initial_weight_kg ?? profile.weight_kg ?? 70,
    occupation_type: profile.occupation_type ?? '', activity_level: profile.initial_activity_level ?? profile.activity_level ?? '',
    weekly_activity_sessions: profile.initial_weekly_activity_sessions ?? profile.weekly_activity_sessions ?? null, exercise_types: profile.exercise_types ?? [],
    activity_level_goal_days: 5, activity_level_goal_minutes: 150,
    preferred_time_of_day: profile.preferred_time_of_day ?? '', fitness_level: profile.fitness_level ?? '',
    avg_session_length: profile.avg_session_length ?? '', preferred_environment: profile.preferred_environment ?? '',
    endurance_run_minutes: profile.initial_endurance_run_minutes ?? profile.endurance_run_minutes ?? 20, endurance_walk_minutes: profile.initial_endurance_walk_minutes ?? profile.endurance_walk_minutes ?? 45,
    strength_pushups: profile.initial_strength_pushups ?? profile.strength_pushups ?? 10, strength_squats: profile.initial_strength_squats ?? profile.strength_squats ?? 15,
    avg_sleep_hours: profile.avg_sleep_hours ?? null, water_goal_glasses: profile.water_goal_glasses ?? null,
    meditation_minutes: profile.meditation_minutes ?? null,
    outdoor_walking_minutes: profile.outdoor_minutes ?? profile.walking_minutes ?? null,
    dietary_preferences: profile.dietary_preferences ?? [], dietary_restrictions: profile.dietary_restrictions ?? [],
    health_limitations: profile.health_limitations ?? [], unit_preference: unit, goals: {},
  }
}

// Keep option text readable while sending the schema's underscore values
function optionLabel(value: string) {
  const labels: Record<string, string> = { '15_30': '15 - 30 min', '30_60': '30 - 60 min', '60_plus': '60+ min' }
  return labels[value] || value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

// Convert the displayed weight into the schema's kilogram value
function weightToKg(value: number | null, unit: UnitPreference) {
  return unit === 'metric' ? Number(value) : Number(value) / 2.20462
}

// Convert the displayed height into the schema's centimeter value
function heightToCm(value: number | null, unit: UnitPreference) {
  return unit === 'metric' ? Number(value) : Number(value) * 2.54
}

// Keep the text being edited as a string until the user leaves the number field
interface NumberInputProps {
  value: number | string | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  step?: number | string
}

function NumberInput({ value, onChange, min, max, step }: NumberInputProps) {
  const [draft, setDraft] = useState(value == null ? '' : String(value))

  useEffect(() => {
    setDraft(value == null ? '' : String(value))
  }, [value])

  function commitValue() {
    if (draft === '') onChange(null)
    else if (Number.isFinite(Number(draft))) onChange(Number(draft))
  }

  return <input type="number" lang="en-US" value={draft} min={min} max={max} step={step} onChange={(event) => setDraft(event.target.value)} onBlur={commitValue} />
}

// Keep the numeric field layout the same across the wizard
interface WizardNumberProps extends NumberInputProps {
  label: string
  required?: boolean
}

function WizardNumber({ label, value, onChange, min, max, step, required = true }: WizardNumberProps) {
  return <div className="wizard-field"><label>{label}{required && <span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}</label><NumberInput value={value} min={min} max={max} step={step} onChange={onChange} /></div>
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

  // Load saved consent and profile information before choosing the first screen
  async function loadProfile() {
    setOnboardingLoading(true)
    setOnboardingError('')
    try {
      const data = await api('/api/health_profile')
      setConsentChecks({ terms_of_service: data.consents?.terms_of_service === true, health_data: data.consents?.health_data === true, ai_processing: data.consents?.ai_processing === true })
      setWizardData({ ...defaultProfile(data.profile, data.unit_preference), goals: data.onboarding_completed ? data.onboarding_goals ?? {} : {} })
      if (data.onboarding_completed) onComplete()
      else setOnboardingStage('consent')
    } catch (error) {
      setOnboardingError(errorMessage(error))
    } finally {
      setOnboardingLoading(false)
    }
  }

  useEffect(() => { loadProfile() }, [])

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
    const goals: ApiObject[] = []
    const goalDefinitions: Array<[string, string]> = [['weight_loss', 'weight_kg'], ['muscle_gain', 'strength_pushups'], ['muscle_gain', 'strength_squats'], ['general_fitness', 'endurance_run_minutes'], ['general_fitness', 'endurance_walk_minutes'], ['activity_level_goal', 'weekly_activity_sessions'], ['activity_level_goal', 'weekly_activity_minutes'], ['habits', 'sleep_hours'], ['habits', 'water_glasses'], ['habits', 'outdoor_minutes'], ['habits', 'meditation_minutes']]
    for (const [name, key] of goalDefinitions) {
      const isCategoryEnabled = !!data.goals[name]
      if (!isCategoryEnabled) continue
      const goalDetails: Record<string, ApiObject> = {
        weight_kg: { start: data.weight_kg, target: weightToKg(data.goals.weight_loss_value ?? (data.unit_preference === 'metric' ? data.weight_kg - 5 : (data.weight_kg - 5) * 2.20462), data.unit_preference), direction: 'decrease', topic: 'weight_loss' },
        strength_pushups: { start: data.strength_pushups ?? 0, target: Number(data.goals.muscle_gain_pushups ?? (data.strength_pushups ?? 0) + 5), direction: 'increase', topic: 'muscle_gain' },
        strength_squats: { start: data.strength_squats ?? 0, target: Number(data.goals.muscle_gain_squats ?? (data.strength_squats ?? 0) + 5), direction: 'increase', topic: 'muscle_gain' },
        endurance_run_minutes: { start: data.endurance_run_minutes ?? 0, target: Number(data.goals.general_fitness_run ?? (data.endurance_run_minutes ?? 0) + 10), direction: 'increase', topic: 'endurance' },
        endurance_walk_minutes: { start: data.endurance_walk_minutes ?? 0, target: Number(data.goals.general_fitness_walk ?? (data.endurance_walk_minutes ?? 0) + 15), direction: 'increase', topic: 'endurance' },
        weekly_activity_sessions: { start: 0, target: Number(data.goals.activity_level_goal_days ?? 5), direction: 'increase', topic: 'activity_level' },
        weekly_activity_minutes: { start: 0, target: Number(data.goals.activity_level_goal_minutes ?? 150), direction: 'increase', topic: 'activity_level' },
        sleep_hours: { start: 0, target: Number(data.goals.habit_sleep_target ?? 8), direction: 'increase', topic: 'habits' },
        water_glasses: { start: 0, target: Number(data.goals.habit_water_target ?? 8), direction: 'increase', topic: 'habits' },
        outdoor_minutes: { start: 0, target: Number(data.goals.habit_outdoor_target ?? 30), direction: 'increase', topic: 'habits' },
        meditation_minutes: { start: 0, target: Number(data.goals.habit_meditation_target ?? 15), direction: 'increase', topic: 'habits' },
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
  }

  // Update goal switches and their paired target values
  function updateGoal(name: string, value: unknown) {
    setWizardData((current) => ({ ...current, goals: { ...current.goals, [name]: value } }))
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
    const selectField = (label: string, name: string, options: string[], optional = false) => <div className="wizard-field"><label>{label}{!optional && <span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}</label><select value={wizardData[name] ?? ''} onChange={(event) => updateWizard(name, event.target.value)}>{optional && <option value="">— None —</option>}{options.map((value) => <option key={value} value={value}>{optionLabel(value)}</option>)}</select></div>
    const chips = (field: string, values: string[], topic: string, radio = false) => <div className="chip-grid" data-topic={topic}>{values.map((value) => <label className="chip" key={value}><input type={radio ? 'radio' : 'checkbox'} name={radio ? field : undefined} checked={radio ? wizardData[field] === value : wizardData[field].includes(value)} onChange={() => radio ? updateWizard(field, value) : toggleWizardChip(field, value)} value={value} /><span>{optionLabel(value)}</span></label>)}</div>
    const customChipsField = (field: string, label: string, defaults: string[]) => <div className="wizard-field"><label>{label}</label><div className="chip-grid" data-topic="lifestyle">{[...new Set([...defaults, ...wizardData[field]])].map((value: string) => <label className="chip" key={value}><input type="checkbox" checked={wizardData[field].includes(value)} onChange={() => toggleWizardChip(field, value)} /><span>{value.replace(/_/g, ' ')}</span></label>)}</div><div className="chip-add-row"><input type="text" className="chip-add-input" placeholder={field === 'dietary_preferences' ? 'Add custom preference…' : field === 'dietary_restrictions' ? 'Add custom restriction…' : 'Add custom limitation…'} value={customChips[field]} onChange={(event) => setCustomChips((current) => ({ ...current, [field]: event.target.value }))} /><button type="button" className="btn btn-ghost btn-xs" onClick={() => addCustomWizardChip(field)}>+ Add</button></div><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard(field, [])}>Clear selection</button></div>
    const goalCard = (key: string, topic: string, icon: string, label: string, fields: Array<[string, string, number, boolean?]>) => <div className={`goal-form-card ${wizardData.goals[key] ? 'selected' : ''}`} data-goal={key} style={{ borderLeftColor: `var(--t-${topic})`, background: wizardData.goals[key] ? 'var(--primary-soft)' : '' }}>
      <div className="goal-form-head"><div className="goal-form-title">{icon} {label}</div><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400, margin: 0, cursor: 'pointer' }}><input type="checkbox" checked={!!wizardData.goals[key]} onChange={(event) => updateGoal(key, event.target.checked)} style={{ width: 'auto' }} /><span>Enable</span></label></div>
      <div className="goal-inputs" style={{ display: wizardData.goals[key] ? 'grid' : 'none' }}>{fields.map(([name, text, initial]) => <div className="field" key={name}><label>{text}<span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span></label><NumberInput step="1" value={wizardData.goals[name] === undefined ? initial : wizardData.goals[name]} onChange={(value) => updateGoal(name, value)} /></div>)}</div>
    </div>

    let content: ReactNode
    if (step.key === 'general') content = <div className="wizard-field-row"><WizardNumber label="Age" value={wizardData.age} min={13} max={120} onChange={(value) => updateWizard('age', value)} />{selectField('Gender', 'gender', ['female', 'male', 'other', 'prefer_not_to_say'])}</div>
    if (step.key === 'metrics') content = <><div className="unit-toggle" id="wiz-unit-toggle"><button type="button" data-unit="metric" className={unit === 'metric' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'metric')}>Metric</button><button type="button" data-unit="imperial" className={unit === 'imperial' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'imperial')}>Imperial</button></div><div className="wizard-field-row"><WizardNumber label={`Height (${unit === 'metric' ? 'cm' : 'in'})`} value={unit === 'metric' ? wizardData.height_cm : Number((wizardData.height_cm / 2.54).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('height_cm', heightToCm(value, unit))} /><WizardNumber label={`Weight (${unit === 'metric' ? 'kg' : 'lbs'})`} value={unit === 'metric' ? wizardData.weight_kg : Number((wizardData.weight_kg * 2.20462).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('weight_kg', weightToKg(value, unit))} /></div></>
    if (step.key === 'activity') content = <><div className="wizard-field-row">{selectField('Occupation type', 'occupation_type', ['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'], true)}{selectField('Current activity level', 'activity_level', ['sedentary', 'light', 'moderate', 'active', 'very_active'], true)}</div><div className="wizard-field"><label>Weekly activity sessions (0-7)</label><div className="weekly-days-wrap"><input type="range" min="0" max="7" value={wizardData.weekly_activity_sessions ?? 0} onChange={(event) => updateWizard('weekly_activity_sessions', Number(event.target.value))} /><div className="weekly-days-value">{wizardData.weekly_activity_sessions ?? '—'} / 7</div></div><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('weekly_activity_sessions', null)}>Clear</button></div><div className="wizard-field"><label>Exercise types you enjoy</label>{chips('exercise_types', ['cardio', 'strength', 'flexibility', 'sports'], 'activity')}<button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('exercise_types', [])}>Clear selection</button></div><div className="wizard-field"><label>Preferred time to exercise</label><button type="button" className="btn btn-ghost btn-xs" onClick={() => updateWizard('preferred_time_of_day', '')}>Clear selection</button>{chips('preferred_time_of_day', ['morning', 'afternoon', 'evening', 'flexible'], 'activity', true)}</div></>
    if (step.key === 'fitness') content = <><div className="wizard-field-row">{selectField('Fitness level', 'fitness_level', ['beginner', 'intermediate', 'advanced'], true)}{selectField('Average session length', 'avg_session_length', ['15_30', '30_60', '60_plus'], true)}</div>{selectField('Preferred environment', 'preferred_environment', ['home', 'gym', 'outdoors', 'mixed'], true)}<div className="wizard-field-row">{simpleNumber('endurance_run_minutes', 'Can run (minutes)', 0)}{simpleNumber('endurance_walk_minutes', 'Can walk (minutes)', 0)}</div><div className="wizard-field-row">{simpleNumber('strength_pushups', 'Push-ups in a row', 0)}{simpleNumber('strength_squats', 'Squats in a row', 0)}</div></>
    if (step.key === 'lifestyle') content = <><WizardNumber label="Average sleep (hours)" value={wizardData.avg_sleep_hours} min={0} max={24} step={0.1} onChange={(value) => updateWizard('avg_sleep_hours', value)} required={false} /><WizardNumber label="Water (glasses/day)" value={wizardData.water_goal_glasses} min={1} onChange={(value) => updateWizard('water_goal_glasses', value)} required={false} /><WizardNumber label="Meditation (min/day)" value={wizardData.meditation_minutes} min={0} onChange={(value) => updateWizard('meditation_minutes', value)} required={false} /><WizardNumber label="Outdoors / walking time (min/day)" value={wizardData.outdoor_walking_minutes} min={0} onChange={(value) => updateWizard('outdoor_walking_minutes', value)} required={false} />{customChipsField('dietary_preferences', 'Dietary preferences', ['vegetarian', 'vegan', 'pescatarian', 'keto', 'high_protein', 'mediterranean'])}{customChipsField('dietary_restrictions', 'Dietary restrictions', ['dairy_free', 'gluten_free', 'nut_free', 'egg_free', 'shellfish_free', 'soy_free'])}{customChipsField('health_limitations', 'Health limitations', ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma'])}</>
    if (step.key === 'goals') content = <><p className="muted" style={{ marginBottom: 16 }}>Choose any or all fitness goals. You can adjust targets later.</p>{goalCard('weight_loss', 'bmi', '⚖️', 'Weight loss', [[ 'weight_loss_value', `Target weight (${unit === 'metric' ? 'kg' : 'lbs'})`, unit === 'metric' ? wizardData.weight_kg - 5 : Number(((wizardData.weight_kg - 5) * 2.20462).toFixed(1)), true ]])}{goalCard('muscle_gain', 'bmi', '💪', 'Muscle gain', [['muscle_gain_pushups', 'Target pushups in a row', (wizardData.strength_pushups ?? 0) + 5], ['muscle_gain_squats', 'Target squats in a row', (wizardData.strength_squats ?? 0) + 5]])}{goalCard('general_fitness', 'activity', '🏃', 'Endurance', [['general_fitness_run', 'Target run (minutes in a row)', (wizardData.endurance_run_minutes ?? 0) + 10], ['general_fitness_walk', 'Target walk (minutes in a row)', (wizardData.endurance_walk_minutes ?? 0) + 15]])}{goalCard('activity_level_goal', 'activity', '📅', 'Activity level', [['activity_level_goal_days', 'Weekly days', wizardData.activity_level_goal_days], ['activity_level_goal_minutes', 'Weekly duration (min)', wizardData.activity_level_goal_minutes]])}{goalCard('habits', 'lifestyle', '💧', 'Habits', [['habit_sleep_target', 'Sleep target (hours/day)', 8], ['habit_water_target', 'Water target (glasses/day)', 8], ['habit_outdoor_target', 'Outdoors/Walking target (minutes/day)', 30], ['habit_meditation_target', 'Meditation target (minutes/day)', 15]])}</>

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
