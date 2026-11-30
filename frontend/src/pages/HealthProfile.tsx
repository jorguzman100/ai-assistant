// Edit the saved health profile while retaining onboarding baselines for goal calculations
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../types'
import type { ApiObject, HealthProfileProps, ProfileForm, UnitPreference } from '../types'
import ActivityLogModal from '../components/ActivityLogModal'
import LifestyleLogModal from '../components/LifestyleLogModal'
import WeightLogModal from '../components/WeightLogModal'

const chipOptions: Record<string, string[]> = {
  dietary_preferences: ['vegetarian', 'vegan', 'pescatarian', 'keto', 'mediterranean', 'flexitarian', 'paleo', 'low_carb', 'high_protein', 'dash', 'low_fodmap', 'gluten_free', 'dairy_free', 'plant_based', 'whole30'],
  dietary_restrictions: ['milk', 'lactose', 'eggs', 'peanuts', 'tree_nuts', 'wheat', 'soy', 'fish', 'shellfish', 'sesame', 'mustard'],
  health_limitations: ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma'],
}
const habitSpecs = [
  ['sleep_hours', '😴', 'Sleep', 'hours/day', 8],
  ['water_glasses', '💧', 'Water', 'glasses/day', 8],
  ['outdoor_minutes', '🌳', 'Outdoors / Walking', 'minutes/day', 30],
  ['meditation_minutes', '🧘', 'Meditation', 'minutes/day', 15],
] as const
const optionLabels: Record<string, string> = { '15_30': '15–30 min', '30_60': '30–60 min', '60_plus': '60+ min' }
const timezoneOptions = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/Tallinn', 'Europe/London', 'America/New_York', 'Asia/Tokyo']
const mealTimeFields = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack_1', 'Snack 1'], ['snack_2', 'Snack 2'], ['snack_3', 'Snack 3']]

// Read database arrays safely when older rows contain their string representation
function safeList(value: unknown): string[] {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string' || !value) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed
  } catch {}
  return value.replace(/^\{|\}$/g, '').split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
}

// Start editable values from the saved profile and keep every goal measure separate
function defaultForm(data: ApiObject): ProfileForm {
  const profile = data.profile || {}
  const goals = (data.goals || []) as ApiObject[]
  const goalTarget = (name: string) => goals.find((goal) => goal.status === 'active' && (goal.component_key || goal.metric) === name)?.target_value
  return {
    age: profile.age ?? '', gender: profile.gender ?? '', height_cm: profile.height_cm ?? '', weight_kg: profile.weight_kg ?? '',
    initial_weight_kg: profile.initial_weight_kg ?? profile.weight_kg ?? '',
    occupation_type: profile.occupation_type ?? '', activity_level: profile.activity_level ?? '',
    avg_sleep_hours: profile.avg_sleep_hours ?? '', water_goal_glasses: profile.water_goal_glasses ?? '',
    outdoor_walking_minutes: profile.outdoor_minutes ?? profile.walking_minutes ?? '', meditation_minutes: profile.meditation_minutes ?? '',
    dietary_preferences: safeList(profile.dietary_preferences), dietary_restrictions: safeList(profile.dietary_restrictions),
    cuisine_preferences: safeList(profile.cuisine_preferences), disliked_ingredients: safeList(profile.disliked_ingredients),
    calorie_target: profile.calorie_target ?? '',
    macronutrient_targets: profile.macronutrient_targets ?? { protein: '', carbs: '', fats: '' },
    meals_per_day: profile.meals_per_day ?? '', snacks_per_day: profile.snacks_per_day ?? '',
    timezone: profile.timezone ?? '', preferred_meal_times: profile.preferred_meal_times ?? {},
    health_limitations: safeList(profile.health_limitations), weekly_activity_sessions: profile.weekly_activity_sessions ?? '',
    initial_weekly_activity_sessions: profile.initial_weekly_activity_sessions ?? profile.weekly_activity_sessions ?? '',
    exercise_types: safeList(profile.exercise_types), avg_session_length: profile.avg_session_length ?? '', fitness_level: profile.fitness_level ?? '',
    preferred_environment: profile.preferred_environment ?? '', preferred_time_of_day: profile.preferred_time_of_day ?? '',
    endurance_run_minutes: profile.endurance_run_minutes ?? '', endurance_walk_minutes: profile.endurance_walk_minutes ?? '',
    strength_pushups: profile.strength_pushups ?? '', strength_squats: profile.strength_squats ?? '',
    initial_endurance_run_minutes: profile.initial_endurance_run_minutes ?? profile.endurance_run_minutes ?? '',
    initial_endurance_walk_minutes: profile.initial_endurance_walk_minutes ?? profile.endurance_walk_minutes ?? '',
    initial_strength_pushups: profile.initial_strength_pushups ?? profile.strength_pushups ?? '',
    initial_strength_squats: profile.initial_strength_squats ?? profile.strength_squats ?? '',
    targets: {
      weight_kg: goalTarget('weight_kg') ?? Number(profile.weight_kg || 70) - 5,
      strength_pushups: goalTarget('strength_pushups') ?? Number(profile.strength_pushups || 10) + 5,
      strength_squats: goalTarget('strength_squats') ?? Number(profile.strength_squats || 15) + 5,
      endurance_run_minutes: goalTarget('endurance_run_minutes') ?? Number(profile.endurance_run_minutes || 20) + 10,
      endurance_walk_minutes: goalTarget('endurance_walk_minutes') ?? Number(profile.endurance_walk_minutes || 45) + 15,
      weekly_activity_sessions: goalTarget('weekly_activity_sessions') ?? Number(profile.weekly_activity_sessions || 3) + 2,
      weekly_activity_minutes: goalTarget('weekly_activity_minutes') ?? Number(profile.weekly_activity_sessions || 3) * 45 + 60,
      sleep_hours: goalTarget('sleep_hours') ?? 8, water_glasses: goalTarget('water_glasses') ?? 8,
      outdoor_minutes: goalTarget('outdoor_minutes') ?? 30, meditation_minutes: goalTarget('meditation_minutes') ?? 15,
    },
    enabled: {
      weight_loss: goals.some((goal) => goal.status === 'active' && goal.topic === 'weight_loss'),
      muscle_gain: goals.some((goal) => goal.status === 'active' && goal.topic === 'muscle_gain'),
      endurance: goals.some((goal) => goal.status === 'active' && goal.topic === 'endurance'),
      activity_level: goals.some((goal) => goal.status === 'active' && goal.topic === 'activity_level'),
      habits: goals.some((goal) => goal.status === 'active' && goal.topic === 'habits'),
    },
  }
}

