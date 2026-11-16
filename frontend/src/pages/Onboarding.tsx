// Coordinate consent, the six profile steps, and the saved dashboard handoff
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import ConsentScreen from '../components/ConsentScreen'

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
function defaultProfile(profile = {}, unit = 'metric') {
  return {
    age: profile.age ?? 30, gender: profile.gender ?? 'female',
    height_cm: profile.height_cm ?? 168, weight_kg: profile.weight_kg ?? 70,
    occupation_type: profile.occupation_type ?? '', activity_level: profile.activity_level ?? 'moderate',
    weekly_activity_sessions: profile.weekly_activity_sessions ?? 3, exercise_types: profile.exercise_types ?? [],
    preferred_time_of_day: profile.preferred_time_of_day ?? 'morning', fitness_level: profile.fitness_level ?? 'beginner',
    avg_session_length: profile.avg_session_length ?? '30_60', preferred_environment: profile.preferred_environment ?? 'home',
    endurance_run_minutes: profile.endurance_run_minutes ?? 20, endurance_walk_minutes: profile.endurance_walk_minutes ?? 45,
    strength_pushups: profile.strength_pushups ?? 10, strength_squats: profile.strength_squats ?? 15,
    avg_sleep_hours: profile.avg_sleep_hours ?? 7, water_goal_glasses: profile.water_goal_glasses ?? 8,
    meditation_minutes: profile.meditation_minutes ?? 10,
    outdoor_walking_minutes: profile.outdoor_minutes ?? profile.walking_minutes ?? 30,
    dietary_preferences: profile.dietary_preferences ?? [], dietary_restrictions: profile.dietary_restrictions ?? [],
    health_limitations: profile.health_limitations ?? [], unit_preference: unit, goals: {},
  }
}

