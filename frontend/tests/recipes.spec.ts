// Exercise the real Recipes page through Chromium and remove generated test records
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

const generatedRecipeIds: string[] = []
const generatedPerspectiveIds = new Set<string>()

// Read the AI rows for one catalog recipe so the test can remove only its own additions
function aiPerspectiveIds(recipeId: string) {
  if (!/^[a-z0-9-]+$/i.test(recipeId)) throw new Error('Invalid catalog recipe ID')
  const output = execFileSync('docker', [
    'compose', 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'wellnessai', '-Atc',
    `SELECT id FROM ai_recipe_perspectives WHERE recipe_id = '${recipeId}'`,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: 'pipe' })
  return new Set(output.trim().split('\n').filter((id) => /^\d+$/.test(id)))
}

// Run a live AI perspective action and track only rows added by this test
async function runAiPerspectives(page: Page, recipeId: string, button: Locator) {
  const existingIds = aiPerspectiveIds(recipeId)
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().includes('/ai-perspectives'),
  )
  await button.click()
  const response = await responsePromise
  if (response.ok()) {
    for (const id of aiPerspectiveIds(recipeId)) {
      if (!existingIds.has(id)) generatedPerspectiveIds.add(id)
    }
  }
  return response
}

// Sign in through the app and open its database-backed Recipes page
async function openRecipes(page: Page) {
  await page.goto('/')
  await page.locator('#li-email').fill(process.env.PLAYWRIGHT_EMAIL || 'ana.rivera@example.com')
  await page.locator('#li-password').fill(process.env.PLAYWRIGHT_PASSWORD || 'demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  const recipesNavigation = page.locator('.nav-item').filter({ hasText: 'Recipes' })
  await expect(recipesNavigation).toBeVisible()
  await recipesNavigation.click()
  await expect(page.locator('.topbar-title')).toHaveText('Recipes')
  await expect(page.locator('#recipe-results .recipe-card').first()).toBeVisible()
}

// Wait for one live AI response and remember its database ID for cleanup
async function runAiAction(page: Page, action: () => Promise<void>) {
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().includes('/api/recipes/generate'),
  )
  await action()
  const response = await responsePromise
  const result = await response.json()
  if (!response.ok()) {
    expect([429, 502, 503]).toContain(response.status())
    await expect(page.getByRole('alert').last()).toBeVisible()
    return null
  }
  const recipeId = result.recipe?.id
  expect(recipeId).toBeTruthy()
  if (typeof recipeId === 'string') generatedRecipeIds.push(recipeId)
  await expect(page.locator('#recipe-detail')).toBeVisible()
  return result
}

