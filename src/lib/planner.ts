import type { AppData, Item, ItemKind, Meal, MealTimes, MealType, TimedMeal, Recipe, RecipeType } from './types'
import { addDays } from './dates'

const EPS = 1e-9

/** How long leftovers keep when a recipe doesn't say (days). */
export const DEFAULT_SHELF_LIFE = 4
/** Older saves have no kind: they're food. */
export function kindOf(item: Pick<Item, 'kind'>): ItemKind {
  return item.kind ?? 'food'
}

/** Only food is counted in servings; staples and household items are marked low by hand. */
export function isCounted(item: Pick<Item, 'kind'>): boolean {
  return kindOf(item) === 'food'
}

/** Older saves have no type: a recipe that makes several meals is a batch. */
export function recipeType(r: Pick<Recipe, 'type' | 'makes'>): RecipeType {
  return r.type ?? (r.makes > 1 ? 'batch' : 'serving')
}

export function shelfLife(r: Pick<Recipe, 'shelfLifeDays'>): number {
  return r.shelfLifeDays && r.shelfLifeDays > 0 ? r.shelfLifeDays : DEFAULT_SHELF_LIFE
}

/** The pantry item that holds a cooked batch's leftovers. */
export function leftoverId(batchId: string): string {
  return `lo-${batchId}`
}

const addUse = (use: Record<string, number>, id: string, n: number) => { use[id] = (use[id] ?? 0) + n }

/** Servings it takes to make this recipe, by pantry item: one meal, or the whole batch. */
export function batchUse(recipe: Recipe): Record<string, number> {
  const use: Record<string, number> = {}
  for (const ing of recipe.ingredients) if (ing.itemId) addUse(use, ing.itemId, ing.servings)
  return use
}

function leftoverItem(recipe: Recipe, id: string, batchId: string, stock: number, cookedOn: string): Item {
  return {
    id,
    name: `Leftovers: ${recipe.name}`,
    kind: 'food',
    location: 'fridge',
    servingsPerPackage: recipe.makes > 0 ? recipe.makes : 1,
    stock,
    batchOf: recipe.id,
    batchId,
    useBy: addDays(cookedOn, shelfLife(recipe)),
  }
}

export const DEFAULT_MEAL_TIMES: MealTimes = {
  breakfast: { from: '05:00', to: '11:00' },
  lunch: { from: '11:00', to: '16:00' },
  dinner: { from: '16:00', to: '23:00' },
}

/** Which meal "HH:MM" falls in, if any. Ranges may run past midnight; if two overlap, the earlier meal wins. */
export function mealAt(time: string, times: MealTimes = DEFAULT_MEAL_TIMES): TimedMeal | undefined {
  return (['breakfast', 'lunch', 'dinner'] as const).find((m) => {
    const { from, to } = times[m]
    return from <= to ? time >= from && time < to : time >= from || time < to
  })
}

/** Whether a recipe is offered for this meal. No labels = any meal. */
export function suits(recipe: Pick<Recipe, 'meals'>, meal: MealType): boolean {
  return !recipe.meals?.length || recipe.meals.includes(meal)
}

/** Pantry foods you don't have enough of to make this recipe now (a batch needs the whole batch's worth). */
export function missingFor(recipe: Recipe, items: Item[]): Item[] {
  const use = batchUse(recipe)
  return items.filter((i) => isCounted(i) && i.stock < (use[i.id] ?? 0) - EPS)
}

/** Tapped on Today: record the meal and take its servings out (never below zero). A batch recipe is cooked now and leaves leftovers. */
export function eatNow(data: AppData, meal: Pick<Meal, 'id' | 'date' | 'meal' | 'kind' | 'refId'>, batchId: string): AppData {
  const recipe = meal.kind === 'recipe' ? data.recipes.find((r) => r.id === meal.refId) : undefined
  const batch = recipe && recipeType(recipe) === 'batch'
  const use = recipe ? batchUse(recipe) : { [meal.refId]: 1 }
  const used: Record<string, number> = {}
  const items = data.items.map((it) => {
    if (!use[it.id] || !isCounted(it)) return it
    used[it.id] = Math.min(use[it.id], it.stock)
    return { ...it, stock: round(it.stock - used[it.id]) }
  })
  if (batch) items.push(leftoverItem(recipe, leftoverId(batchId), batchId, Math.max(0, recipe.makes - 1), meal.date))
  const eaten: Meal = { ...meal, status: 'eaten', used, ...(batch ? { batchId, role: 'cook' as const } : {}) }
  return { ...data, items, meals: [...data.meals, eaten] }
}

/** Undo a tap on Today: servings go back, leftovers it made go away, and the meal is forgotten. */
export function undoMeal(data: AppData, mealId: string): AppData {
  const meal = data.meals.find((m) => m.id === mealId)
  if (meal?.status !== 'eaten') return data
  const made = meal.role === 'cook' && meal.batchId ? leftoverId(meal.batchId) : undefined
  return {
    ...data,
    items: data.items
      .filter((it) => it.id !== made)
      .map((it) => (meal.used?.[it.id] ? { ...it, stock: round(it.stock + meal.used[it.id]) } : it)),
    meals: data.meals.filter((m) => m.id !== mealId),
  }
}

/** Cook a full batch now without eating any: ingredients leave the pantry, a leftovers item arrives. */
export function cookBatch(data: AppData, recipeId: string, newId: () => string, today: string): AppData {
  const recipe = data.recipes.find((r) => r.id === recipeId)
  if (!recipe) return data
  const items = data.items.map((it) => ({ ...it }))
  for (const [id, n] of Object.entries(batchUse(recipe))) {
    const it = items.find((i) => i.id === id)
    if (it && isCounted(it)) it.stock = round(Math.max(0, it.stock - n))
  }
  const batchId = newId()
  items.push(leftoverItem(recipe, leftoverId(batchId), batchId, recipe.makes, today))
  return { ...data, items }
}

export type StockLevel = 'ok' | 'low' | 'out'

/** Food: yellow under half a package, red when out. Staples and household: "low" only when marked by hand. */
export function stockLevel(item: Item): StockLevel {
  if (!isCounted(item)) return item.low ? 'low' : 'ok'
  if (item.stock <= EPS) return 'out'
  if (item.stock < item.servingsPerPackage / 2 - EPS) return 'low'
  return 'ok'
}

/** Leftovers past their use-by day. */
export function isExpired(item: Item, today: string): boolean {
  return !!item.useBy && item.useBy < today
}

export function round(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function fmt(n: number): string {
  const r = round(n)
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}