// Keep option text readable while sending the schema's underscore values
function optionLabel(value) {
  const labels = { '15_30': '15 - 30 min', '30_60': '30 - 60 min', '60_plus': '60+ min' }
  return labels[value] || value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

// Convert the displayed weight into the schema's kilogram value
function weightToKg(value, unit) {
  return unit === 'metric' ? Number(value) : Number(value) / 2.20462
}

// Convert the displayed height into the schema's centimeter value
function heightToCm(value, unit) {
  return unit === 'metric' ? Number(value) : Number(value) * 2.54
}

// Keep the text being edited as a string until the user leaves the number field
function NumberInput({ value, onChange, min, max, step }) {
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
function WizardNumber({ label, value, onChange, min, max, step }) {
  return <div className="wizard-field"><label>{label}</label><NumberInput value={value} min={min} max={max} step={step} onChange={onChange} /></div>
}

// Keep the onboarding flow state separate from authentication and page routing
export default function Onboarding({ onComplete, onSignOut }) {
  const [onboardingStage, setOnboardingStage] = useState('loading')
  const [onboardingLoading, setOnboardingLoading] = useState(true)
  const [onboardingError, setOnboardingError] = useState('')
  const [busy, setBusy] = useState(false)
  const [consentChecks, setConsentChecks] = useState({ terms_of_service: false, health_data: false, ai_processing: false })
  const [wizardData, setWizardData] = useState(defaultProfile())
  const [currentStep, setCurrentStep] = useState(0)
  const [customChips, setCustomChips] = useState({ dietary_preferences: '', dietary_restrictions: '', health_limitations: '' })

  // Load saved consent and profile information before choosing the first screen
  async function loadProfile() {
    setOnboardingLoading(true)
    setOnboardingError('')
    try {
      const data = await api('/api/profile')
      setConsentChecks({ terms_of_service: data.consents?.terms_of_service === true, health_data: data.consents?.health_data === true, ai_processing: data.consents?.ai_processing === true })
      setWizardData({ ...defaultProfile(data.profile, data.unit_preference), goals: {} })
      if (data.onboarding_completed) onComplete()
      else setOnboardingStage('consent')
    } catch (error) {
      setOnboardingError(error.message)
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
      await api('/api/profile', { method: 'PUT', body: JSON.stringify({ consents: consentChecks }) })
      setOnboardingStage('wizard')
      setCurrentStep(0)
    } catch (error) {
      setOnboardingError(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Save the completed profile and enabled goals before opening the dashboard placeholder
  async function finishOnboarding() {
    const data = { ...wizardData }
    const goals = []
    if (data.goals.weight_loss) goals.push({ topic: 'bmi', metric: 'weight_kg', direction: 'decrease', start_value: data.weight_kg, target_value: weightToKg(data.goals.weight_loss_value ?? (data.unit_preference === 'metric' ? data.weight_kg - 5 : (data.weight_kg - 5) * 2.20462), data.unit_preference) })
    if (data.goals.muscle_gain) goals.push({ topic: 'bmi', metric: 'strength', direction: 'increase', start_value: (data.strength_pushups + data.strength_squats) / 2, target_value: (Number(data.goals.muscle_gain_pushups ?? data.strength_pushups + 5) + Number(data.goals.muscle_gain_squats ?? data.strength_squats + 5)) / 2 })
    if (data.goals.general_fitness) goals.push({ topic: 'activity', metric: 'endurance_minutes', direction: 'increase', start_value: data.endurance_run_minutes, target_value: Number(data.goals.general_fitness_run ?? data.endurance_run_minutes + 10) })
    if (data.goals.activity_level_goal) goals.push({ topic: 'goals', metric: 'activity_sessions', direction: 'increase', start_value: data.weekly_activity_sessions, target_value: Number(data.goals.activity_level_goal_days ?? Math.min(7, data.weekly_activity_sessions + 2)) })
    setBusy(true)
    setOnboardingError('')
    try {
      await api('/api/profile', { method: 'PUT', body: JSON.stringify({ profile: data, goals }) })
      onComplete()
    } catch (error) {
      setOnboardingError(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Update one value while keeping the remaining onboarding answers intact
  function updateWizard(name, value) {
    setWizardData((current) => ({ ...current, [name]: value }))
  }

  // Update goal switches and their paired target values
  function updateGoal(name, value) {
    setWizardData((current) => ({ ...current, goals: { ...current.goals, [name]: value } }))
  }

  // Toggle a selected chip value in one of the multi-select fields
  function toggleWizardChip(field, value) {
    setWizardData((current) => {
      const values = current[field]
      return { ...current, [field]: values.includes(value) ? values.filter((item) => item !== value) : [...values, value] }
    })
  }

  // Add a custom chip using the same normalized value format as the prototype
  function addCustomWizardChip(field) {
    const value = customChips[field].trim().toLowerCase().replace(/\s+/g, '_')
    if (!value) return
    setWizardData((current) => ({ ...current, [field]: [...new Set([...current[field], value])] }))
    setCustomChips((current) => ({ ...current, [field]: '' }))
  }

  // Render the active step using the prototype's fields and class names
  function renderWizard() {
    const step = wizardSteps[currentStep]
    const unit = wizardData.unit_preference
    const simpleNumber = (name, label, min = 0, max, increment = 1) => <WizardNumber label={label} value={wizardData[name]} min={min} max={max} step={increment} onChange={(value) => updateWizard(name, value)} />
    const selectField = (label, name, options, optional = false) => <div className="wizard-field"><label>{label}{optional && <span className="muted" style={{ fontWeight: 400, textTransform: 'none' }}> (optional)</span>}</label><select value={wizardData[name] ?? ''} onChange={(event) => updateWizard(name, event.target.value)}>{optional && <option value="">— None —</option>}{options.map((value) => <option key={value} value={value}>{optionLabel(value)}</option>)}</select></div>
    const chips = (field, values, topic, radio = false) => <div className="chip-grid" data-topic={topic}>{values.map((value) => <label className="chip" key={value}><input type={radio ? 'radio' : 'checkbox'} name={radio ? field : undefined} checked={radio ? wizardData[field] === value : wizardData[field].includes(value)} onChange={() => radio ? updateWizard(field, value) : toggleWizardChip(field, value)} value={value} /><span>{optionLabel(value)}</span></label>)}</div>
    const customChipsField = (field, label, defaults) => <div className="wizard-field"><label>{label}</label><div className="chip-grid" data-topic="lifestyle">{[...new Set([...defaults, ...wizardData[field]])].map((value) => <label className="chip" key={value}><input type="checkbox" checked={wizardData[field].includes(value)} onChange={() => toggleWizardChip(field, value)} /><span>{value.replace(/_/g, ' ')}</span></label>)}</div><div className="chip-add-row"><input type="text" className="chip-add-input" placeholder={field === 'dietary_preferences' ? 'Add custom preference…' : field === 'dietary_restrictions' ? 'Add custom restriction…' : 'Add custom limitation…'} value={customChips[field]} onChange={(event) => setCustomChips((current) => ({ ...current, [field]: event.target.value }))} /><button type="button" className="btn btn-ghost btn-xs" onClick={() => addCustomWizardChip(field)}>+ Add</button></div></div>
    const goalCard = (key, topic, icon, label, fields) => <div className={`goal-form-card ${wizardData.goals[key] ? 'selected' : ''}`} data-goal={key} style={{ borderLeftColor: `var(--t-${topic})`, background: wizardData.goals[key] ? 'var(--primary-soft)' : '' }}>
      <div className="goal-form-head"><div className="goal-form-title">{icon} {label}</div><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400, margin: 0, cursor: 'pointer' }}><input type="checkbox" checked={!!wizardData.goals[key]} onChange={(event) => updateGoal(key, event.target.checked)} style={{ width: 'auto' }} /><span>Enable</span></label></div>
      <div className="goal-inputs" style={{ display: wizardData.goals[key] ? 'grid' : 'none' }}>{fields.map(([name, text, initial]) => <div className="field" key={name}><label>{text}</label><NumberInput step="1" value={wizardData.goals[name] === undefined ? initial : wizardData.goals[name]} onChange={(value) => updateGoal(name, value)} /></div>)}</div>
    </div>

    let content
    if (step.key === 'general') content = <div className="wizard-field-row"><WizardNumber label="Age" value={wizardData.age} min={13} max={120} onChange={(value) => updateWizard('age', value)} />{selectField('Gender', 'gender', ['female', 'male', 'other', 'prefer_not_to_say'])}</div>
    if (step.key === 'metrics') content = <><div className="unit-toggle" id="wiz-unit-toggle"><button type="button" data-unit="metric" className={unit === 'metric' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'metric')}>Metric</button><button type="button" data-unit="imperial" className={unit === 'imperial' ? 'active' : ''} onClick={() => updateWizard('unit_preference', 'imperial')}>Imperial</button></div><div className="wizard-field-row"><WizardNumber label={`Height (${unit === 'metric' ? 'cm' : 'in'})`} value={unit === 'metric' ? wizardData.height_cm : Number((wizardData.height_cm / 2.54).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('height_cm', heightToCm(value, unit))} /><WizardNumber label={`Weight (${unit === 'metric' ? 'kg' : 'lbs'})`} value={unit === 'metric' ? wizardData.weight_kg : Number((wizardData.weight_kg * 2.20462).toFixed(1))} min={1} step={1} onChange={(value) => updateWizard('weight_kg', weightToKg(value, unit))} /></div></>
    if (step.key === 'activity') content = <><div className="wizard-field-row">{selectField('Occupation type', 'occupation_type', ['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'], true)}{selectField('Current activity level', 'activity_level', ['sedentary', 'light', 'moderate', 'active', 'very_active'])}</div><div className="wizard-field"><label>Weekly activity sessions (0-7)</label><div className="weekly-days-wrap"><input type="range" min="0" max="7" value={wizardData.weekly_activity_sessions} onChange={(event) => updateWizard('weekly_activity_sessions', Number(event.target.value))} /><div className="weekly-days-value">{wizardData.weekly_activity_sessions} / 7</div></div></div><div className="wizard-field"><label>Exercise types you enjoy</label>{chips('exercise_types', ['cardio', 'strength', 'flexibility', 'sports'], 'activity')}</div><div className="wizard-field"><label>Preferred time to exercise</label>{chips('preferred_time_of_day', ['morning', 'afternoon', 'evening', 'flexible'], 'activity', true)}</div></>
    if (step.key === 'fitness') content = <><div className="wizard-field-row">{selectField('Fitness level', 'fitness_level', ['beginner', 'intermediate', 'advanced'])}{selectField('Average session length', 'avg_session_length', ['15_30', '30_60', '60_plus'])}</div>{selectField('Preferred environment', 'preferred_environment', ['home', 'gym', 'outdoors', 'mixed'])}<div className="wizard-field-row">{simpleNumber('endurance_run_minutes', 'Can run (minutes)')}{simpleNumber('endurance_walk_minutes', 'Can walk (minutes)')}</div><div className="wizard-field-row">{simpleNumber('strength_pushups', 'Push-ups in a row')}{simpleNumber('strength_squats', 'Squats in a row')}</div></>
    if (step.key === 'lifestyle') content = <><div className="wizard-field-row">{simpleNumber('avg_sleep_hours', 'Average sleep (hours)', 0, 24, 0.1)}{simpleNumber('water_goal_glasses', 'Water goal (glasses/day)', 1)}</div><div className="wizard-field-row">{simpleNumber('meditation_minutes', 'Meditation (min/week)')}{simpleNumber('outdoor_walking_minutes', 'Outdoors / walking time (min/week)')}</div>{customChipsField('dietary_preferences', 'Dietary preferences', ['vegetarian', 'vegan', 'pescatarian', 'keto', 'high_protein', 'mediterranean'])}{customChipsField('dietary_restrictions', 'Dietary restrictions', ['dairy_free', 'gluten_free', 'nut_free', 'egg_free', 'shellfish_free', 'soy_free'])}{customChipsField('health_limitations', 'Health limitations', ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma'])}</>
    if (step.key === 'goals') content = <><p className="muted" style={{ marginBottom: 16 }}>Choose any or all fitness goals. You can adjust targets later.</p>{goalCard('weight_loss', 'bmi', '⚖️', 'Weight loss', [[ 'weight_loss_value', `Target weight (${unit === 'metric' ? 'kg' : 'lbs'})`, unit === 'metric' ? wizardData.weight_kg - 5 : Number(((wizardData.weight_kg - 5) * 2.20462).toFixed(1)), true ]])}{goalCard('muscle_gain', 'bmi', '💪', 'Muscle gain', [['muscle_gain_pushups', 'Target pushups in a row', wizardData.strength_pushups + 5], ['muscle_gain_squats', 'Target squats in a row', wizardData.strength_squats + 5]])}{goalCard('general_fitness', 'activity', '🏃', 'General fitness', [['general_fitness_run', 'Target run (minutes in a row)', wizardData.endurance_run_minutes + 10], ['general_fitness_walk', 'Target walk (minutes in a row)', wizardData.endurance_walk_minutes + 15]])}{goalCard('activity_level_goal', 'activity', '📅', 'Activity sessions', [['activity_level_goal_days', 'Weekly sessions', Math.min(7, wizardData.weekly_activity_sessions + 2)], ['activity_level_goal_minutes', 'Weekly duration (min)', wizardData.weekly_activity_sessions * 45 + 60]])}</>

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