// Remove only the AI recipes created by this browser run
function removeGeneratedRecipes() {
  const ids = [...new Set(generatedRecipeIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  if (ids.length === 0) return
  const values = ids.map((id) => `'${id}'`).join(', ')
  const sql = `DELETE FROM user_generated_recipes WHERE id IN (${values}) RETURNING id`
  const output = execFileSync('docker', [
    'compose', 'exec', '-T', 'db', 'psql', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', 'wellnessai', '-c', sql,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: 'pipe' })
  if (ids.some((id) => !output.includes(id))) throw new Error('A recipe created by the browser test was not removed')
  generatedRecipeIds.length = 0
}

// Remove only AI perspective rows recorded during this browser run
function removeGeneratedPerspectives() {
  const ids = [...generatedPerspectiveIds].filter((id) => /^\d+$/.test(id))
  if (ids.length === 0) return
  const values = ids.join(', ')
  const sql = `DELETE FROM ai_recipe_perspectives WHERE id IN (${values}) RETURNING id`
  const output = execFileSync('docker', [
    'compose', 'exec', '-T', 'db', 'psql', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', 'wellnessai', '-c', sql,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: 'pipe' })
  if (ids.some((id) => !output.includes(id))) throw new Error('An AI perspective created by the browser test was not removed')
  generatedPerspectiveIds.clear()
}

test.afterEach(async ({ page }) => {
  try {
    const recipeDialog = page.getByRole('dialog')
    if (await recipeDialog.isVisible().catch(() => false)) {
      await recipeDialog.getByRole('button', { name: 'Close' }).click({ timeout: 5000 }).catch(() => undefined)
    }
    const sidebar = page.locator('#sidebar')
    const isMobile = await page.evaluate(() => window.innerWidth <= 900).catch(() => false)
    if (isMobile && !(await sidebar.getAttribute('class'))?.includes('open')) {
      await page.locator('#menu-toggle').click({ timeout: 5000 })
    }
    const signOut = page.locator('.sidebar-footer button', { hasText: 'Sign out' })
    if (await signOut.isVisible().catch(() => false)) {
      const logoutResponse = page.waitForResponse((response) =>
        response.request().method() === 'POST' && response.url().includes('/api/auth/logout'),
        { timeout: 10_000 },
      )
      await signOut.click({ timeout: 10_000 })
      await logoutResponse
    }
  } finally {
    try {
      removeGeneratedRecipes()
    } finally {
      removeGeneratedPerspectives()
    }
  }
})

test('search, filter, inspect, scale, generate, vary, and substitute recipes without reloading', async ({ page }) => {
  let documentRequests = 0
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documentRequests += 1
  })

  await openRecipes(page)
  expect(documentRequests).toBe(1)

  await page.locator('#recipe-search').fill('Harira')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const hariraCard = page.locator('#recipe-results .recipe-card').filter({ hasText: 'Harira' }).first()
  await expect(hariraCard).toBeVisible()
  const sourceDetailResponse = page.waitForResponse((response) =>
    response.request().method() === 'GET' && response.url().endsWith('/api/recipes/harira'),
  )
  await hariraCard.click()
  const sourceDetail = await (await sourceDetailResponse).json()

  const recipeDialog = page.getByRole('dialog')
  await expect(recipeDialog.getByRole('heading', { level: 2 })).toBeVisible()
  const sourceImage = await recipeDialog.locator('.recipe-detail-photo').getAttribute('src')
  await expect(recipeDialog.getByRole('heading', { name: 'Ingredients' })).toBeVisible()
  await expect(recipeDialog.getByRole('heading', { name: 'Instructions' })).toBeVisible()
  await expect(recipeDialog.getByRole('heading', { name: 'Nutrition per serving' })).toBeVisible()
  await expect(recipeDialog.getByRole('img', { name: /Macro energy/ })).toBeVisible()
  await expect(recipeDialog.getByRole('img', { name: /Pie chart of all recipe micronutrients/ })).toBeVisible()
  await expect(recipeDialog.locator('.recipe-micro-legend > span')).toHaveCount(8)
  await expect(recipeDialog.locator('.recipe-nutrient-row')).toHaveCount(0)
  await expect(recipeDialog.getByRole('heading', { name: 'Community feedback' })).toBeVisible()
  const capsuleLineOffset = await recipeDialog.locator('.recipe-estimate-capsule').first().evaluate((badge) => {
    const textRange = document.createRange()
    textRange.selectNodeContents(badge.previousSibling || badge.parentElement!)
    return Math.abs(textRange.getBoundingClientRect().top - badge.getBoundingClientRect().top)
  })
  expect(capsuleLineOffset).toBeLessThan(2)

  await page.locator('#recipe-serving-count').fill('5')
  await expect(recipeDialog.locator('#recipe-modal-title').locator('..')).toContainText('5 servings')
  expect(documentRequests).toBe(1)

  if (await recipeDialog.locator('.recipe-ai-review').count() < 3) {
    const perspectivesResponse = await runAiPerspectives(page, 'harira', recipeDialog.getByRole('button', { name: /Generate 3 (more )?perspectives/ }))
    if (!perspectivesResponse.ok()) {
      expect([429, 502, 503]).toContain(perspectivesResponse.status())
      await expect(recipeDialog.getByRole('alert').last()).toBeVisible()
    }
  }
  if (await recipeDialog.locator('.recipe-ai-review').count() > 0) {
    await expect(recipeDialog.locator('.recipe-ai-review .ai-attribution').first()).toContainText('AI Provider:')
    await expect(recipeDialog.locator('.recipe-ai-review .ai-attribution').first()).toContainText('Tokens used:')
    await expect(recipeDialog.locator('.recipe-ai-review .ai-attribution').first()).toContainText('Time:')
  }

  await page.locator('.recipe-substitution-disclosure > summary').click()
  const ingredientSelect = page.locator('#recipe-substitution-ingredient')
  const ingredientOption = ingredientSelect.locator('option').nth(1)
  const ingredientId = await ingredientOption.getAttribute('value')
  expect(ingredientId).toBeTruthy()
  await ingredientSelect.selectOption(ingredientId!)
  const substitutionResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().includes('/substitutions'),
  )
  await page.getByRole('button', { name: 'Find substitute' }).click()
  const response = await substitutionResponse
  if (response.ok()) {
    const substitutedRecipe = await response.json()
    if (typeof substitutedRecipe.recipe?.id === 'string') generatedRecipeIds.push(substitutedRecipe.recipe.id)
    await expect(page.locator('#recipe-detail .recipe-detail-photo')).toHaveAttribute('src', sourceImage || '')
    await expect(page.getByRole('heading', { name: 'Community feedback' })).toBeVisible()
    await expect(page.locator('#recipe-detail .ai-attribution').first()).toContainText('AI Provider:')
    for (const original of sourceDetail.ingredients) {
      if (original.ingredient_id === ingredientId) continue
      const unchanged = substitutedRecipe.ingredients.find((item: { ingredient_id: string }) => item.ingredient_id === original.ingredient_id)
      expect(unchanged?.quantity_status).toBe(original.quantity_status)
    }
  } else {
    expect([429, 502, 503]).toContain(response.status())
    await expect(recipeDialog.getByRole('alert').last()).toBeVisible()
    await expect(page.locator('#recipe-detail .recipe-detail-photo')).toHaveAttribute('src', sourceImage || '')
    await expect(page.getByRole('heading', { name: 'Community feedback' })).toBeVisible()
  }
  const variation = await runAiAction(page, () => page.getByRole('button', { name: 'Make a variation' }).click())
  if (variation) {
    await expect(page.locator('#recipe-detail .recipe-detail-photo')).toHaveAttribute('src', sourceImage || '')
    await expect(page.getByRole('heading', { name: 'Community feedback' })).toBeVisible()
  }
  expect(documentRequests).toBe(1)

  await recipeDialog.getByRole('button', { name: 'Close' }).click()
  for (const searchTerm of ['lentils', 'Moroccan']) {
    await page.locator('#recipe-search').fill(searchTerm)
    const searchResponsePromise = page.waitForResponse((response) => {
      const requestUrl = new URL(response.url())
      return response.request().method() === 'GET'
        && requestUrl.pathname === '/api/recipes'
        && requestUrl.searchParams.get('q') === searchTerm
    })
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    expect((await searchResponsePromise).ok()).toBeTruthy()
    await expect(page.locator('#recipe-results .recipe-card').first()).toBeVisible()
  }
  await page.locator('#recipe-search').fill('')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('#recipe-results .recipe-card').first()).toBeVisible()

  const filters = page.locator('.recipes-filter-panel')
  await filters.locator('summary').first().click()
  const filterSections = filters.locator('.recipe-filter')
  await filterSections.nth(0).locator('.chip').first().click()
  await expect(filterSections.nth(0).locator('input[type="checkbox"]').first()).toBeChecked()
  await filterSections.nth(1).locator('summary').click()
  await filterSections.nth(1).locator('.chip').first().click()
  await expect(filterSections.nth(1).locator('input[type="checkbox"]').first()).toBeChecked()
  await filterSections.nth(2).locator('summary').click()
  await page.locator('#recipe-include-ingredient').fill('lentil')
  await expect(filterSections.nth(2).getByRole('option').first()).toBeVisible()
  await filterSections.nth(2).getByRole('option').first().click()
  await page.locator('#recipe-exclude-ingredient').fill('tomato')
  await expect(filterSections.nth(2).getByRole('option').first()).toBeVisible()
  await filterSections.nth(2).getByRole('option').first().click()
  await filterSections.nth(3).locator('summary').click()
  for (const [field, value] of [
    ['calories_min', '0'], ['calories_max', '3000'],
    ['protein_min', '0'], ['protein_max', '500'],
    ['carbs_min', '0'], ['carbs_max', '500'],
    ['fats_min', '0'], ['fats_max', '500'],
  ]) {
    await page.locator(`#recipe-${field}`).fill(value)
  }
  await page.locator('#recipe-time').selectOption('60')
  await page.locator('#recipe-micronutrient').selectOption('iron')
  await page.locator('#recipe-micronutrient-min').fill('0')
  const filterResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/recipes',
  )
  await filters.getByRole('button', { name: 'Apply filters' }).click()
  expect((await filterResponsePromise).ok()).toBeTruthy()
  await expect(page.getByRole('status').filter({ hasText: /found/ })).toBeVisible()
  await filters.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('#recipe-micronutrient')).toHaveValue('')
  await expect(filterSections.nth(0).locator('input[type="checkbox"]').first()).not.toBeChecked()
  await expect(page.locator('#recipe-include-ingredient')).toHaveValue('')
  expect(documentRequests).toBe(1)

  await page.getByRole('link', { name: 'Create recipe' }).click()
  await page.locator('#recipe-generation-request').fill('A comforting lentil dinner with lemon and herbs')
  const generationForm = page.locator('#recipe-generate form')
  const createdRecipe = await runAiAction(page, () => generationForm.getByRole('button', { name: 'Create recipe' }).click())
  if (createdRecipe) {
    await expect(page.getByRole('heading', { name: 'Nutrition per serving' })).toBeVisible()
    await expect(page.locator('#recipe-detail .ai-attribution').first()).toContainText('AI Provider:')
    await expect(page.locator('#recipe-detail .ai-attribution').first()).toContainText('AI model:')
    await expect(page.locator('#recipe-detail .ai-attribution').first()).toContainText('Tokens used:')
    await expect(page.locator('#recipe-detail .ai-attribution').first()).toContainText('Time:')
    await page.getByRole('button', { name: 'Close' }).click()
  } else {
    await expect(generationForm.getByRole('alert')).toBeVisible()
  }
  await page.locator('#recipe-search').fill('')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('#recipe-results .recipe-card').nth(2)).toBeVisible()
  for (const index of [0, 1]) {
    const recipeCard = page.locator('#recipe-results .recipe-card').nth(index)
    const detailResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'GET' && /\/api\/recipes\/[a-z0-9-]+$/.test(new URL(response.url()).pathname),
    )
    await recipeCard.click()
    const detailResponse = await detailResponsePromise
    const detailResult = await detailResponse.json()
    const catalogRecipeId = detailResult.recipe?.id
    expect(catalogRecipeId).toBeTruthy()
    const feedbackDialog = page.getByRole('dialog')
    const feedbackResponse = await runAiPerspectives(page, catalogRecipeId, feedbackDialog.getByRole('button', { name: /Generate 3 (more )?perspectives/ }))
    if (!feedbackResponse.ok()) {
      expect([429, 502, 503]).toContain(feedbackResponse.status())
      await expect(feedbackDialog.getByRole('alert').last()).toBeVisible()
    } else {
      expect(await feedbackDialog.locator('.recipe-ai-review').count()).toBeGreaterThanOrEqual(3)
      await expect(feedbackDialog.locator('.recipe-ai-review .ai-attribution').first()).toContainText('Tokens used:')
    }
    await feedbackDialog.getByRole('button', { name: 'Close' }).click()
  }

  await page.screenshot({ path: 'test-results/recipes-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#menu-toggle').click()
  await expect(page.locator('#sidebar')).toHaveClass(/open/)
  await page.locator('.nav-item').filter({ hasText: 'Recipes' }).click()
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/)
  await expect(page.locator('.drawer-backdrop')).toHaveCount(0)
  await expect.poll(async () => {
    const box = await page.locator('#sidebar').boundingBox()
    return box ? box.x + box.width : 0
  }).toBeLessThanOrEqual(0)
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  const viewportWidth = await page.evaluate(() => window.innerWidth)
  expect(pageWidth).toBeLessThanOrEqual(viewportWidth)
  await page.screenshot({ path: 'test-results/recipes-mobile.png' })
})
