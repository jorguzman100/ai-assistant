// Search the saved recipe catalog and record a meal with a profile-timezone timestamp
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../types'
import type { ApiObject, SaveLog } from '../types'

type RecipeOption = { id: string; title: string; cuisine: string | null; meal_type: string | null }

// Format and read date fields in the timezone saved in the user's profile
function timeParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const value = (name: string) => parts.find((part) => part.type === name)?.value || ''
  return { year: Number(value('year')), month: Number(value('month')), day: Number(value('day')), hour: Number(value('hour')), minute: Number(value('minute')) }
}

function dateTimeValue(date: Date, timezone: string) {
  try {
    const value = timeParts(date, timezone)
    return `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}T${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`
  } catch {
    return date.toISOString().slice(0, 16)
  }
}

// Convert the profile-timezone entry into the ISO timestamp stored by the API
function isoValue(value: string, timezone: string) {
  const [date, time] = value.split('T')
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute)
  try {
    const shown = timeParts(new Date(localAsUtc), timezone || 'UTC')
    const shownAsUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute)
    return new Date(localAsUtc - (shownAsUtc - localAsUtc)).toISOString()
  } catch {
    return new Date(localAsUtc).toISOString()
  }
}

export default function NutritionLogModal({ open, timezone, onClose, onSave }: { open: boolean; timezone?: string; onClose: () => void; onSave: SaveLog }) {
  const [query, setQuery] = useState('')
  const [recipes, setRecipes] = useState<RecipeOption[]>([])
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeOption | null>(null)
  const [mealType, setMealType] = useState('breakfast')
  const [servings, setServings] = useState('1')
  const [loggedAt, setLoggedAt] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setQuery('')
    setRecipes([])
    setSelectedRecipe(null)
    setMealType('breakfast')
    setServings('1')
    setLoggedAt(dateTimeValue(new Date(), timezone || 'UTC'))
    setError('')
  }, [open, timezone])

  if (!open) return null

  // Search real catalog rows before the user chooses a meal to log
  async function searchRecipes(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (query.trim().length < 2) {
      setError('Enter at least two letters to search the recipe catalog.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await api<{ recipes: RecipeOption[] }>(`/api/nutrition/recipe-options?q=${encodeURIComponent(query.trim())}`)
      setRecipes(result.recipes || [])
      if (!result.recipes?.length) setError('No matching recipes were found in the catalog.')
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  // Send the selected recipe and servings so the backend can recalculate nutrition
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedRecipe) {
      setError('Choose a recipe from the catalog first.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave({ recipe_id: selectedRecipe.id, meal_type: mealType, servings: Number(servings), logged_at: isoValue(loggedAt, timezone || 'UTC') } as ApiObject)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div className="modal nutrition-log-modal" role="dialog" aria-modal="true" aria-labelledby="nutrition-log-title">
    <div className="modal-header"><div className="modal-title" data-topic="nutrition"><span className="topic-dot" /><span id="nutrition-log-title">Log a meal</span></div><button className="icon-btn" type="button" onClick={onClose} aria-label="Close">✕</button></div>
    <form className="modal-body" onSubmit={submit}>
      <div className="nutrition-log-selected"><strong>{selectedRecipe?.title || 'Choose a saved recipe'}</strong><span>{selectedRecipe ? [selectedRecipe.cuisine, selectedRecipe.meal_type].filter(Boolean).join(' · ') : 'Nutrition is calculated from the recipe ingredients in your catalog.'}</span></div>
      <div className="field"><label htmlFor="nutrition-recipe-search">Recipe catalog</label><div className="nutrition-recipe-search"><input id="nutrition-recipe-search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); searchRecipes() } }} placeholder="Search by recipe or ingredient" /><button className="btn btn-ghost" type="button" onClick={() => searchRecipes()} disabled={loading}>{loading ? 'Searching…' : 'Search'}</button></div></div>
      {recipes.length > 0 && <div className="nutrition-recipe-options" role="listbox" aria-label="Recipe results">{recipes.map((recipe) => <button type="button" role="option" aria-selected={selectedRecipe?.id === recipe.id} className={`nutrition-recipe-option${selectedRecipe?.id === recipe.id ? ' selected' : ''}`} key={recipe.id} onClick={() => { setSelectedRecipe(recipe); setError('') }}><strong>{recipe.title}</strong><span>{[recipe.cuisine, recipe.meal_type].filter(Boolean).join(' · ')}</span></button>)}</div>}
      <div className="nutrition-log-fields">
        <div className="field"><label htmlFor="nutrition-meal-type">Meal type</label><select id="nutrition-meal-type" value={mealType} onChange={(event) => setMealType(event.target.value)}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option></select></div>
        <div className="field"><label htmlFor="nutrition-servings">Servings</label><input id="nutrition-servings" type="number" min="0.1" max="10" step="0.1" value={servings} onChange={(event) => setServings(event.target.value)} required /></div>
      </div>
      <div className="field"><label htmlFor="nutrition-logged-at">Date and time</label><input id="nutrition-logged-at" type="datetime-local" value={loggedAt} onChange={(event) => setLoggedAt(event.target.value)} required /><span className="hint">{timezone ? `Time zone: ${timezone.replace(/_/g, ' ')}` : 'Time zone: UTC'}</span></div>
      {error && <div className="meal-plan-message meal-plan-error" role="alert">{error}</div>}
      <div className="modal-footer"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={saving || !selectedRecipe}>{saving ? 'Saving…' : 'Save meal'}</button></div>
    </form>
  </div></div>
}
