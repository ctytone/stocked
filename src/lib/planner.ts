import type { AppData, Item, ItemKind, Meal, MealType, Recipe, RecipeType } from './types'
import { MEAL_TYPES } from './types'
import { addDays } from './dates'

const EPS = 1e-9
const mealOrder = (m: MealType) => MEAL_TYPES.indexOf(m)

/** How long leftovers keep when a recipe doesn't say (days). */
export const DEFAULT_SHELF_LIFE = 4
/** Leftover meals can be planned at most this many days after cooking. */
export const LEFTOVER_WINDOW = 7

export function sortMeals(meals: Meal[]): Meal[] {
  return [...meals].sort((a, b) => a.date.localeCompare(b.date) || mealOrder(a.meal) - mealOrder(b.meal))
}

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

/** Last day leftover meals can be planned for a batch cooked on `cookDate`. */
export function lastLeftoverDay(r: Pick<Recipe, 'shelfLifeDays'>, cookDate: string): string {
  return addDays(cookDate, Math.min(LEFTOVER_WINDOW, shelfLife(r)))
}

/** The pantry item that holds a planned batch's leftovers once it's cooked. */
export function leftoverId(batchId: string): string {
  return `lo-${batchId}`
}

/** Leftovers of a recipe on hand (soonest use-by first), for meals that aren't part of a planned batch. */
export function batchItemFor(items: Item[], recipeId: string): Item | undefined {
  return items
    .filter((i) => i.batchOf === recipeId && i.stock > 0)
    .sort((a, b) => (a.useBy ?? '').localeCompare(b.useBy ?? ''))[0]
}

const addUse = (use: Record<string, number>, id: string, n: number) => { use[id] = (use[id] ?? 0) + n }

/** Servings per pantry item one meal of this recipe takes. Batch recipes: the batch divided by meals it feeds. */
export function rawUse(recipe: Recipe): Record<string, number> {
  const use: Record<string, number> = {}
  const per = recipeType(recipe) === 'batch' && recipe.makes > 0 ? recipe.makes : 1
  for (const ing of recipe.ingredients) if (ing.itemId) addUse(use, ing.itemId, ing.servings / per)
  return use
}

/** Everything one whole batch uses. */
export function batchUse(recipe: Recipe): Record<string, number> {
  const use: Record<string, number> = {}
  for (const ing of recipe.ingredients) if (ing.itemId) addUse(use, ing.itemId, ing.servings)
  return use
}

export interface MealEffect {
  /** Servings taken, by pantry item id (or a leftovers id that only exists once the batch is cooked). */
  use: Record<string, number>
  /** A cooking meal makes leftovers: this many servings land in `key`. */
  make?: { key: string; servings: number }
}

/** What one meal takes from the pantry (and makes), given current (running) stock. */
export function mealEffect(meal: Meal, data: AppData, running: Record<string, number>): MealEffect {
  const eff = rawEffect(meal, data, running)
  for (const id of Object.keys(eff.use)) {
    const it = data.items.find((i) => i.id === id)
    if (it && !isCounted(it)) delete eff.use[id]
  }
  return eff
}

function rawEffect(meal: Meal, data: AppData, running: Record<string, number>): MealEffect {
  if (meal.kind === 'item') return { use: { [meal.refId]: 1 } }
  const recipe = data.recipes.find((r) => r.id === meal.refId)
  if (!recipe) return { use: {} }
  if (meal.batchId && meal.role === 'leftover') return { use: { [leftoverId(meal.batchId)]: 1 } }
  if (meal.batchId && meal.role === 'cook') {
    return { use: batchUse(recipe), make: { key: leftoverId(meal.batchId), servings: Math.max(0, recipe.makes - 1) } }
  }
  // Serving recipe, or an older batch meal that isn't part of a planned batch.
  const old = recipeType(recipe) === 'batch' ? batchItemFor(data.items, recipe.id) : undefined
  if (old && (running[old.id] ?? 0) >= 1 - EPS) return { use: { [old.id]: 1 } }
  return { use: rawUse(recipe) }
}

/** Just the servings a meal takes. */
export function mealUse(meal: Meal, data: AppData, running: Record<string, number>): Record<string, number> {
  return mealEffect(meal, data, running).use
}

export interface Allocation {
  /** meal id -> true when the pantry already covers it */
  covered: Record<string, boolean>
  /** item id -> servings left after all the given planned meals (negative = shortfall) */
  remaining: Record<string, number>
}

