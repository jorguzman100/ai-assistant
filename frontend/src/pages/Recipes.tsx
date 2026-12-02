// Search the stored recipe catalog and show its database-backed details
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../lib/api'
import type { ApiObject } from '../types'
import RecipeImage from '../components/RecipeImage'
import AiAttribution from '../components/AiAttribution'

const dietaryOptions = ['vegetarian', 'vegan', 'pescatarian', 'keto', 'mediterranean', 'flexitarian', 'paleo', 'low-carb', 'high-protein', 'dash', 'low-fodmap', 'gluten-free', 'dairy-free', 'plant-based', 'whole30']
const allergyOptions = ['milk', 'lactose', 'eggs', 'peanuts', 'tree nuts', 'wheat', 'soy', 'fish', 'shellfish', 'sesame', 'mustard']
const micronutrients = [
  { key: 'iron', label: 'Iron', unit: 'mg' },
  { key: 'vitamin_d', label: 'Vitamin D', unit: 'µg' },
  { key: 'vitamin_b12', label: 'Vitamin B12', unit: 'µg' },
  { key: 'calcium', label: 'Calcium', unit: 'mg' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg' },
  { key: 'potassium', label: 'Potassium', unit: 'mg' },
  { key: 'omega_3', label: 'Omega-3', unit: 'g' },
  { key: 'vitamin_c', label: 'Vitamin C', unit: 'mg' },
]
const micronutrientColors = ['var(--t-nutrition)', 'var(--primary)', '#60a5fa', '#f59e0b', '#a78bfa', '#fb7185', '#34d399', '#f97316']

type IngredientOption = { id: string; label: string; value: string }
type CuisineOption = { label: string; value: string }
type RecipeResult = {
  id: string
  title: string
  cuisine: string | null
  meal_type: string | null
  summary: string | null
  total_minutes: number | null
  difficulty: string | null
  dietary_tags: string[]
  image_url: string | null
  allergen_data_unknown: boolean
  per_serving: Record<string, number> | null
  community: { average_rating: number | null; review_count: number; is_verified: boolean }
}

export default function Recipes() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [dietaryTags, setDietaryTags] = useState<string[]>([])
  const [allergens, setAllergens] = useState<string[]>([])
  const [includeIngredient, setIncludeIngredient] = useState<IngredientOption | null>(null)
  const [excludedIngredients, setExcludedIngredients] = useState<IngredientOption[]>([])
  const [ingredientSearch, setIngredientSearch] = useState({ include: '', exclude: '' })
  const [ingredientOptions, setIngredientOptions] = useState<{ include: IngredientOption[]; exclude: IngredientOption[] }>({ include: [], exclude: [] })
  const [numericFilters, setNumericFilters] = useState<Record<string, string>>({})
  const [maxMinutes, setMaxMinutes] = useState('')
  const [micronutrient, setMicronutrient] = useState('')
  const [micronutrientMin, setMicronutrientMin] = useState('')
  const [recipes, setRecipes] = useState<RecipeResult[]>([])
  const [totalEligible, setTotalEligible] = useState(0)
  const [searchStatus, setSearchStatus] = useState('idle')
  const [searchError, setSearchError] = useState('')
  const [selectedRecipe, setSelectedRecipe] = useState<ApiObject | null>(null)
  const [detailStatus, setDetailStatus] = useState('idle')
  const [detailError, setDetailError] = useState('')
  const [detailOpen, setDetailOpen] = useState(false)
  const [cuisineSearch, setCuisineSearch] = useState('')
  const [cuisineOptions, setCuisineOptions] = useState<CuisineOption[]>([])
  const [selectedCuisine, setSelectedCuisine] = useState<CuisineOption | null>(null)
  const [availableSearch, setAvailableSearch] = useState('')
  const [availableOptions, setAvailableOptions] = useState<IngredientOption[]>([])
  const [availableIngredients, setAvailableIngredients] = useState<IngredientOption[]>([])
  const [generationRequest, setGenerationRequest] = useState('')
  const [generationMeal, setGenerationMeal] = useState('dinner')
  const [generationServings, setGenerationServings] = useState('2')
  const [generationTags, setGenerationTags] = useState<string[]>([])
  const [generationStatus, setGenerationStatus] = useState('idle')
  const [generationError, setGenerationError] = useState('')
  const [servingsInput, setServingsInput] = useState('2')
  const [portionStatus, setPortionStatus] = useState('idle')
  const [portionError, setPortionError] = useState('')
  const [variationStatus, setVariationStatus] = useState('idle')
  const [variationError, setVariationError] = useState('')
  const [substitutionIngredient, setSubstitutionIngredient] = useState('')
  const [substitutionPreference, setSubstitutionPreference] = useState('')
  const [substitutionStatus, setSubstitutionStatus] = useState('idle')
  const [substitutionError, setSubstitutionError] = useState('')
  const [reviewRating, setReviewRating] = useState('')
  const [reviewText, setReviewText] = useState('')
  const [reviewStatus, setReviewStatus] = useState('idle')
  const [reviewError, setReviewError] = useState('')
  const [aiReviewStatus, setAiReviewStatus] = useState('idle')
  const [aiReviewError, setAiReviewError] = useState('')
  const recipeGenerationInFlight = useRef(false)
  const activeFilterCount = dietaryTags.length + allergens.length + Number(Boolean(includeIngredient)) + excludedIngredients.length
    + Object.values(numericFilters).filter(Boolean).length + Number(Boolean(maxMinutes)) + Number(Boolean(micronutrient))

  // Search ingredient names already stored in the catalog while the user types
  useEffect(() => {
    let cancelled = false
    const timers = (['include', 'exclude'] as const).map((kind) => {
      const text = ingredientSearch[kind].trim()
      if (!text) {
        setIngredientOptions((current) => ({ ...current, [kind]: [] }))
        return null
      }
      return window.setTimeout(() => {
        api(`/api/nutrition-preferences/options?field=ingredient&q=${encodeURIComponent(text)}`)
          .then((result) => {
            if (!cancelled) setIngredientOptions((current) => ({ ...current, [kind]: result.options || [] }))
          })
          .catch(() => {
            if (!cancelled) setIngredientOptions((current) => ({ ...current, [kind]: [] }))
          })
      }, 180)
    }).filter((timer): timer is number => timer !== null)
    return () => { cancelled = true; timers.forEach(window.clearTimeout) }
  }, [ingredientSearch.include, ingredientSearch.exclude])

  // Find cuisines and available ingredients that already exist in PostgreSQL
  useEffect(() => {
    let cancelled = false
    const text = cuisineSearch.trim()
    if (!text) {
      setCuisineOptions([])
      return () => { cancelled = true }
    }
    const timer = window.setTimeout(() => {
      api(`/api/nutrition-preferences/options?field=cuisine&q=${encodeURIComponent(text)}`)
        .then((result) => { if (!cancelled) setCuisineOptions(result.options || []) })
        .catch(() => { if (!cancelled) setCuisineOptions([]) })
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [cuisineSearch])

  useEffect(() => {
    let cancelled = false
    const text = availableSearch.trim()
    if (!text) {
      setAvailableOptions([])
      return () => { cancelled = true }
    }
    const timer = window.setTimeout(() => {
      api(`/api/nutrition-preferences/options?field=ingredient&q=${encodeURIComponent(text)}`)
        .then((result) => { if (!cancelled) setAvailableOptions(result.options || []) })
        .catch(() => { if (!cancelled) setAvailableOptions([]) })
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [availableSearch])

  useEffect(() => {
    if (!detailOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setDetailOpen(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape) }
  }, [detailOpen])

  useEffect(() => {
    const closeDrawerAfterNavigation = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('#sidebar .nav-item')) setSidebarOpen(false)
    }
    document.addEventListener('click', closeDrawerAfterNavigation)
    return () => document.removeEventListener('click', closeDrawerAfterNavigation)
  }, [])

  function toggleValue(values: string[], value: string, update: (next: string[]) => void) {
    update(values.includes(value) ? values.filter((item) => item !== value) : [...values, value])
  }

  function setIngredientText(kind: 'include' | 'exclude', value: string) {
    setIngredientSearch((current) => ({ ...current, [kind]: value }))
  }

  function chooseIngredient(kind: 'include' | 'exclude', ingredient: IngredientOption) {
    if (kind === 'include') setIncludeIngredient(ingredient)
    else setExcludedIngredients((current) => current.some((item) => item.id === ingredient.id) ? current : [...current, ingredient])
    setIngredientSearch((current) => ({ ...current, [kind]: '' }))
    setIngredientOptions((current) => ({ ...current, [kind]: [] }))
  }

  function recipeSearchParams() {
    const params = new URLSearchParams()
    if (query.trim()) params.set('q', query.trim())
    if (dietaryTags.length) params.set('dietary_tags', dietaryTags.join(','))
    if (allergens.length) params.set('allergens', allergens.join(','))
    if (includeIngredient) params.set('include_ingredient_id', includeIngredient.id)
    if (excludedIngredients.length) params.set('exclude_ingredient_ids', excludedIngredients.map((item) => item.id).join(','))
    Object.entries(numericFilters).forEach(([key, value]) => { if (value !== '') params.set(key, value) })
    if (maxMinutes) params.set('max_minutes', maxMinutes)
    if (micronutrient) params.set('micronutrient', micronutrient)
    if (micronutrientMin) params.set('micronutrient_min', micronutrientMin)
    return params
  }

  // Keep the search, loading, and empty states tied to live catalog results
  async function loadRecipeResults(params: URLSearchParams) {
    setSearchStatus('loading')
    setSearchError('')
    setSelectedRecipe(null)
    try {
      const result = await api(`/api/recipes?${params.toString()}`)
      setRecipes(result.recipes || [])
      setTotalEligible(result.total_eligible || 0)
      setSearchStatus('ready')
    } catch (error) {
      setRecipes([])
      setTotalEligible(0)
      setSearchStatus('error')
      setSearchError(error instanceof Error ? error.message : 'Could not search the recipe catalog.')
    }
  }

  useEffect(() => { void loadRecipeResults(new URLSearchParams()) }, [])

  // Send exact filters before the backend ranks results with stored recipe vectors
  async function searchRecipes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await loadRecipeResults(recipeSearchParams())
  }

  async function openRecipe(recipeId: string) {
    setDetailOpen(true)
    setSelectedRecipe(null)
    setDetailStatus('loading')
    setDetailError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(recipeId)}`)
      setSelectedRecipe(result)
      setServingsInput(String(result.recipe?.servings || 2))
      setPortionStatus('idle')
      setPortionError('')
      setReviewRating(String(result.community?.my_review?.rating || ''))
      setReviewText(result.community?.my_review?.review_text || '')
      setReviewStatus('idle')
      setReviewError('')
      setVariationStatus('idle')
      setVariationError('')
      setAiReviewStatus('idle')
      setAiReviewError('')
      setSubstitutionIngredient('')
      setDetailStatus('ready')
    } catch (error) {
      setDetailStatus('error')
      setDetailError(error instanceof Error ? error.message : 'Could not load this recipe.')
    }
  }

  function selectAvailable(ingredient: IngredientOption) {
    setAvailableIngredients((current) => current.some((item) => item.id === ingredient.id) || current.length >= 20 ? current : [...current, ingredient])
    setAvailableSearch('')
    setAvailableOptions([])
  }

  function showRecipe(result: ApiObject) {
    setDetailOpen(true)
    setSelectedRecipe(result)
    setServingsInput(String(result.recipe?.servings || 2))
    setPortionStatus('idle')
    setPortionError('')
    setReviewRating(String(result.community?.my_review?.rating || ''))
    setReviewText(result.community?.my_review?.review_text || '')
    setReviewStatus('idle')
    setReviewError('')
    setVariationStatus('idle')
    setVariationError('')
    setAiReviewStatus('idle')
    setAiReviewError('')
    setSubstitutionIngredient('')
    setDetailStatus('ready')
    setDetailError('')
  }

  async function generateRecipe(event?: FormEvent<HTMLFormElement>, variationOf?: string) {
    event?.preventDefault()
    if (recipeGenerationInFlight.current) return
    recipeGenerationInFlight.current = true
    const variationRecipe = variationOf && selectedRecipe?.recipe?.id === variationOf ? selectedRecipe.recipe : null
    const requestText = variationRecipe ? `Create a variation of ${variationRecipe.title} with a different flavor profile` : generationRequest.trim()
    const variationMeal = ['breakfast', 'lunch', 'dinner', 'snack'].includes(variationRecipe?.meal_type) ? variationRecipe?.meal_type : variationRecipe?.meal_type === 'dessert' ? 'snack' : 'dinner'
    if (variationOf) {
      setVariationStatus('loading')
      setVariationError('')
    } else {
      setGenerationStatus('loading')
      setGenerationError('')
    }
    try {
      const result = await api('/api/recipes/generate', {
        method: 'POST',
        body: JSON.stringify({
          request: requestText,
          meal: variationRecipe ? variationMeal : generationMeal,
          cuisine: variationRecipe?.cuisine || selectedCuisine?.value || null,
          servings: Number(variationRecipe?.servings || generationServings),
          dietary_tags: variationRecipe?.dietary_tags || generationTags,
          available_ingredient_ids: availableIngredients.map((item) => item.id),
          variation_of: variationOf || null,
        }),
        timeout: 300000,
      })
      showRecipe(result)
      if (variationOf) setVariationStatus('ready')
      else setGenerationStatus('ready')
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const readableMessage = /429|rate.?limit|quota/i.test(message)
        ? 'Recipe generation is temporarily rate-limited by the AI providers. The recipe catalog is still available; please try again later.'
        : message || 'Could not generate a recipe.'
      if (variationOf) {
        setVariationStatus('error')
        setVariationError(readableMessage)
      } else {
        setGenerationStatus('error')
        setGenerationError(readableMessage)
      }
    } finally {
      recipeGenerationInFlight.current = false
    }
  }

  async function substituteIngredient() {
    if (!detail?.id || !substitutionIngredient) return
    const previousRecipe = selectedRecipe
    setSubstitutionStatus('loading')
    setSubstitutionError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(detail.id)}/substitutions`, {
        method: 'POST',
        body: JSON.stringify({
          ingredient_id: substitutionIngredient,
          preference: substitutionPreference.trim(),
          available_ingredient_ids: availableIngredients.map((item) => item.id),
          servings: Number(servingsInput),
        }),
        timeout: 300000,
      })
      if (!result.recipe?.img && previousRecipe?.recipe?.img) result.recipe.img = previousRecipe.recipe.img
      if (!result.community && previousRecipe?.community) result.community = previousRecipe.community
      showRecipe(result)
      setSubstitutionStatus('ready')
    } catch (error) {
      setSubstitutionStatus('error')
      setSubstitutionError(error instanceof Error ? error.message : 'Could not substitute this ingredient.')
    }
  }

  // Save the current user's review and update the displayed rating
  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reviewRecipeId = detail?.review_recipe_id || detail?.id
    if (!reviewRecipeId || !selectedRecipe?.community || !reviewRating) return
    setReviewStatus('loading')
    setReviewError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(reviewRecipeId)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(reviewRating), review_text: reviewText.trim() }),
      })
      setSelectedRecipe((current) => current ? { ...current, community: result.community } : current)
      setReviewStatus('ready')
    } catch (error) {
      setReviewStatus('error')
      setReviewError(error instanceof Error ? error.message : 'Could not save your review.')
    }
  }

  // Ask the live AI providers for clearly labeled recipe analysis
  async function generateAiReview() {
    const reviewRecipeId = community?.source_recipe_id || detail?.review_recipe_id
    if (!reviewRecipeId) return
    setAiReviewStatus('loading')
    setAiReviewError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(reviewRecipeId)}/ai-review`, { method: 'POST' })
      setSelectedRecipe((current) => current ? { ...current, community: result.community } : current)
      setAiReviewStatus('ready')
    } catch (error) {
      setAiReviewStatus('error')
      setAiReviewError(error instanceof Error ? error.message : 'Could not generate an AI review.')
    }
  }

  const detail = selectedRecipe?.recipe
  const detailIngredients = detail?.ingredients || []
  const detailPreparation = detail?.preparation || []
  const community = selectedRecipe?.community
  const nutrition = selectedRecipe?.nutrition
  const perServing = nutrition?.per_serving
  const percentages = selectedRecipe?.macro_percentages
  const proteinPercent = Number(percentages?.protein || 0)
  const carbPercent = Number(percentages?.carbs || 0)
  const fatPercent = Number(percentages?.fats || 0)
  const macroChart = `conic-gradient(var(--t-nutrition) 0 ${proteinPercent}%, var(--primary) ${proteinPercent}% ${proteinPercent + carbPercent}%, #60a5fa ${proteinPercent + carbPercent}% 100%)`
  const microValues = micronutrients.map((item, index) => ({
    ...item,
    color: micronutrientColors[index],
    value: nutrition?.micronutrients_per_serving?.[item.key],
  }))
  let microEnd = 0
  const microStops = microValues.map((item) => {
    const start = microEnd
    microEnd += Number(item.value?.chart_percent || 0)
    return `${item.color} ${start}% ${microEnd}%`
  })
  const microChart = `conic-gradient(${microStops.join(', ')}, ${micronutrientColors[7]} ${microEnd}% 100%)`
  function estimatedIngredientCount(nutrient: string) {
    return nutrition?.estimated_ingredients?.[nutrient]?.length || 0
  }
  const estimatedNutrition = nutrition && (
    Object.values(nutrition.estimated_ingredients || {}).some((ids: unknown) => Array.isArray(ids) && ids.length > 0)
    || nutrition.assumed_quantity_lines?.length > 0
  )
  const ingredientNotes: string[] = [...new Set<string>(detailIngredients.flatMap((ingredient: ApiObject) => {
    if (ingredient.quantity_status !== 'assumed' && !ingredient.note) return []
    const note = String(ingredient.note || 'Quantity estimated from the recipe description').trim()
    return [`${ingredient.name}: ${note}`]
  }))]

  // Recalculate portions after the user pauses typing
  useEffect(() => {
    const recipeId = detail?.id
    const count = Number(servingsInput)
    if (!detailOpen || !recipeId || !Number.isInteger(count) || count < 1 || count > 20 || count === Number(detail?.servings)) return
    let active = true
    const timer = window.setTimeout(() => {
      setPortionStatus('loading')
      setPortionError('')
      api(`/api/recipes/${encodeURIComponent(recipeId)}?servings=${count}`)
        .then((result) => {
          if (!active) return
          setSelectedRecipe((current) => current?.recipe?.id === recipeId ? result : current)
          setPortionStatus('ready')
        })
        .catch((error) => {
          if (!active) return
          setPortionStatus('error')
          setPortionError(error instanceof Error ? error.message : 'Could not recalculate this recipe.')
        })
    }, 300)
    return () => { active = false; window.clearTimeout(timer) }
  }, [detailOpen, detail?.id, detail?.servings, servingsInput])

  return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => { const open = !sidebarOpen; setSidebarOpen(open); document.getElementById('sidebar')?.classList.toggle('open', open) }}>☰</button>
      <div className="topbar-title">Recipes</div>
    </header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => { setSidebarOpen(false); document.getElementById('sidebar')?.classList.remove('open') }} />}
    <main className="view recipes-page">
      <p className="recipes-page-description">Search the catalog by recipe, ingredient, cuisine, or nutrition.</p>

      <section className="recipes-search-panel" aria-label="Search and filter recipes">
        <form className="recipes-search-form" onSubmit={searchRecipes}>
          <label htmlFor="recipe-search">Search by recipe, ingredient, or cuisine</label>
          <div><input id="recipe-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try ‘lentils’, ‘breakfast’, or ‘Moroccan’" /><button className="btn btn-primary" type="submit" disabled={searchStatus === 'loading'}>{searchStatus === 'loading' ? 'Searching…' : 'Search'}</button></div>
        </form>
        <details className="recipes-filter-panel">
          <summary><span>Filters</span><span className="recipes-filter-summary">{activeFilterCount ? `${activeFilterCount} selected` : 'Diet, ingredients, nutrition'}</span></summary>
          <div className="recipes-filter-body">
            <p className="recipes-filter-note">Saved allergies and ingredients to avoid from your Health Profile are applied automatically.</p>
            <div className="recipes-filter-columns">
              <details className="recipe-filter" open>
                <summary>Dietary preferences</summary>
                <div className="chip-grid">{dietaryOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={dietaryTags.includes(value)} onChange={() => toggleValue(dietaryTags, value, setDietaryTags)} /><span>{value.replace(/-/g, ' ')}</span></label>)}</div>
              </details>
              <details className="recipe-filter">
                <summary>Allergies and intolerances</summary>
                <div className="chip-grid">{allergyOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={allergens.includes(value)} onChange={() => toggleValue(allergens, value, setAllergens)} /><span>{value}</span></label>)}</div>
              </details>
              <details className="recipe-filter">
                <summary>Ingredients</summary>
                <div className="field catalog-search-wrap"><label htmlFor="recipe-include-ingredient">Include an ingredient</label><input id="recipe-include-ingredient" type="search" value={ingredientSearch.include} onChange={(event) => setIngredientText('include', event.target.value)} placeholder="Search the ingredient catalog" />
                  {ingredientOptions.include.length > 0 && <div className="catalog-suggestions" role="listbox">{ingredientOptions.include.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => chooseIngredient('include', ingredient)}>{ingredient.label}</button>)}</div>}
                  {includeIngredient && <div className="recipe-selected-ingredient"><span>{includeIngredient.label}</span><button type="button" aria-label={`Remove ${includeIngredient.label}`} onClick={() => setIncludeIngredient(null)}>×</button></div>}
                </div>
                <div className="field catalog-search-wrap"><label htmlFor="recipe-exclude-ingredient">Leave out ingredients</label><input id="recipe-exclude-ingredient" type="search" value={ingredientSearch.exclude} onChange={(event) => setIngredientText('exclude', event.target.value)} placeholder="Search the ingredient catalog" />
                  {ingredientOptions.exclude.length > 0 && <div className="catalog-suggestions" role="listbox">{ingredientOptions.exclude.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => chooseIngredient('exclude', ingredient)}>{ingredient.label}</button>)}</div>}
                  {excludedIngredients.length > 0 && <div className="recipe-selected-list">{excludedIngredients.map((ingredient) => <div className="recipe-selected-ingredient" key={ingredient.id}><span>{ingredient.label}</span><button type="button" aria-label={`Remove ${ingredient.label}`} onClick={() => setExcludedIngredients((current) => current.filter((item) => item.id !== ingredient.id))}>×</button></div>)}</div>}
                </div>
              </details>
              <details className="recipe-filter">
                <summary>Nutrition and prep time</summary>
                <div className="recipe-filter-grid">
                  {[
                    ['calories_min', 'Calories min (kcal)'], ['calories_max', 'Calories max (kcal)'],
                    ['protein_min', 'Protein min (g)'], ['protein_max', 'Protein max (g)'],
                    ['carbs_min', 'Carbs min (g)'], ['carbs_max', 'Carbs max (g)'],
                    ['fats_min', 'Fat min (g)'], ['fats_max', 'Fat max (g)'],
                  ].map(([key, label]) => <div className="field" key={key}><label htmlFor={`recipe-${key}`}>{label}</label><input id={`recipe-${key}`} type="number" min="0" value={numericFilters[key] || ''} onChange={(event) => setNumericFilters((current) => ({ ...current, [key]: event.target.value }))} /></div>)}
                  <div className="field"><label htmlFor="recipe-time">Maximum prep time</label><select id="recipe-time" value={maxMinutes} onChange={(event) => setMaxMinutes(event.target.value)}><option value="">Any time</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></div>
                  <div className="field"><label htmlFor="recipe-micronutrient">Micronutrient</label><select id="recipe-micronutrient" value={micronutrient} onChange={(event) => { setMicronutrient(event.target.value); setMicronutrientMin('') }}><option value="">Any nutrient</option>{micronutrients.map((value) => <option key={value.key} value={value.key}>{value.label} ({value.unit})</option>)}</select></div>
                  <div className="field"><label htmlFor="recipe-micronutrient-min">Minimum per serving</label><input id="recipe-micronutrient-min" type="number" min="0" step="any" disabled={!micronutrient} value={micronutrientMin} onChange={(event) => setMicronutrientMin(event.target.value)} placeholder={micronutrients.find((item) => item.key === micronutrient)?.unit || 'Select a nutrient'} /></div>
                </div>
              </details>
            </div>
          </div>
        </details>
      </section>

      <section className="recipes-results-section" id="recipe-results" aria-live="polite">
        <div className="recipes-section-heading"><div><h2>Recipes to explore</h2><p>{searchStatus === 'ready' ? `Showing ${recipes.length} of ${totalEligible} recipes that match your profile.` : 'The catalog is ready when you are.'}</p></div>{searchStatus === 'ready' && <span className="recipes-count" role="status">{recipes.length} found</span>}</div>
        {searchStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{searchError}</div>}
        {searchStatus === 'loading' && <div className="recipes-empty" role="status">Finding recipes from your catalog…</div>}
        {searchStatus === 'ready' && recipes.length === 0 && <div className="recipes-empty">No recipes match those terms. Try removing a filter or searching for another ingredient.</div>}
        {searchStatus === 'ready' && recipes.length > 0 && <div className="recipes-grid">{recipes.map((recipe) => <button className="recipe-card" key={recipe.id} type="button" onClick={() => void openRecipe(recipe.id)} aria-label={`Open ${recipe.title}`}>
          <RecipeImage className="recipe-card-photo" src={recipe.image_url} alt={recipe.title} />
          <div className="recipe-card-content">
            <div className="recipe-card-topline"><span>{[recipe.cuisine, recipe.meal_type].filter(Boolean).join(' · ') || 'From the catalog'}</span>{recipe.community?.review_count ? <span className="recipe-rating-badge">★ {Number(recipe.community.average_rating).toFixed(1)} · {recipe.community.review_count}</span> : null}</div>
            <h3>{recipe.title}</h3>
            <p className="recipe-card-meta">{[recipe.total_minutes == null ? null : `${recipe.total_minutes} min`, recipe.difficulty].filter(Boolean).join(' · ') || 'Recipe details available'}</p>
            {recipe.summary && <p className="recipe-card-summary">{recipe.summary}</p>}
            {recipe.per_serving && <div className="recipe-card-nutrition"><strong>{Math.round(recipe.per_serving.calories)} <small>kcal</small></strong><span>Protein {Math.round(recipe.per_serving.protein)} g</span><span>Carbs {Math.round(recipe.per_serving.carbs)} g</span><span>Fat {Math.round(recipe.per_serving.fats)} g</span></div>}
            {(recipe.dietary_tags?.length > 0 || recipe.allergen_data_unknown) && <div className="recipe-result-tags">{recipe.dietary_tags.slice(0, 4).map((tag) => <span key={tag}>{tag.replace(/-/g, ' ')}</span>)}{recipe.allergen_data_unknown && <span className="allergen-data-warning">Allergen data incomplete</span>}</div>}
          </div>
        </button>)}</div>}
      </section>

      {detailOpen && <div className="modal-backdrop recipe-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailOpen(false) }}><section className="recipe-modal" role="dialog" aria-modal="true" aria-labelledby="recipe-modal-title">
      {detailStatus === 'loading' && <div className="recipe-modal-state" role="status">Loading recipe details…</div>}
      {detailStatus === 'error' && <div className="recipe-modal-state recipe-message-error" role="alert">{detailError}<button className="btn btn-ghost btn-sm" type="button" onClick={() => setDetailOpen(false)}>Close</button></div>}
      {detail && <section className="card recipe-detail-card" id="recipe-detail">
        <div className="recipe-detail-hero">
          <RecipeImage className="recipe-detail-photo" src={detail.img} alt={detail.title} />
          <div className="recipe-detail-hero-copy"><div className="recipe-detail-heading"><div><h2 id="recipe-modal-title">{detail.title}</h2><p className="card-sub">{[detail.cuisine, detail.meal, detail.time == null ? null : `${detail.time} min`, detail.servings == null ? null : `${detail.servings} servings`, detail.difficulty_level].filter(Boolean).join(' · ')}</p><AiAttribution metadata={detail.ai_metadata} /></div><button className="btn btn-ghost btn-sm" type="button" onClick={() => setDetailOpen(false)}>Close</button></div>
            {detail.summary && <p className="recipe-detail-summary">{detail.summary}</p>}
            {detailIngredients.some((ingredient: ApiObject) => ingredient.allergen_status !== 'known') && <p className="recipe-allergen-warning" role="note">Allergen data is unknown for: {detailIngredients.filter((ingredient: ApiObject) => ingredient.allergen_status !== 'known').map((ingredient: ApiObject) => ingredient.name).join(', ')}. Check these ingredients before choosing this recipe.</p>}
            {community?.review_count > 0 && <p className="recipe-community-line">★ {Number(community.average_rating).toFixed(1)} · {community.review_count} ratings</p>}
            <div className="recipe-detail-tools"><div className="recipe-serving-control"><div className="field"><label htmlFor="recipe-serving-count">Servings</label><input id="recipe-serving-count" type="number" min="1" max="20" value={servingsInput} onChange={(event) => setServingsInput(event.target.value)} /></div><span className="recipe-portion-status" role="status">{portionStatus === 'loading' ? 'Updating…' : portionStatus === 'ready' ? 'Updated' : ''}</span></div><button className="btn btn-ghost btn-sm" type="button" disabled={variationStatus === 'loading'} onClick={() => generateRecipe(undefined, detail.id)}>{variationStatus === 'loading' ? 'Creating variation…' : 'Make a variation'}</button></div>
            {portionError && <p className="recipe-inline-error" role="alert">{portionError}</p>}
            {variationStatus === 'loading' && <p className="recipe-inline-status" role="status">Creating a new AI variation from this recipe and your saved preferences…</p>}
            {variationStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{variationError}<button className="btn btn-ghost btn-sm" type="button" onClick={() => generateRecipe(undefined, detail.id)}>Try again</button></div>}
          </div>
        </div>
        {detailError && <div className="recipe-message recipe-message-error" role="alert">{detailError}</div>}
        <div className="recipe-detail-grid">
          <section className="recipe-detail-section"><h3>Ingredients</h3><ul className="recipe-ingredient-list">{detailIngredients.map((ingredient: ApiObject) => <li key={`${ingredient.line_number}-${ingredient.id}`}><span>{ingredient.name}{(ingredient.quantity_status === 'assumed' || ingredient.note) && <span className="recipe-estimate-capsule" title={ingredient.note || 'Estimated quantity'}>Est.</span>}{ingredient.allergen_status !== 'known' && <small className="recipe-allergen-ingredient">Allergen data unknown</small>}</span><strong>{ingredient.quantity == null ? 'Amount not specified' : `${ingredient.quantity} ${ingredient.unit}`}</strong></li>)}</ul></section>
          <section className="recipe-detail-section"><h3>Instructions</h3><ol className="recipe-step-list">{detailPreparation.map((step: ApiObject) => <li key={step.step}><span>{step.description}</span>{step.minutes != null && <small>{step.minutes} min</small>}</li>)}</ol></section>
        </div>
        <details className="recipe-substitution-disclosure"><summary>Substitute an ingredient</summary><section className="recipe-substitution-tools">
          <div><h3>Ingredient substitution</h3><p className="recipe-filter-note">Substitute an ingredient with an option checked against your preferences.</p></div>
          <div className="field"><label htmlFor="recipe-substitution-ingredient">Ingredient to replace</label><select id="recipe-substitution-ingredient" value={substitutionIngredient} onChange={(event) => setSubstitutionIngredient(event.target.value)}><option value="">Choose an ingredient</option>{detailIngredients.map((ingredient: ApiObject) => <option key={`${ingredient.line_number}-${ingredient.id}`} value={ingredient.id}>{ingredient.name}</option>)}</select></div>
          <div className="field"><label htmlFor="recipe-substitution-preference">Preference (optional)</label><input id="recipe-substitution-preference" value={substitutionPreference} maxLength={200} onChange={(event) => setSubstitutionPreference(event.target.value)} placeholder="For example, plant-based" /></div>
          <button className="btn btn-ghost btn-sm" type="button" disabled={!substitutionIngredient || substitutionStatus === 'loading'} onClick={substituteIngredient}>{substitutionStatus === 'loading' ? 'Finding a safe substitute…' : 'Find substitute'}</button>
          {substitutionStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{substitutionError}</div>}
          {availableIngredients.length > 0 && <p className="recipe-filter-note">Ingredients on hand from your selected list are prioritized.</p>}
        </section></details>
        <section className="recipe-detail-section recipe-nutrition-section"><div className="recipe-section-heading"><div><h3>Nutrition per serving</h3></div></div>
          {!nutrition && <p className="recipe-empty">A complete nutrition summary is unavailable because ingredient nutrition or quantities are incomplete.</p>}
          {nutrition && <div className="recipe-nutrition-grid">
            <section className="recipe-nutrition-chart-card">
              <h4>Macronutrients</h4>
              {percentages && <div className="recipe-chart-layout">
                <div className="recipe-macro-chart" style={{ background: macroChart }} role="img" aria-label={`Macro energy: protein ${proteinPercent} percent, carbohydrates ${carbPercent} percent, fat ${fatPercent} percent`}>
                  <div><strong>{Math.round(perServing.calories)}</strong><span>kcal</span></div>
                </div>
                <div className="recipe-macro-legend">
                  <span><i className="protein" /><span><span>Protein{estimatedIngredientCount('protein') > 0 && <span className="recipe-estimate-capsule">Est.</span>}</span><b>{Number(perServing.protein).toFixed(1)} g · {proteinPercent}%</b></span></span>
                  <span><i className="carbs" /><span><span>Carbohydrates{estimatedIngredientCount('carbs') > 0 && <span className="recipe-estimate-capsule">Est.</span>}</span><b>{Number(perServing.carbs).toFixed(1)} g · {carbPercent}%</b></span></span>
                  <span><i className="fats" /><span><span>Fat{estimatedIngredientCount('fats') > 0 && <span className="recipe-estimate-capsule">Est.</span>}</span><b>{Number(perServing.fats).toFixed(1)} g · {fatPercent}%</b></span></span>
                </div>
              </div>}
              <p className="recipe-chart-note">Slice size shows each macro’s share of calorie energy.</p>
            </section>
            <section className="recipe-nutrition-chart-card">
              <h4>Micronutrients</h4>
              <div className="recipe-chart-layout">
                <div className="recipe-micro-chart" style={{ background: microChart }} role="img" aria-label="Pie chart of all recipe micronutrients by share of general adult reference values">
                  <div><strong>8</strong><span>nutrients</span></div>
                </div>
                <div className="recipe-micro-legend">
                  {microValues.map((item) => <span key={item.key}>
                    <i style={{ background: item.color }} />
                    <span><span>{item.label}{item.value?.estimated_ingredients > 0 && <span className="recipe-estimate-capsule">Est.</span>}</span><b>{item.value ? `${Number(item.value.amount).toFixed(2)} ${item.value.unit} · ${Number(item.value.reference_percent).toFixed(1)}% ref.` : 'Unavailable'}</b></span>
                  </span>)}
                </div>
              </div>
              <p className="recipe-chart-note">Slice size compares general adult reference contributions; values are not personalized targets.</p>
            </section>
          </div>}
          {estimatedNutrition && <div className="recipe-estimate-note"><span className="recipe-estimate-capsule">Est.</span> Estimated nutrition or quantity{ingredientNotes.length > 0 && <details><summary>Assumptions ({ingredientNotes.length})</summary><ul>{ingredientNotes.map((note) => <li key={note}>{note}</li>)}</ul></details>}</div>}
        </section>
        {community && <section className="recipe-community-section recipe-detail-community"><div className="recipe-community-heading"><h3>Community reviews</h3><strong>{community.review_count ? `★ ${Number(community.average_rating).toFixed(1)} · ${community.review_count}` : ''}</strong></div>
          {community.source_recipe_id !== detail.id && <p className="recipe-community-note">Reviews for {community.source_recipe_title}</p>}
          {community.reviews?.length ? <div className="recipe-review-list">{community.reviews.map((review: ApiObject, index: number) => <article className="recipe-review recipe-member-review" key={`${review.created_at}-${index}`}><span className="recipe-review-label">Member</span><strong aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</strong>{review.review_text && <p>{review.review_text}</p>}</article>)}</div> : null}
          <div className="recipe-ai-review-area"><div className="recipe-ai-review-heading"><h4>AI review</h4><button className="btn btn-ghost btn-sm" type="button" disabled={aiReviewStatus === 'loading'} onClick={generateAiReview}>{aiReviewStatus === 'loading' ? 'Generating…' : community.ai_review ? 'Refresh review' : 'Generate review'}</button></div>
            {aiReviewError && <p className="recipe-message recipe-message-error" role="alert">{aiReviewError}</p>}
            {community.ai_review && <article className="recipe-review recipe-member-review recipe-ai-review"><span className="recipe-review-label">AI-generated</span><strong aria-label={`${community.ai_review.rating} out of 5 stars`}>{'★'.repeat(community.ai_review.rating)}{'☆'.repeat(5 - community.ai_review.rating)}</strong><p>{community.ai_review.review_text}</p><AiAttribution metadata={community.ai_review.ai_metadata} /></article>}
          </div>
          <form className="recipe-review-form" onSubmit={submitReview}><h4>Write a review</h4><div className="field"><label htmlFor="recipe-rating">Your rating</label><select id="recipe-rating" value={reviewRating} onChange={(event) => setReviewRating(event.target.value)} required><option value="">Choose a rating</option><option value="5">5 · Loved it</option><option value="4">4 · Really good</option><option value="3">3 · It was okay</option><option value="2">2 · Needs work</option><option value="1">1 · Not for me</option></select></div><div className="field"><label htmlFor="recipe-review">Your note</label><textarea id="recipe-review" rows={2} maxLength={1000} value={reviewText} onChange={(event) => setReviewText(event.target.value)} placeholder="Share what worked or what you changed" /></div>{reviewError && <p className="recipe-message recipe-message-error" role="alert">{reviewError}</p>}<button className="btn btn-primary btn-sm" type="submit" disabled={reviewStatus === 'loading'}>{reviewStatus === 'loading' ? 'Saving…' : community.my_review ? 'Update review' : 'Submit review'}</button></form>
        </section>}
        {detail.source && <p className="recipe-source">Source: {detail.source}{detail.source_url && <> · <a href={detail.source_url} target="_blank" rel="noreferrer">View source</a></>}</p>}
      </section>}
      </section></div>}

      <section className="card recipe-generation-card" id="recipe-generate">
        <div className="recipe-section-heading"><div><span className="recipes-eyebrow">LIVE AI GENERATION</span><h2>Create a recipe</h2></div></div>
        <form onSubmit={(event) => generateRecipe(event)}>
          <div className="field"><label htmlFor="recipe-generation-request">What would you like to cook?</label><textarea id="recipe-generation-request" required minLength={3} maxLength={500} rows={3} value={generationRequest} onChange={(event) => setGenerationRequest(event.target.value)} placeholder="A quick lentil dinner with lemon and herbs" /></div>
          <div className="recipe-generation-grid">
            <div className="field"><label htmlFor="recipe-generation-meal">Meal</label><select id="recipe-generation-meal" value={generationMeal} onChange={(event) => setGenerationMeal(event.target.value)}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option></select></div>
            <div className="field"><label htmlFor="recipe-generation-servings">Servings</label><input id="recipe-generation-servings" type="number" min="1" max="20" value={generationServings} onChange={(event) => setGenerationServings(event.target.value)} /></div>
            <div className="field catalog-search-wrap"><label htmlFor="recipe-generation-cuisine">Cuisine (optional)</label><input id="recipe-generation-cuisine" type="search" value={selectedCuisine?.label || cuisineSearch} onChange={(event) => { setSelectedCuisine(null); setCuisineSearch(event.target.value) }} placeholder="Search cuisines in the catalog" />
              {cuisineOptions.length > 0 && !selectedCuisine && <div className="catalog-suggestions" role="listbox">{cuisineOptions.map((cuisine) => <button type="button" role="option" key={cuisine.value} onClick={() => { setSelectedCuisine(cuisine); setCuisineSearch(''); setCuisineOptions([]) }}>{cuisine.label}</button>)}</div>}
              {selectedCuisine && <div className="recipe-selected-ingredient"><span>{selectedCuisine.label}</span><button type="button" aria-label="Clear cuisine" onClick={() => setSelectedCuisine(null)}>×</button></div>}
            </div>
          </div>
          <details className="recipe-filter recipe-generation-options"><summary>Diet preferences and ingredients on hand</summary>
            <div className="field"><span className="recipe-field-label">Dietary preferences</span><div className="chip-grid">{dietaryOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={generationTags.includes(value)} onChange={() => toggleValue(generationTags, value, setGenerationTags)} /><span>{value.replace(/-/g, ' ')}</span></label>)}</div></div>
            <div className="field catalog-search-wrap"><label htmlFor="recipe-available-ingredient">Ingredients on hand</label><input id="recipe-available-ingredient" type="search" value={availableSearch} onChange={(event) => setAvailableSearch(event.target.value)} placeholder="Search ingredients in the catalog" /><small className="recipe-filter-note">Choose up to 20 catalog ingredients</small>
              {availableOptions.length > 0 && <div className="catalog-suggestions" role="listbox">{availableOptions.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => selectAvailable(ingredient)}>{ingredient.label}</button>)}</div>}
              {availableIngredients.length > 0 && <div className="recipe-selected-list">{availableIngredients.map((ingredient) => <div className="recipe-selected-ingredient" key={ingredient.id}><span>{ingredient.label}</span><button type="button" aria-label={`Remove ${ingredient.label}`} onClick={() => setAvailableIngredients((current) => current.filter((item) => item.id !== ingredient.id))}>×</button></div>)}</div>}
            </div>
          </details>
          {generationStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{generationError}</div>}
          {generationStatus === 'loading' && <div className="recipe-message" role="status">Grounding your recipe in the catalog…</div>}
          <button className="btn btn-primary" type="submit" disabled={generationStatus === 'loading'}>{generationStatus === 'loading' ? 'Creating recipe…' : 'Create recipe'}</button>
        </form>
      </section>

    </main>
  </>
}
