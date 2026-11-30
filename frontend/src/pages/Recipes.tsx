// Search the stored recipe catalog and show its database-backed details
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../lib/api'
import type { ApiObject } from '../types'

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
  per_serving: Record<string, number> | null
  community: { average_rating: number | null; review_count: number; is_verified: boolean }
}

export default function Recipes() {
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
  const [substitutionIngredient, setSubstitutionIngredient] = useState('')
  const [substitutionPreference, setSubstitutionPreference] = useState('')
  const [substitutionStatus, setSubstitutionStatus] = useState('idle')
  const [substitutionError, setSubstitutionError] = useState('')
  const [reviewRating, setReviewRating] = useState('')
  const [reviewText, setReviewText] = useState('')
  const [reviewStatus, setReviewStatus] = useState('idle')
  const [reviewError, setReviewError] = useState('')
  const [moderationQueue, setModerationQueue] = useState<ApiObject[]>([])
  const [moderationStatus, setModerationStatus] = useState('loading')
  const [moderationError, setModerationError] = useState('')
  const [moderatingId, setModeratingId] = useState('')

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

  // Load real pending reviews from other community members
  useEffect(() => {
    let cancelled = false
    api('/api/community/recipes/moderation')
      .then((result) => {
        if (cancelled) return
        setModerationQueue(result.reviews || [])
        setModerationStatus('ready')
      })
      .catch((error) => {
        if (cancelled) return
        setModerationStatus('error')
        setModerationError(error instanceof Error ? error.message : 'Community moderation is unavailable.')
      })
    return () => { cancelled = true }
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

  // Send exact filters before the backend ranks results with stored recipe vectors
  async function searchRecipes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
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

  async function openRecipe(recipeId: string) {
    setSelectedRecipe(null)
    setDetailStatus('loading')
    setDetailError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(recipeId)}`)
      setSelectedRecipe(result)
      setServingsInput(String(result.recipe?.servings || 2))
      setReviewRating(String(result.community?.my_review?.rating || ''))
      setReviewText(result.community?.my_review?.review_text || '')
      setReviewStatus('idle')
      setReviewError('')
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
    setSelectedRecipe(result)
    setServingsInput(String(result.recipe?.servings || 2))
    setReviewRating(String(result.community?.my_review?.rating || ''))
    setReviewText(result.community?.my_review?.review_text || '')
    setReviewStatus('idle')
    setReviewError('')
    setSubstitutionIngredient('')
    setDetailStatus('ready')
    setDetailError('')
  }

  async function generateRecipe(event?: FormEvent<HTMLFormElement>, variationOf?: string) {
    event?.preventDefault()
    const variationRecipe = variationOf && selectedRecipe?.recipe?.id === variationOf ? selectedRecipe.recipe : null
    const requestText = generationRequest.trim() || (variationRecipe ? `Create a variation of ${variationRecipe.title} with a different flavor profile` : '')
    const variationMeal = variationRecipe?.meal_type === 'breakfast' ? 'breakfast' : variationRecipe?.meal_type === 'snack' ? 'snack' : 'dinner'
    setGenerationStatus('loading')
    setGenerationError('')
    try {
      const result = await api('/api/recipes/generate', {
        method: 'POST',
        body: JSON.stringify({
          request: requestText,
          meal: variationRecipe ? variationMeal : generationMeal,
          cuisine: selectedCuisine?.value || variationRecipe?.cuisine || null,
          servings: Number(variationRecipe?.servings || generationServings),
          dietary_tags: variationRecipe?.dietary_tags || generationTags,
          available_ingredient_ids: availableIngredients.map((item) => item.id),
          variation_of: variationOf || null,
        }),
      })
      showRecipe(result)
      setGenerationStatus('ready')
    } catch (error) {
      setGenerationStatus('error')
      setGenerationError(error instanceof Error ? error.message : 'Could not generate a recipe.')
    }
  }

  async function updateServings() {
    const count = Number(servingsInput)
    if (!detail?.id || !Number.isInteger(count) || count < 1 || count > 20) {
      setDetailError('Enter a serving count from 1 to 20.')
      return
    }
    setDetailStatus('loading')
    setDetailError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(detail.id)}?servings=${count}`)
      showRecipe(result)
    } catch (error) {
      setDetailStatus('ready')
      setDetailError(error instanceof Error ? error.message : 'Could not recalculate this recipe.')
    }
  }

  async function substituteIngredient() {
    if (!detail?.id || !substitutionIngredient) return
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
      })
      showRecipe(result)
      setSubstitutionStatus('ready')
    } catch (error) {
      setSubstitutionStatus('error')
      setSubstitutionError(error instanceof Error ? error.message : 'Could not substitute this ingredient.')
    }
  }

  // Save the current user's review and show its moderation state
  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!detail?.id || !selectedRecipe?.community || !reviewRating) return
    setReviewStatus('loading')
    setReviewError('')
    try {
      const result = await api(`/api/recipes/${encodeURIComponent(detail.id)}/reviews`, {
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

  // Apply a moderator decision and refresh the selected recipe
  async function moderateReview(reviewId: string, action: 'approve' | 'reject') {
    setModeratingId(reviewId)
    setModerationError('')
    try {
      const result = await api(`/api/community/recipes/reviews/${encodeURIComponent(reviewId)}/moderation`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      })
      setModerationQueue((current) => current.filter((review) => review.id !== reviewId))
      if (detail?.id === result.recipe_id) await openRecipe(detail.id)
    } catch (error) {
      setModerationError(error instanceof Error ? error.message : 'Could not update this review.')
    } finally {
      setModeratingId('')
    }
  }

  const detail = selectedRecipe?.recipe
  const community = selectedRecipe?.community
  const nutrition = selectedRecipe?.nutrition
  const perServing = nutrition?.per_serving
  const percentages = selectedRecipe?.macro_percentages
  const proteinPercent = Number(percentages?.protein || 0)
  const carbPercent = Number(percentages?.carbs || 0)
  const fatPercent = Number(percentages?.fats || 0)
  const macroChart = `conic-gradient(var(--t-nutrition) 0 ${proteinPercent}%, var(--primary) ${proteinPercent}% ${proteinPercent + carbPercent}%, #60a5fa ${proteinPercent + carbPercent}% 100%)`
  function estimatedIngredientCount(nutrient: string) {
    return nutrition?.estimated_ingredients?.[nutrient]?.length || 0
  }
  const estimatedNutrition = nutrition && (
    Object.values(nutrition.estimated_ingredients || {}).some((ids: unknown) => Array.isArray(ids) && ids.length > 0)
    || nutrition.assumed_quantity_lines?.length > 0
  )

  return <>
    <header className="topbar"><div className="topbar-title">Recipes</div></header>
    <main className="view recipe-page">
      <div className="recipe-page-heading">
        <div><h1>Recipes</h1><p className="card-sub">Search catalog recipes or create a database-backed recipe grounded in them.</p></div>
      </div>
      <section className="card recipe-browser-card">
        <form onSubmit={searchRecipes}>
          <div className="recipe-search-form">
            <div className="field"><label htmlFor="recipe-search">Search by name, ingredient, or cuisine</label><input id="recipe-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the recipe catalog" /></div>
            <button className="btn btn-primary" type="submit" disabled={searchStatus === 'loading'}>{searchStatus === 'loading' ? 'Searching…' : 'Search recipes'}</button>
          </div>
          <div className="recipe-browser">
            <aside className="recipe-filters" data-topic="nutrition" aria-label="Recipe filters">
              <h2 className="card-title">Filters</h2>
              <p className="recipe-filter-note">Saved allergies and ingredients to avoid from your health profile are applied automatically.</p>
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
                <div className="field catalog-search-wrap"><label htmlFor="recipe-include-ingredient">Include ingredient</label><input id="recipe-include-ingredient" type="search" value={ingredientSearch.include} onChange={(event) => setIngredientText('include', event.target.value)} placeholder="Search the ingredient catalog" />
                  {ingredientOptions.include.length > 0 && <div className="catalog-suggestions" role="listbox">{ingredientOptions.include.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => chooseIngredient('include', ingredient)}>{ingredient.label}</button>)}</div>}
                  {includeIngredient && <div className="recipe-selected-ingredient"><span>{includeIngredient.label}</span><button type="button" aria-label={`Remove ${includeIngredient.label}`} onClick={() => setIncludeIngredient(null)}>×</button></div>}
                </div>
                <div className="field catalog-search-wrap"><label htmlFor="recipe-exclude-ingredient">Leave out ingredients</label><input id="recipe-exclude-ingredient" type="search" value={ingredientSearch.exclude} onChange={(event) => setIngredientText('exclude', event.target.value)} placeholder="Search the ingredient catalog" />
                  {ingredientOptions.exclude.length > 0 && <div className="catalog-suggestions" role="listbox">{ingredientOptions.exclude.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => chooseIngredient('exclude', ingredient)}>{ingredient.label}</button>)}</div>}
                  {excludedIngredients.length > 0 && <div className="recipe-selected-list">{excludedIngredients.map((ingredient) => <div className="recipe-selected-ingredient" key={ingredient.id}><span>{ingredient.label}</span><button type="button" aria-label={`Remove ${ingredient.label}`} onClick={() => setExcludedIngredients((current) => current.filter((item) => item.id !== ingredient.id))}>×</button></div>)}</div>}
                </div>
              </details>
              <details className="recipe-filter">
                <summary>Nutrition and time</summary>
                <div className="recipe-filter-grid">
                  {[
                    ['calories_min', 'Calories min (kcal)'], ['calories_max', 'Calories max (kcal)'],
                    ['protein_min', 'Protein min (g)'], ['protein_max', 'Protein max (g)'],
                    ['carbs_min', 'Carbs min (g)'], ['carbs_max', 'Carbs max (g)'],
                    ['fats_min', 'Fat min (g)'], ['fats_max', 'Fat max (g)'],
                  ].map(([key, label]) => <div className="field" key={key}><label htmlFor={`recipe-${key}`}>{label}</label><input id={`recipe-${key}`} type="number" min="0" value={numericFilters[key] || ''} onChange={(event) => setNumericFilters((current) => ({ ...current, [key]: event.target.value }))} /></div>)}
                  <div className="field"><label htmlFor="recipe-time">Maximum preparation time</label><select id="recipe-time" value={maxMinutes} onChange={(event) => setMaxMinutes(event.target.value)}><option value="">Any time</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></div>
                  <div className="field"><label htmlFor="recipe-micronutrient">Micronutrient</label><select id="recipe-micronutrient" value={micronutrient} onChange={(event) => { setMicronutrient(event.target.value); setMicronutrientMin('') }}><option value="">Any nutrient</option>{micronutrients.map((value) => <option key={value.key} value={value.key}>{value.label} ({value.unit})</option>)}</select></div>
                  <div className="field"><label htmlFor="recipe-micronutrient-min">Minimum amount per serving</label><input id="recipe-micronutrient-min" type="number" min="0" step="any" disabled={!micronutrient} value={micronutrientMin} onChange={(event) => setMicronutrientMin(event.target.value)} placeholder={micronutrients.find((item) => item.key === micronutrient)?.unit || 'Select a nutrient'} /></div>
                </div>
              </details>
            </aside>
            <section className="recipe-results" id="recipe-results" aria-live="polite">
              <div className="recipe-results-heading"><div><h2 className="card-title">Recipes</h2><p className="card-sub">{searchStatus === 'ready' ? `Showing ${recipes.length} results from ${totalEligible} recipes that pass these filters.` : 'Search the database to see matching recipes.'}</p></div></div>
              {searchStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{searchError}</div>}
              {searchStatus === 'loading' && <div className="recipe-empty" role="status">Searching the recipe catalog…</div>}
              {searchStatus === 'idle' && <div className="recipe-empty">Enter a search or adjust filters, then search the catalog.</div>}
              {searchStatus === 'ready' && recipes.length === 0 && <div className="recipe-empty">No recipes match these search terms and filters.</div>}
              {searchStatus === 'ready' && recipes.length > 0 && <div className="recipe-result-list">{recipes.map((recipe) => <article className="recipe-result" key={recipe.id}>
                <div className="recipe-result-copy"><h3>{recipe.title}</h3><p>{[recipe.cuisine, recipe.meal_type, recipe.total_minutes == null ? null : `${recipe.total_minutes} min`, recipe.difficulty].filter(Boolean).join(' · ')}</p>
                  {recipe.per_serving ? <p className="recipe-result-nutrition"><strong>{Math.round(recipe.per_serving.calories)} kcal</strong> per serving · Protein {Math.round(recipe.per_serving.protein)} g · Carbs {Math.round(recipe.per_serving.carbs)} g · Fat {Math.round(recipe.per_serving.fats)} g</p> : <p className="recipe-result-nutrition">Nutrition summary unavailable</p>}
                  <p className="recipe-community-line">{recipe.community?.review_count ? `★ ${Number(recipe.community.average_rating).toFixed(1)} · ${recipe.community.review_count} ratings` : 'No community ratings'}{recipe.community?.is_verified && <span className="recipe-verified"> · Verified</span>}</p>
                  {recipe.dietary_tags?.length > 0 && <div className="recipe-result-tags">{recipe.dietary_tags.map((tag) => <span key={tag}>{tag.replace(/-/g, ' ')}</span>)}</div>}
                  {recipe.summary && <p className="recipe-result-summary">{recipe.summary}</p>}
                </div><button className="btn btn-ghost btn-sm" type="button" onClick={() => openRecipe(recipe.id)}>View recipe</button>
              </article>)}</div>}
            </section>
          </div>
        </form>
      </section>
      <section className="card recipe-generation-card">
        <div className="recipe-results-heading"><div><h2 className="card-title">Create a recipe</h2><p className="card-sub">Generated ingredients and nutrition are checked against the catalog.</p></div></div>
        <form onSubmit={(event) => generateRecipe(event)}>
          <div className="field"><label htmlFor="recipe-generation-request">What would you like to cook?</label><textarea id="recipe-generation-request" required minLength={3} maxLength={500} rows={3} value={generationRequest} onChange={(event) => setGenerationRequest(event.target.value)} placeholder="Describe a meal, flavor, or cooking preference" /></div>
          <div className="recipe-generation-grid">
            <div className="field"><label htmlFor="recipe-generation-meal">Meal</label><select id="recipe-generation-meal" value={generationMeal} onChange={(event) => setGenerationMeal(event.target.value)}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option><option value="snack">Snack</option></select></div>
            <div className="field"><label htmlFor="recipe-generation-servings">Servings</label><input id="recipe-generation-servings" type="number" min="1" max="20" value={generationServings} onChange={(event) => setGenerationServings(event.target.value)} /></div>
            <div className="field catalog-search-wrap"><label htmlFor="recipe-generation-cuisine">Cuisine (optional)</label><input id="recipe-generation-cuisine" type="search" value={selectedCuisine?.label || cuisineSearch} onChange={(event) => { setSelectedCuisine(null); setCuisineSearch(event.target.value) }} placeholder="Search cuisines in the catalog" />
              {cuisineOptions.length > 0 && !selectedCuisine && <div className="catalog-suggestions" role="listbox">{cuisineOptions.map((cuisine) => <button type="button" role="option" key={cuisine.value} onClick={() => { setSelectedCuisine(cuisine); setCuisineSearch(''); setCuisineOptions([]) }}>{cuisine.label}</button>)}</div>}
              {selectedCuisine && <div className="recipe-selected-ingredient"><span>{selectedCuisine.label}</span><button type="button" aria-label="Clear cuisine" onClick={() => setSelectedCuisine(null)}>×</button></div>}
            </div>
          </div>
          <details className="recipe-filter recipe-generation-options">
            <summary>Diet preferences and ingredients on hand</summary>
            <div className="field"><span className="recipe-field-label">Dietary preferences</span><div className="chip-grid">{dietaryOptions.map((value) => <label className="chip" key={value}><input type="checkbox" checked={generationTags.includes(value)} onChange={() => toggleValue(generationTags, value, setGenerationTags)} /><span>{value.replace(/-/g, ' ')}</span></label>)}</div></div>
            <div className="field catalog-search-wrap"><label htmlFor="recipe-available-ingredient">Ingredients on hand</label><input id="recipe-available-ingredient" type="search" value={availableSearch} onChange={(event) => setAvailableSearch(event.target.value)} placeholder="Search ingredients in the catalog" /><small className="recipe-filter-note">Choose up to 20 catalog ingredients</small>
              {availableOptions.length > 0 && <div className="catalog-suggestions" role="listbox">{availableOptions.map((ingredient) => <button type="button" role="option" key={ingredient.id} onClick={() => selectAvailable(ingredient)}>{ingredient.label}</button>)}</div>}
              {availableIngredients.length > 0 && <div className="recipe-selected-list">{availableIngredients.map((ingredient) => <div className="recipe-selected-ingredient" key={ingredient.id}><span>{ingredient.label}</span><button type="button" aria-label={`Remove ${ingredient.label}`} onClick={() => setAvailableIngredients((current) => current.filter((item) => item.id !== ingredient.id))}>×</button></div>)}</div>}
            </div>
          </details>
          {generationStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{generationError}</div>}
          <button className="btn btn-primary" type="submit" disabled={generationStatus === 'loading'}>{generationStatus === 'loading' ? 'Creating recipe…' : 'Create recipe'}</button>
        </form>
      </section>

      {detailStatus === 'loading' && <section className="card recipe-detail-card" id="recipe-detail" aria-live="polite">Loading recipe details…</section>}
      {detailStatus === 'error' && <section className="card recipe-detail-card recipe-message-error" id="recipe-detail" role="alert">{detailError}</section>}
      {detail && <section className="card recipe-detail-card" id="recipe-detail">
        <div className="recipe-detail-heading"><div><h2>{detail.title}</h2><p className="card-sub">{[detail.cuisine, detail.meal_type, detail.total_minutes == null ? null : `${detail.total_minutes} min`, detail.servings == null ? null : `${detail.servings} servings`, detail.difficulty].filter(Boolean).join(' · ')}</p></div><button className="btn btn-ghost btn-sm" type="button" onClick={() => { setSelectedRecipe(null); setDetailStatus('idle') }}>Close</button></div>
        {detail.summary && <p className="recipe-detail-summary">{detail.summary}</p>}
        {community && <p className="recipe-community-line">{community.review_count ? `★ ${Number(community.average_rating).toFixed(1)} · ${community.review_count} ratings` : 'No community ratings'}{community.is_verified && <span className="recipe-verified"> · Verified</span>}</p>}
        <div className="recipe-detail-tools">
          <div className="recipe-serving-control"><div className="field"><label htmlFor="recipe-serving-count">Servings</label><input id="recipe-serving-count" type="number" min="1" max="20" value={servingsInput} onChange={(event) => setServingsInput(event.target.value)} /></div><button className="btn btn-ghost btn-sm" type="button" onClick={updateServings}>Update portions</button></div>
          <button className="btn btn-ghost btn-sm" type="button" disabled={generationStatus === 'loading'} onClick={() => generateRecipe(undefined, detail.id)}>Generate variation</button>
        </div>
        {detailError && <div className="recipe-message recipe-message-error" role="alert">{detailError}</div>}
        <div className="recipe-detail-grid">
          <section className="recipe-detail-section"><h3>Ingredients</h3><ul className="recipe-ingredient-list">{(selectedRecipe.ingredients || []).map((ingredient: ApiObject) => <li key={`${ingredient.line_number}-${ingredient.ingredient_id}`}><span>{ingredient.name}{ingredient.quantity_status === 'assumed' && <small className="recipe-ingredient-assumed">Estimated amount</small>}</span><span>{ingredient.quantity_metric == null ? 'Amount not specified' : `${ingredient.quantity_metric} ${ingredient.unit_metric}`}{ingredient.note ? ` · ${ingredient.note}` : ''}</span></li>)}</ul></section>
          <section className="recipe-detail-section"><h3>Instructions</h3><ol className="recipe-step-list">{(selectedRecipe.steps || []).map((step: ApiObject) => <li key={step.step_number}><span>{step.instruction}</span>{step.minutes != null && <small>{step.minutes} min</small>}</li>)}</ol></section>
        </div>
        <section className="recipe-substitution-tools">
          <div className="field"><label htmlFor="recipe-substitution-ingredient">Replace an ingredient</label><select id="recipe-substitution-ingredient" value={substitutionIngredient} onChange={(event) => setSubstitutionIngredient(event.target.value)}><option value="">Choose an ingredient</option>{(selectedRecipe.ingredients || []).map((ingredient: ApiObject) => <option key={`${ingredient.line_number}-${ingredient.ingredient_id}`} value={ingredient.ingredient_id}>{ingredient.name}</option>)}</select></div>
          <div className="field"><label htmlFor="recipe-substitution-preference">Substitution preference (optional)</label><input id="recipe-substitution-preference" value={substitutionPreference} maxLength={200} onChange={(event) => setSubstitutionPreference(event.target.value)} placeholder="For example, a plant-based alternative" /></div>
          <button className="btn btn-ghost btn-sm" type="button" disabled={!substitutionIngredient || substitutionStatus === 'loading'} onClick={substituteIngredient}>{substitutionStatus === 'loading' ? 'Finding a safe substitute…' : 'Create substitution'}</button>
          {substitutionStatus === 'error' && <div className="recipe-message recipe-message-error" role="alert">{substitutionError}</div>}
          {availableIngredients.length > 0 && <p className="recipe-filter-note">Selected ingredients on hand above will be prioritized as replacement options.</p>}
        </section>
        <section className="recipe-detail-section recipe-nutrition-section"><h3>Nutrition per serving</h3>
          {nutrition && <p className="recipe-total-nutrition">Recipe total for {detail.servings} servings: {Math.round(nutrition.totals.calories)} kcal · Protein {Number(nutrition.totals.protein).toFixed(1)} g · Carbs {Number(nutrition.totals.carbs).toFixed(1)} g · Fat {Number(nutrition.totals.fats).toFixed(1)} g</p>}
          {!nutrition && <p className="recipe-empty">A complete nutrition summary is unavailable because ingredient nutrition or quantities are incomplete.</p>}
          {nutrition && <div className="recipe-nutrition-grid">
            <div className="recipe-nutrition-values"><div className="recipe-calorie-total"><strong>{Math.round(perServing.calories)}</strong><span>kcal</span>{estimatedIngredientCount('calories') > 0 && <small>Estimated</small>}</div>{[['protein', 'Protein', 'g'], ['carbs', 'Carbohydrates', 'g'], ['fats', 'Fat', 'g']].map(([key, label, unit]) => <div className="recipe-nutrient-row" key={key}><span>{label}</span><strong>{Number(perServing[key]).toFixed(1)} {unit}{estimatedIngredientCount(key) > 0 && <small>Estimated for {estimatedIngredientCount(key)} ingredients</small>}</strong></div>)}
              <h4>Micronutrients</h4>{micronutrients.map((item) => { const nutrient = nutrition.micronutrients_per_serving?.[item.key]; return <div className="recipe-nutrient-row" key={item.key}><span>{item.label}</span><strong>{nutrient ? `${Number(nutrient.amount).toFixed(2)} ${nutrient.unit}` : 'Unavailable'}{nutrient?.estimated_ingredients > 0 && <small>Estimated for {nutrient.estimated_ingredients} ingredients</small>}</strong></div> })}
            </div>
            {percentages && <div className="recipe-macro-chart-area"><div className="recipe-macro-chart" style={{ background: macroChart }} role="img" aria-label={`Macro energy: protein ${proteinPercent} percent, carbohydrates ${carbPercent} percent, fat ${fatPercent} percent`}><div><strong>{selectedRecipe.macro_grams_total} g</strong><span>macros</span></div></div><div className="recipe-macro-legend"><span><i className="protein" />Protein {proteinPercent}%</span><span><i className="carbs" />Carbohydrates {carbPercent}%</span><span><i className="fats" />Fat {fatPercent}%</span></div></div>}
          </div>}
          {estimatedNutrition && <p className="recipe-estimate-note">Some values use estimated ingredient nutrition or quantities. Estimated inputs are identified in the catalog.</p>}
          {nutrition?.assumed_quantity_lines?.length > 0 && <p className="recipe-estimate-note">Assumed quantities: {nutrition.assumed_quantity_lines.map((line: ApiObject) => `${line.name} (${line.assumption})`).join('; ')}</p>}
        </section>
        {detail.source_attribution && <p className="recipe-source">Source: {detail.source_attribution}{detail.source_url && <> · <a href={detail.source_url} target="_blank" rel="noreferrer">View source</a></>}</p>}
      </section>}
      <details className="card recipe-community-card" id="community-moderation">
        <summary>Ratings, reviews &amp; moderation</summary>
        <div className="recipe-community-content">
          {community && detail && <section className="recipe-community-section">
            <div className="recipe-community-heading">
              <h2 className="card-title">Community reviews</h2>
              <div>{community.review_count ? `★ ${Number(community.average_rating).toFixed(1)} · ${community.review_count} ratings` : 'No reviews yet'}{community.is_verified && <span className="recipe-verified"> · Verified recipe</span>}</div>
            </div>
            {community.reviews?.length ? <div className="recipe-review-list">{community.reviews.map((review: ApiObject, index: number) => <article className="recipe-review" key={`${review.created_at}-${index}`}>
              <strong aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</strong>
              {review.review_text && <p>{review.review_text}</p>}
            </article>)}</div> : <p className="recipe-community-empty">No reviews yet.</p>}
            {community.my_review?.status === 'pending' && <p className="recipe-community-note">Your review is waiting for moderation.</p>}
            {community.my_review?.status === 'approved' && <p className="recipe-community-note">Your review is published.</p>}
            {community.my_review?.status === 'rejected' && <p className="recipe-community-note">Your review was declined. You can update it and submit it again.</p>}
            <form className="recipe-review-form" onSubmit={submitReview}>
              <div className="field"><label htmlFor="recipe-rating">Your rating</label><select id="recipe-rating" value={reviewRating} onChange={(event) => setReviewRating(event.target.value)} required><option value="">Choose a rating</option><option value="5">5 · Loved it</option><option value="4">4 · Really good</option><option value="3">3 · It was okay</option><option value="2">2 · Needs work</option><option value="1">1 · Not for me</option></select></div>
              <div className="field"><label htmlFor="recipe-review">Review</label><textarea id="recipe-review" rows={3} maxLength={1000} value={reviewText} onChange={(event) => setReviewText(event.target.value)} placeholder="Add a note (optional)" /></div>
              {reviewError && <p className="recipe-message recipe-message-error" role="alert">{reviewError}</p>}
              <button className="btn btn-primary" type="submit" disabled={reviewStatus === 'loading'}>{reviewStatus === 'loading' ? 'Saving…' : community.my_review ? 'Update review' : 'Submit review'}</button>
            </form>
          </section>}
          {!community && <p className="recipe-community-empty">{detail ? 'Community reviews are available for shared catalog recipes.' : 'Open a catalog recipe to leave a rating or review.'}</p>}
          {moderationStatus === 'error' && <p className="recipe-message recipe-message-error" role="alert">{moderationError}</p>}
          <section className="recipe-community-section">
            <div className="recipe-community-heading"><h2 className="card-title">Community moderation</h2></div>
            {moderationStatus === 'loading' && <p className="recipe-community-empty" role="status">Loading pending reviews…</p>}
            {moderationStatus === 'ready' && moderationQueue.length === 0 && <p className="recipe-community-empty">No reviews to moderate.</p>}
            {moderationQueue.length > 0 && <div className="recipe-review-list">{moderationQueue.map((review) => <article className="recipe-review recipe-moderation-review" key={review.id}>
              <div><h3>{review.title}</h3><strong aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</strong>{review.review_text && <p>{review.review_text}</p>}
                {review.nutrition && <p className="recipe-community-note">{Math.round(review.nutrition.calories)} kcal · Protein {Number(review.nutrition.protein).toFixed(1)} g · Carbs {Number(review.nutrition.carbs).toFixed(1)} g · Fat {Number(review.nutrition.fats).toFixed(1)} g per serving</p>}
              </div>
              <div className="recipe-moderation-actions"><button className="btn btn-ghost btn-sm" type="button" onClick={() => openRecipe(review.recipe_id)}>View recipe</button><button className="btn btn-ghost btn-sm" type="button" disabled={moderatingId !== ''} onClick={() => void moderateReview(review.id, 'approve')}>{moderatingId === review.id ? 'Saving…' : 'Approve'}</button><button className="btn btn-ghost btn-sm" type="button" disabled={moderatingId !== ''} onClick={() => void moderateReview(review.id, 'reject')}>Decline</button></div>
            </article>)}</div>}
          </section>
        </div>
      </details>
    </main>
  </>
}