/**
 * Walk planned meals in order, taking servings from a copy of the pantry.
 * A meal is "covered" when every ingredient was still in stock when its turn came;
 * otherwise it's "to buy". Earlier meals get first claim on what you own.
 * A planned cooking meal adds its leftovers, which later leftover meals then use.
 */
export function allocate(data: AppData, from: string, through: string): Allocation {
  const running: Record<string, number> = {}
  for (const it of data.items) running[it.id] = it.stock
  const covered: Record<string, boolean> = {}
  const cookCovered: Record<string, boolean> = {}
  const planned = sortMeals(data.meals.filter((m) => m.status === 'planned' && m.date >= from && m.date <= through))
  for (const meal of planned) {
    const { use, make } = mealEffect(meal, data, running)
    let ok = true
    for (const [itemId, n] of Object.entries(use)) {
      running[itemId] = (running[itemId] ?? 0) - n
      if (running[itemId] < -EPS) ok = false
    }
    if (make) {
      running[make.key] = (running[make.key] ?? 0) + make.servings
      if (meal.batchId) cookCovered[meal.batchId] = ok
    }
    if (meal.role === 'leftover' && meal.batchId && cookCovered[meal.batchId] === false) ok = false
    covered[meal.id] = ok
  }
  return { covered, remaining: running }
}

export interface ShoppingLine {
  item: Item
  /** Servings short */
  short: number
  packages: number
}

/** Everything planned from today through the end date, minus what you own, in whole packages. */
export function shoppingList(data: AppData, today: string, through: string): ShoppingLine[] {
  const { remaining } = allocate(data, today, through)
  const lines: ShoppingLine[] = []
  for (const item of data.items) {
    const left = remaining[item.id] ?? item.stock
    if (left < -EPS && !item.batchOf && isCounted(item)) {
      const short = -left
      const spp = item.servingsPerPackage > 0 ? item.servingsPerPackage : 1
      lines.push({ item, short, packages: Math.ceil(short / spp - EPS) })
    }
  }
  return lines.sort((a, b) => a.item.location.localeCompare(b.item.location) || a.item.name.localeCompare(b.item.name))
}

/**
 * Apply one meal to a (cloned, mutable) list of items: take its servings, never below zero,
 * and add leftovers when it's a cooking meal. Returns what was taken, or null for a leftover
 * meal whose batch was never cooked (there was nothing to eat).
 */