// Keep metric values internally while displaying the selected unit with one decimal at most
function displayValue(value: number | string | null, unit: UnitPreference, kind?: 'weight' | 'height') {
  if (value === '' || value == null) return ''
  const number = Number(value)
  const shown = kind === 'weight' && unit === 'imperial' ? number * 2.20462 : kind === 'height' && unit === 'imperial' ? number / 2.54 : number
  return Number(shown.toFixed(1)).toString()
}

// Load profile data, save edits through the backend, and render the prototype sections
function HealthProfile({ onDataChanged, onNavigate, profileSection }: HealthProfileProps) {
  const [data, setData] = useState<ApiObject | null>(null)
  const [form, setForm] = useState<ProfileForm | null>(null)
  const [savedForm, setSavedForm] = useState<ProfileForm | null>(null)
  const [unit, setUnit] = useState<UnitPreference>('metric')
  const [savedUnit, setSavedUnit] = useState<UnitPreference>('metric')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [customChip, setCustomChip] = useState<Record<string, string>>({})
  const [catalogSearch, setCatalogSearch] = useState({ cuisine: '', ingredient: '' })
  const [catalogOptions, setCatalogOptions] = useState<Record<string, Array<{ value: string; label: string }>>>({ cuisine: [], ingredient: [] })
  const [catalogPopular, setCatalogPopular] = useState<Record<string, Array<{ value: string; label: string }>>>({ cuisine: [], ingredient: [] })
  const [catalogPopularStatus, setCatalogPopularStatus] = useState('loading')
  const [catalogErrors, setCatalogErrors] = useState<Record<string, string>>({ cuisine: '', ingredient: '' })
  const [nutritionTargets, setNutritionTargets] = useState<ApiObject | null>(null)
  const [timezoneSearch, setTimezoneSearch] = useState('')
  const [timezoneSearchOpen, setTimezoneSearchOpen] = useState(false)
  const [scrolledSection, setScrolledSection] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [modal, setModal] = useState('')
  const [toast, setToast] = useState('')
  const hasChanges = useMemo(() => !!form && (JSON.stringify(form) !== JSON.stringify(savedForm) || unit !== savedUnit), [form, savedForm, unit, savedUnit])

  async function loadProfile() {
    setError('')
    try {
      const result = await api('/api/health_profile')
      const initial = defaultForm(result)
      setData(result)
      setUnit(result.unit_preference || 'metric')
      setSavedUnit(result.unit_preference || 'metric')
      setForm(initial)
      setSavedForm(JSON.parse(JSON.stringify(initial)))
      setTimezoneSearch(initial.timezone || '')
    } catch (loadError) {
      setError(errorMessage(loadError))
    }
  }

  async function saveEntry(path: string, body: ApiObject) {
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) })
      onDataChanged?.()
      const result = await api('/api/health_profile')
      setError('')
      setData(result)
      setForm((current) => {
        if (!current) return current
        const next = { ...current }
        if (path === '/api/health-metrics') next.weight_kg = result.profile?.weight_kg ?? current.weight_kg
        if (path === '/api/activity-logs') {
          for (const name of ['endurance_run_minutes', 'endurance_walk_minutes', 'strength_pushups', 'strength_squats']) {
            if (body[name] != null) next[name] = result.profile?.[name] ?? body[name]
          }
        }
        return next
      })
      setSavedForm((current) => {
        if (!current) return current
        const next = { ...current }
        if (path === '/api/health-metrics') next.weight_kg = result.profile?.weight_kg ?? current.weight_kg
        if (path === '/api/activity-logs') {
          for (const name of ['endurance_run_minutes', 'endurance_walk_minutes', 'strength_pushups', 'strength_squats']) {
            if (body[name] != null) next[name] = result.profile?.[name] ?? body[name]
          }
        }
        return next
      })
      setModal('')
      setToast('Entry saved')
      window.setTimeout(() => setToast(''), 2400)
    } catch (saveError) {
      setError(errorMessage(saveError))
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
    if (!form) return
    setNutritionTargets(null)
    const weightGoal = form.enabled.weight_loss ? form.targets.weight_kg : null
    const request = {
      age: form.age || null,
      gender: form.gender || null,
      height_cm: form.height_cm || null,
      weight_kg: form.weight_kg || null,
      activity_level: form.activity_level || null,
      weight_goal_kg: weightGoal || null,
    }
    const timer = window.setTimeout(() => {
      api('/api/nutrition-targets/recommendations', { method: 'POST', body: JSON.stringify(request) })
        .then(setNutritionTargets)
        .catch(() => setNutritionTargets(null))
    }, 180)
    return () => window.clearTimeout(timer)
  }, [form?.age, form?.gender, form?.height_cm, form?.weight_kg, form?.activity_level, form?.enabled.weight_loss, form?.targets.weight_kg])
  useEffect(() => {
    if (!profileSection || !form || scrolledSection === profileSection) return
    window.setTimeout(() => document.getElementById(profileSection)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
    setScrolledSection(profileSection)
  }, [profileSection, form, scrolledSection])

  function change(name: string, value: unknown) {
    setForm((current) => ({ ...current!, [name]: value }))
    setMessage('')
  }

  function changeTarget(name: string, value: number | string) {
    setForm((current) => ({ ...current!, targets: { ...current!.targets, [name]: value } }))
    setMessage('')
  }

  function toggleGoal(name: string) {
    setForm((current) => ({ ...current!, enabled: { ...current!.enabled, [name]: !current!.enabled[name] } }))
    setMessage('')
  }

  function toggleChip(field: string, value: string) {
    const values = safeList(form?.[field])
    change(field, values.includes(value) ? values.filter((item: string) => item !== value) : [...values, value])
  }

  function addChip(field: string) {
    const value = String(customChip[field] || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!value) return
    change(field, [...new Set([...safeList(form?.[field]), value])])
    setCustomChip((current) => ({ ...current, [field]: '' }))
  }

  function profilePayload(): ApiObject {
    const payload = { ...form }
    delete payload.targets
    delete payload.enabled
    payload.unit_preference = unit
    for (const name of ['age', 'height_cm', 'weight_kg', 'initial_weight_kg', 'avg_sleep_hours', 'water_goal_glasses', 'outdoor_walking_minutes', 'meditation_minutes', 'weekly_activity_sessions', 'initial_weekly_activity_sessions', 'endurance_run_minutes', 'endurance_walk_minutes', 'strength_pushups', 'strength_squats', 'initial_endurance_run_minutes', 'initial_endurance_walk_minutes', 'initial_strength_pushups', 'initial_strength_squats', 'calorie_target', 'meals_per_day', 'snacks_per_day']) {
      payload[name] = payload[name] === '' ? null : Number(payload[name])
    }
    payload.macronutrient_targets = Object.fromEntries(['protein', 'carbs', 'fats'].map((name) => [name, payload.macronutrient_targets[name] === '' ? null : Number(payload.macronutrient_targets[name])]))
    for (const name of ['occupation_type', 'activity_level', 'avg_session_length', 'fitness_level', 'preferred_environment', 'preferred_time_of_day']) {
      if (!payload[name]) payload[name] = null
    }
    payload.outdoor_walking_minutes = payload.outdoor_walking_minutes ?? null
    return payload
  }

  function goalPayload(): ApiObject[] {
    const all = (data!.goals || []) as ApiObject[]
    const definitions = [
      ['weight_loss', 'weight_kg'], ['muscle_gain', 'strength_pushups'], ['muscle_gain', 'strength_squats'],
      ['endurance', 'endurance_run_minutes'], ['endurance', 'endurance_walk_minutes'],
      ['activity_level', 'weekly_activity_sessions'], ['activity_level', 'weekly_activity_minutes'],
      ['habits', 'sleep_hours'], ['habits', 'water_glasses'], ['habits', 'outdoor_minutes'], ['habits', 'meditation_minutes'],
    ]
    return definitions.map(([topic, metric]) => {
      const existing = all.find((goal) => goal.topic === topic && (goal.component_key || goal.metric) === metric)
      const enabled = form!.enabled[topic]
      const initialValues: Record<string, number> = {
        weight_kg: Number(form!.initial_weight_kg || form!.weight_kg || 0),
        strength_pushups: Number(form!.initial_strength_pushups || 0), strength_squats: Number(form!.initial_strength_squats || 0),
        endurance_run_minutes: Number(form!.initial_endurance_run_minutes || 0), endurance_walk_minutes: Number(form!.initial_endurance_walk_minutes || 0),
        weekly_activity_sessions: 0, weekly_activity_minutes: 0, sleep_hours: 0, water_glasses: 0, outdoor_minutes: 0, meditation_minutes: 0,
      }
      const initial = initialValues[metric] ?? 0
      return {
        topic, goal_key: topic, metric, component_key: metric,
        direction: metric === 'weight_kg' ? 'decrease' : 'increase',
        start_value: ['weight_kg', 'strength_pushups', 'strength_squats', 'endurance_run_minutes', 'endurance_walk_minutes'].includes(metric) ? initial : existing ? Number(existing.start_value) : initial,
        target_value: Number(form!.targets[metric]), enabled,
      }
    })
  }

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api('/api/health_profile', { method: 'PUT', body: JSON.stringify({ profile: profilePayload(), goals: goalPayload() }) })
      onDataChanged?.()
      await loadProfile()
      setMessage('Profile saved')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(false)
    }
  }

  function discard() {
    setForm(JSON.parse(JSON.stringify(savedForm)))
    setUnit(savedUnit)
    setMessage('Changes discarded')
    setError('')
  }

  if (!form || !data) return <><header className="topbar"><button className="icon-btn" onClick={() => onNavigate?.('dashboard')} aria-label="Back to dashboard">←</button><div className="topbar-title">Health Profile</div></header><main className="view"><div className="empty">{error || 'Loading your health profile…'}</div></main></>

  const details: ApiObject = data.wellness_details || {}
  const profile: ApiObject = data.profile || {}
  interface FieldOptions { required?: boolean; choices?: string[]; step?: number; min?: number; max?: number; unitKind?: 'weight' | 'height' }
  const field = (label: string, name: string, options: FieldOptions = {}) => <div className="pf-field"><label>{label}{options.required && <span aria-hidden="true" style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>}</label>{options.choices ? <select required={options.required} value={form[name] ?? ''} onChange={(event) => change(name, event.target.value)}><option value="">— Select —</option>{options.choices.map((value) => <option key={value} value={value}>{optionLabels[value] || value.replace(/_/g, ' ')}</option>)}</select> : <input required={options.required} type="number" lang="en-US" step={options.step || 1} min={options.min ?? 0} max={options.max} value={displayValue(form[name], unit, options.unitKind)} onChange={(event) => {
    let value: number | '' = event.target.value === '' ? '' : Number(event.target.value)
    if (value !== '' && options.unitKind === 'weight' && unit === 'imperial') value /= 2.20462
    if (value !== '' && options.unitKind === 'height' && unit === 'imperial') value *= 2.54
    change(name, value === '' ? '' : Number(value.toFixed(1)))
  }} />}</div>
  const updatedAt = profile.updated_at ? new Date(profile.updated_at).toISOString() : 'Not updated yet'
  const timezoneMatches = timezoneOptions.filter((zone) => zone.toLowerCase().includes(timezoneSearch.trim().toLowerCase()) || zone.replace(/_/g, ' ').toLowerCase().includes(timezoneSearch.trim().toLowerCase())).slice(0, 8)
  const sectionHead = (title: string, description: string, timestamp = profile.updated_at as string | undefined) => <div className="profile-section-head" style={{ alignItems: 'flex-end' }}><div><div className="profile-section-title"><span className="topic-dot" />{title}</div>{description && <div className="profile-section-desc">{description}</div>}</div><span className="muted" style={{ alignSelf: 'flex-end', paddingBottom: 2, fontSize: 11, fontWeight: 400, lineHeight: 1.3, textAlign: 'right', whiteSpace: 'nowrap' }}>{timestamp ? `Last updated ${new Date(timestamp).toISOString()}` : `Last updated ${updatedAt}`}</span></div>
  const chips = (fieldName: string) => <><div className="chip-grid" data-topic={fieldName === 'exercise_types' ? 'activity' : ['dietary_preferences', 'dietary_restrictions'].includes(fieldName) ? 'nutrition' : 'lifestyle'}>{[...new Set([...(chipOptions[fieldName] || ['cardio', 'strength', 'flexibility', 'sports']), ...safeList(form[fieldName])])].map((value) => <label className="chip" key={value}><input type="checkbox" checked={safeList(form[fieldName]).includes(value)} onChange={() => toggleChip(fieldName, value)} /><span>{value.replace(/_/g, ' ')}</span></label>)}</div>{fieldName !== 'exercise_types' && <div className="chip-add-row"><input type="text" className="chip-add-input" placeholder="Add custom…" value={customChip[fieldName] || ''} onChange={(event) => setCustomChip((current) => ({ ...current, [fieldName]: event.target.value }))} /><button type="button" className="btn btn-ghost btn-xs" onClick={() => addChip(fieldName)}>+ Add</button></div>}</>
  const catalogChipField = (fieldName: string, label: string, catalogType: 'cuisine' | 'ingredient') => {
    const selected = safeList(form[fieldName])
    const query = catalogSearch[catalogType]
    const popular = catalogPopular[catalogType] || []
    const options = catalogOptions[catalogType] || []
    const matches = options.filter((option) => !selected.includes(option.value))
    const displayedValues = [...new Set([...popular.map((option) => option.value), ...selected])]

    return (
      <div className="pf-field span-2 catalog-field">
        <label htmlFor={'profile-catalog-' + fieldName}>{label}</label>
        <div className="chip-grid" data-topic="nutrition">
          {displayedValues.map((value) => {
            const option = popular.find((item) => item.value === value)
            return <label className="chip" key={value}>
              <input type="checkbox" checked={selected.includes(value)} onChange={() => toggleChip(fieldName, value)} />
              <span>{option?.label || value.replace(/_/g, ' ')}</span>
            </label>
          })}
        </div>
        {catalogPopularStatus === 'loading' && <p className="card-sub" role="status">Loading catalog choices…</p>}
        {catalogPopularStatus === 'error' && <p className="card-sub" role="status">Catalog choices could not be loaded. Search the catalog below.</p>}
        <div className="catalog-search-wrap">
          <input
            id={'profile-catalog-' + fieldName}
            type="text"
            className="catalog-search-input"
            value={query}
            placeholder={catalogType === 'cuisine' ? 'Search cuisines in the recipe catalog' : 'Search ingredients in the catalog'}
            onChange={(event) => setCatalogSearch((current) => ({ ...current, [catalogType]: event.target.value }))}
            onBlur={(event) => {
              const field = event.currentTarget.closest('.catalog-field')
              if (event.relatedTarget && field?.contains(event.relatedTarget as Node)) return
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
                      toggleChip(fieldName, option.value)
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
  const goalCard = (name: string, title: string, rows: ReactNode) => <div className="goal-form-card" data-goal={name}><div className="goal-form-head"><div className="goal-form-title">{title}</div><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400, margin: 0, cursor: 'pointer' }}><input type="checkbox" checked={!!form.enabled[name]} onChange={() => toggleGoal(name)} style={{ width: 'auto' }} /><span>Enable goal</span></label></div>{form.enabled[name] && <div className="goal-inputs" style={{ display: 'grid' }}>{rows}</div>}</div>

  return <>
    <header className="topbar"><button className="icon-btn" aria-label="Toggle menu" onClick={() => onNavigate?.('dashboard')}>←</button><div className="topbar-title">Health Profile</div><div className="topbar-actions"><div className="add-menu"><button className="btn btn-primary btn-sm add-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="add-plus">+</span><span className="add-label">Add entry</span><span className="add-caret">▾</span></button>{menuOpen && <div className="add-menu-panel"><button className="add-menu-item" onClick={() => { setModal('weight'); setMenuOpen(false) }}><span className="add-ico" data-topic="bmi">⚖️</span><span><span className="add-title">Log weight</span><span className="add-sub">Track a measurement</span></span></button><button className="add-menu-item" onClick={() => { setModal('activity'); setMenuOpen(false) }}><span className="add-ico" data-topic="activity">🏃</span><span><span className="add-title">Log activity</span><span className="add-sub">Session, strength &amp; endurance</span></span></button><button className="add-menu-item" onClick={() => { setModal('lifestyle'); setMenuOpen(false) }}><span className="add-ico" data-topic="lifestyle">💧</span><span><span className="add-title">Log lifestyle habit</span><span className="add-sub">Sleep, water, meditation…</span></span></button></div>}</div></div></header>
    <main className="view">
      <div className="flex between center mb-16 wrap gap-12"><p className="muted" style={{ margin: 0 }}>Your health profile powers AI insights and goal tracking. <span style={{ color: 'var(--danger)' }}>*</span> Required</p><div className="unit-toggle"><button className={unit === 'metric' ? 'active' : ''} onClick={() => setUnit('metric')}>Metric</button><button className={unit === 'imperial' ? 'active' : ''} onClick={() => setUnit('imperial')}>Imperial</button></div></div>
      {error && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{error}</div></div>}
      {message && <div className="info-box">{message}</div>}
      <div className="profile-section" data-topic="general">{sectionHead('Basic demographics', '')}<div className="profile-form-grid">{field('Age', 'age', { min: 13, max: 120, required: true })}{field('Gender', 'gender', { choices: ['female', 'male', 'other', 'prefer_not_to_say'], required: true })}</div></div>
      <div className="profile-section" data-topic="bmi">{sectionHead('Physical metrics', '', data.latest_metric?.recorded_at || profile.updated_at)}<div className="profile-form-grid">{field(`Height (${unit === 'metric' ? 'cm' : 'in'})`, 'height_cm', { min: 0.1, step: 0.1, unitKind: 'height', required: true })}{field(`Current weight (${unit === 'metric' ? 'kg' : 'lbs'})`, 'weight_kg', { min: 0.1, step: 0.1, unitKind: 'weight', required: true })}</div></div>
      <div className="profile-section" data-topic="lifestyle">{sectionHead('Lifestyle indicators', '', details.habits?.map((habit: ApiObject) => habit.last_logged_at).filter(Boolean).sort().slice(-1)[0] || profile.updated_at)}<div className="profile-form-grid">{field('Occupation type', 'occupation_type', { choices: ['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'] })}{field('Activity level', 'activity_level', { choices: ['sedentary', 'light', 'moderate', 'active', 'very_active'] })}{habitSpecs.map(([name, icon, label, unitLabel]) => { const habit = details.habits?.find((item: ApiObject) => item.metric === name); const avg = habit?.entries ? Number(habit.current).toFixed(1) : 'No logs yet'; return <div className="pf-field" key={name}><label>{icon} {label}</label><output style={{ display: 'block', padding: '11px 14px', border: '1px solid var(--border)', borderRadius: 'var(--radius-xs)', background: 'var(--surface-2)', color: 'var(--text)' }}>{avg}{habit?.entries ? ` ${unitLabel}` : ''}</output><div className="profile-section-desc">{habit?.entries ? `${habit.entries} logged value${habit.entries === 1 ? '' : 's'}` : 'Log this habit to see its average'}</div></div> })}</div></div>
      <div className="profile-section" data-topic="nutrition">{sectionHead('Food preferences', '')}<div className="profile-form-grid"><div className="pf-field span-2"><label>Dietary preferences</label>{chips('dietary_preferences')}</div>{catalogChipField('cuisine_preferences', 'Cuisine preferences', 'cuisine')}{catalogChipField('disliked_ingredients', 'Ingredients to avoid', 'ingredient')}</div></div>
      <div className="profile-section" data-topic="nutrition">{sectionHead('Restrictions', 'Select known allergies and intolerances; only saved selections are used.')}<div className="profile-form-grid"><div className="pf-field span-2"><label>Allergies and intolerances</label>{chips('dietary_restrictions')}</div></div></div>
      <div id="nutrition-targets" className="profile-section" data-topic="nutrition">{sectionHead('Daily nutrition targets', 'Recommended values use your profile and activity; macros use a 30/40/30 split.')}<div className="nutrition-target-group"><h4 className="nutrition-group-title">Calories and macronutrients</h4><div className="profile-form-grid"><div className="pf-field"><label>Calories (kcal)</label><input type="number" min="0" max="10000" placeholder={nutritionTargets?.calorie_target == null ? undefined : String(nutritionTargets.calorie_target)} value={form.calorie_target} onChange={(event) => change('calorie_target', event.target.value === '' ? '' : Number(event.target.value))} /></div>{[['protein', 'Protein (g)'], ['carbs', 'Carbohydrates (g)'], ['fats', 'Fat (g)']].map(([key, label]) => <div className="pf-field" key={key}><label>{label}</label><input type="number" min="0" max="10000" placeholder={nutritionTargets?.macronutrient_targets?.[key] == null ? undefined : String(nutritionTargets.macronutrient_targets[key])} value={form.macronutrient_targets[key] ?? ''} onChange={(event) => change('macronutrient_targets', { ...form.macronutrient_targets, [key]: event.target.value === '' ? '' : Number(event.target.value) })} /></div>)}</div></div></div>
      <div className="profile-section" data-topic="nutrition">{sectionHead('Meal schedule', '')}
        <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Meals and snacks per day</h4><div className="profile-form-grid">
          <div className="pf-field"><label htmlFor="profile-meals-per-day">Meals per day</label><select id="profile-meals-per-day" value={form.meals_per_day} onChange={(event) => change('meals_per_day', event.target.value === '' ? '' : Number(event.target.value))}><option value="">— Select —</option>{[2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="pf-field"><label htmlFor="profile-snacks-per-day">Snacks per day</label><select id="profile-snacks-per-day" value={form.snacks_per_day} onChange={(event) => change('snacks_per_day', event.target.value === '' ? '' : Number(event.target.value))}><option value="">— Select —</option>{[0, 1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="pf-field timezone-search-field"><label htmlFor="profile-timezone">Time zone</label><div className="timezone-search-wrap">
            <input id="profile-timezone" type="text" value={timezoneSearch} placeholder="Search by city or region" onFocus={() => setTimezoneSearchOpen(true)} onChange={(event) => { setTimezoneSearch(event.target.value); setTimezoneSearchOpen(true) }} onBlur={(event) => { const field = event.currentTarget.closest('.timezone-search-wrap'); if (event.relatedTarget && field?.contains(event.relatedTarget as Node)) return; window.setTimeout(() => { setTimezoneSearchOpen(false); if (!timezoneOptions.some((zone) => zone.toLowerCase() === timezoneSearch.trim().toLowerCase() || zone.replace(/_/g, ' ').toLowerCase() === timezoneSearch.trim().toLowerCase())) setTimezoneSearch(form.timezone || '') }, 100) }} />
            {timezoneSearchOpen && <div className="catalog-suggestions" role="listbox">{timezoneSearch.trim() ? timezoneMatches.length ? timezoneMatches.map((zone) => <button type="button" role="option" key={zone} onMouseDown={(event) => event.preventDefault()} onClick={() => { change('timezone', zone); setTimezoneSearch(zone); setTimezoneSearchOpen(false) }}>{zone.replace(/_/g, ' ')}</button>) : <span>No matching time zones</span> : <span>Type a city or region to search</span>}<button type="button" role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => { change('timezone', ''); setTimezoneSearch(''); setTimezoneSearchOpen(false) }}>Clear time zone</button></div>}
          </div></div>
        </div></div>
        <div className="nutrition-panel-section"><h4 className="nutrition-panel-subtitle">Preferred meal times</h4><div className="profile-form-grid">
          {mealTimeFields.map(([key, label]) => <div className="pf-field" key={key}><label htmlFor={'profile-time-' + key}>{label}</label><input id={'profile-time-' + key} type="text" inputMode="numeric" maxLength={5} pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder={nutritionTargets?.preferred_meal_times?.[key] || ''} value={String(form.preferred_meal_times[key] || '').slice(0, 5)} onChange={(event) => change('preferred_meal_times', { ...form.preferred_meal_times, [key]: event.target.value || null })} /></div>)}
        </div></div>
      </div>
      <div className="profile-section" data-topic="lifestyle">{sectionHead('Health limitations', '')}<div className="profile-form-grid"><div className="pf-field span-2">{chips('health_limitations')}</div></div></div>
      <div className="profile-section" data-topic="activity">{sectionHead('Initial fitness assessment', 'Baseline fitness helps calibrate recommendations.') }<div className="profile-form-grid">{field('Weekly activity sessions (0-7)', 'weekly_activity_sessions', { max: 7 })}{field('Average session duration', 'avg_session_length', { choices: ['15_30', '30_60', '60_plus'] })}{field('Fitness level', 'fitness_level', { choices: ['beginner', 'intermediate', 'advanced'] })}{field('Preferred environment', 'preferred_environment', { choices: ['home', 'gym', 'outdoors', 'mixed'] })}{field('Time of day preference', 'preferred_time_of_day', { choices: ['morning', 'afternoon', 'evening', 'flexible'] })}<div className="pf-field"><label>Exercise types</label>{chips('exercise_types')}</div>{field('Continuous run (min)', 'endurance_run_minutes', { required: true })}{field('Continuous walk (min)', 'endurance_walk_minutes', { required: true })}{field('Push-ups in a row', 'strength_pushups', { required: true })}{field('Squats in a row', 'strength_squats', { required: true })}</div></div>
      <div className="profile-section" id="fitness-goals" data-topic="goals">{sectionHead('Fitness goals', '')}<div>
        {goalCard('weight_loss', '⚖️ Weight loss', <div className="field"><label>Target weight ({unit === 'metric' ? 'kg' : 'lbs'})</label><input type="number" step="0.1" value={displayValue(form.targets.weight_kg, unit, 'weight')} onChange={(event) => { const value = event.target.value === '' ? '' : Number(event.target.value); changeTarget('weight_kg', value === '' ? '' : unit === 'imperial' ? value / 2.20462 : value) }} /></div>)}
        {goalCard('muscle_gain', '💪 Muscle gain', <div className="profile-form-grid">{[['Target push-ups', 'strength_pushups'], ['Target squats', 'strength_squats']].map(([label, name]) => <div className="field" key={name}><label>{label}</label><input type="number" min="0" value={form.targets[name]} onChange={(event) => changeTarget(name, event.target.value === '' ? '' : Number(event.target.value))} /></div>)}</div>)}
        {goalCard('endurance', '🏃 Endurance', <div className="profile-form-grid">{[['Target continuous run (minutes)', 'endurance_run_minutes'], ['Target continuous walk (minutes)', 'endurance_walk_minutes']].map(([label, name]) => <div className="field" key={name}><label>{label}</label><input type="number" min="0" value={form.targets[name]} onChange={(event) => changeTarget(name, event.target.value === '' ? '' : Number(event.target.value))} /></div>)}</div>)}
        {goalCard('activity_level', '📅 Activity level', <div className="profile-form-grid"><div className="field"><label>Target weekly activity sessions</label><input type="number" min="0" max="7" value={form.targets.weekly_activity_sessions} onChange={(event) => changeTarget('weekly_activity_sessions', Number(event.target.value))} /></div><div className="field"><label>Target weekly duration (minutes)</label><input type="number" min="0" value={form.targets.weekly_activity_minutes} onChange={(event) => changeTarget('weekly_activity_minutes', Number(event.target.value))} /></div></div>)}
        {goalCard('habits', '💧 Habits', <div className="profile-form-grid">{habitSpecs.map(([name, , label, unitLabel]) => <div className="field" key={name}><label>{label} target ({unitLabel})</label><input type="number" min="0" step={name === 'sleep_hours' ? 0.1 : 1} value={form.targets[name]} onChange={(event) => changeTarget(name, event.target.value === '' ? '' : Number(event.target.value))} /></div>)}</div>)}
      </div></div>
      <div className="profile-section" data-topic="general">{sectionHead('How your wellness score is calculated', 'Each factor weighs 20%; missing nutrition data scores 0.')}<div className="breakdown-grid">
        {(details.component_breakdown || []).map((component: ApiObject) => <div className="breakdown-card" data-topic={component.key === 'habits' ? 'lifestyle' : component.key === 'progress' ? 'goals' : component.key} key={component.key}><div className="breakdown-card-head"><div className="breakdown-card-title"><span className="topic-dot" />{component.label}</div><span className="breakdown-card-weight">{Math.round(component.weight * 100)}% weight</span></div><div className="breakdown-score">{component.score}<span> / 100</span></div><div className="breakdown-score-sub">+{Number(component.contribution).toFixed(1)} points</div><div className="breakdown-details"><strong>Inputs &amp; result</strong><ul>{component.inputs.map((input: string, index: number) => <li key={`${component.key}-${index}`}>{input}</li>)}</ul><div className="breakdown-formula">{component.calculation}</div></div></div>)}
      </div><div className="info-box" style={{ marginTop: 16 }}><strong>Final wellness score = </strong><code>{details.final_calculation || `${details.wellness_score ?? 0} points`}</code></div></div>
      <div className="save-bar"><span className="save-status">{hasChanges ? 'Unsaved changes' : 'All changes saved'}</span><button className="btn btn-ghost" onClick={discard} disabled={!hasChanges || busy}>Discard</button><button className="btn btn-primary" onClick={save} disabled={!hasChanges || busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </main>
    <ActivityLogModal open={modal === 'activity'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/activity-logs', body)} />
    <WeightLogModal key={`weight-${modal}`} open={modal === 'weight'} unit={unit} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/health-metrics', body)} />
    <LifestyleLogModal open={modal === 'lifestyle'} onClose={() => setModal('')} onSave={(body) => saveEntry('/api/habit-logs', body)} />
    {toast && <div className="toast">{toast}</div>}
  </>
}

export default HealthProfile