function applyMeal(items: Item[], meal: Meal, data: AppData): Record<string, number> | null {
  const stock: Record<string, number> = {}
  for (const it of items) stock[it.id] = it.stock
  const { use, make } = mealEffect(meal, { ...data, items }, stock)
  if (meal.role === 'leftover' && meal.batchId && !items.some((i) => i.id === leftoverId(meal.batchId!))) return null
  const used: Record<string, number> = {}
  for (const [itemId, n] of Object.entries(use)) {
    const it = items.find((i) => i.id === itemId)
    if (!it) continue
    const take = Math.min(n, Math.max(0, it.stock))
    it.stock = round(it.stock - take)
    used[itemId] = take
  }
  const recipe = data.recipes.find((r) => r.id === meal.refId)
  if (make && recipe && meal.batchId) {
    const existing = items.find((i) => i.id === make.key)
    if (existing) existing.stock = round(existing.stock + make.servings)
    else items.push(leftoverItem(recipe, make.key, meal.batchId, make.servings, meal.date))
  }
  return used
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

/** Planned meals from days that have ended become "eaten" and leave the pantry. */
export function consumePastMeals(data: AppData, today: string): AppData {
  const due = sortMeals(data.meals.filter((m) => m.status === 'planned' && m.date < today))
  if (due.length === 0) return data
  const items = data.items.map((it) => ({ ...it }))
  const updated = new Map<string, Meal>()
  for (const meal of due) {
    const used = applyMeal(items, meal, data)
    // Leftovers from a batch that was never cooked: nothing to eat, so it didn't happen.
    updated.set(meal.id, used ? { ...meal, status: 'eaten', used } : { ...meal, status: 'skipped', used: {} })
  }
  return { ...data, items, meals: data.meals.map((m) => updated.get(m.id) ?? m) }
}

/** Take one meal's servings out of the pantry and record what was taken. */
function takeMeal(data: AppData, meal: Meal): AppData {
  const items = data.items.map((it) => ({ ...it }))
  const used = applyMeal(items, meal, data)
  const next: Meal = used ? { ...meal, status: 'eaten', used } : { ...meal, status: 'skipped', used: {} }
  return { ...data, items, meals: data.meals.map((m) => (m.id === meal.id ? next : m)) }
}

/** "I ate it": a planned meal comes out of the pantry right now instead of waiting for the day to end. */
export function eatMeal(data: AppData, mealId: string): AppData {
  const meal = data.meals.find((m) => m.id === mealId)
  if (!meal || meal.status !== 'planned') return data
  return takeMeal(data, meal)
}

/** "Didn't eat it" on an eaten meal: put the servings back (and un-make its leftovers). Again = eaten. */
export function toggleSkipped(data: AppData, mealId: string): AppData {
  const meal = data.meals.find((m) => m.id === mealId)
  if (!meal || meal.status === 'planned') return data
  if (meal.status === 'skipped') return takeMeal(data, meal)
  const lo = meal.role === 'cook' && meal.batchId ? leftoverId(meal.batchId) : undefined
  const items = data.items
    .filter((it) => it.id !== lo)
    .map((it) => {
      const n = meal.used?.[it.id]
      return n ? { ...it, stock: round(it.stock + n) } : it
    })
  const next: Meal = { ...meal, status: 'skipped' }
  return { ...data, items, meals: data.meals.map((m) => (m.id === mealId ? next : m)) }
}

/**
 * "Didn't eat it". A planned meal is skipped and nothing leaves the pantry (servings stay for later; skipped
 * meals don't roll over). An eaten meal gets its servings put back.
 */
export function skipMeal(data: AppData, mealId: string): AppData {
  const meal = data.meals.find((m) => m.id === mealId)
  if (!meal || meal.status === 'skipped') return data
  if (meal.status === 'eaten') return toggleSkipped(data, mealId)
  const next: Meal = { ...meal, status: 'skipped', used: {} }
  return { ...data, meals: data.meals.map((m) => (m.id === mealId ? next : m)) }
}

export interface BrokenBatch {
  batchId: string
  recipe?: Recipe
  /** The skipped cooking meal (missing if it was removed). */
  cook?: Meal
  /** Planned leftover meals, today or later, that now have nothing to eat. */
  leftovers: Meal[]
}

/** Batches that weren't made but still have leftover meals planned on later days. */
export function brokenBatches(data: AppData, today: string): BrokenBatch[] {
  const out = new Map<string, BrokenBatch>()
  for (const m of sortMeals(data.meals)) {
    if (m.role !== 'leftover' || !m.batchId || m.status !== 'planned' || m.date < today) continue
    const cook = data.meals.find((x) => x.batchId === m.batchId && x.role === 'cook')
    if (cook && cook.status !== 'skipped') continue
    if (data.items.some((i) => i.id === leftoverId(m.batchId!) && i.stock > EPS)) continue
    const b = out.get(m.batchId) ?? { batchId: m.batchId, recipe: data.recipes.find((r) => r.id === m.refId), cook, leftovers: [] }
    b.leftovers.push(m)
    out.set(m.batchId, b)
  }
  return [...out.values()]
}

/** Fix a broken batch by cooking it at its first leftover meal instead; the rest stay its leftovers. */
export function remakeBatch(data: AppData, batchId: string, newBatchId: string, today: string): AppData {
  const broken = brokenBatches(data, today).find((b) => b.batchId === batchId)
  if (!broken || broken.leftovers.length === 0) return data
  const [first, ...rest] = broken.leftovers
  const moved = new Set(rest.map((m) => m.id))
  return {
    ...data,
    meals: data.meals.map((m) =>
      m.id === first.id ? { ...m, batchId: newBatchId, role: 'cook' as const }
        : moved.has(m.id) ? { ...m, batchId: newBatchId } : m,
    ),
  }
}

/** Fix a broken batch by clearing the leftover meals that depended on it. */
export function dropLeftovers(data: AppData, batchId: string, today: string): AppData {
  const broken = brokenBatches(data, today).find((b) => b.batchId === batchId)
  if (!broken) return data
  const gone = new Set(broken.leftovers.map((m) => m.id))
  return { ...data, meals: data.meals.filter((m) => !gone.has(m.id)) }
}

/** Cook a full batch now (not from the plan): ingredients leave the pantry, a leftovers item arrives. */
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
