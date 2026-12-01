import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { AppData, Item, Meal, MealType, Recipe } from './lib/types'
import {
  DEFAULT_SHELF_LIFE, consumePastMeals, cookBatch, dropLeftovers, eatMeal, isCounted, recipeType, remakeBatch, round, skipMeal, toggleSkipped,
} from './lib/planner'
import { addDays, defaultWeekStart, todayKey } from './lib/dates'
import { MAX_PURCHASES, applyReceipt, type ConfirmedLine } from './lib/receipt'

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// Browser storage can be missing or blocked (private mode, some embeds) — fail quietly.
const safeStorage: StateStorage = {
  getItem: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } },
  removeItem: (k) => { try { localStorage.removeItem(k) } catch { /* ignore */ } },
}

interface Actions {
  tick: () => void
  saveItem: (item: Omit<Item, 'id'> & { id?: string }) => string
  deleteItem: (id: string) => void
  adjustStock: (id: string, delta: number) => void
  /** Staples and household: flip the hand-set "low" flag. */
  toggleLow: (id: string) => void
  saveRecipe: (recipe: Omit<Recipe, 'id'> & { id?: string }) => string
  deleteRecipe: (id: string) => void
  planMeal: (dates: string[], meal: MealType, kind: Meal['kind'], refId: string) => void
  /** Plan cooking a batch recipe in one slot, with its leftovers on the chosen slots. */
  planBatch: (date: string, meal: MealType, recipeId: string, leftovers: Slot[]) => void
  /** Remove a planned meal; removing a cooking meal also removes its planned leftovers. */
  removeMeal: (id: string) => void
  toggleSkip: (id: string) => void
  /** "Didn't eat it": planned meals are skipped (nothing used), eaten ones get their servings back. */
  skip: (id: string) => void
  /** A batch that wasn't made: cook it at its first leftover meal instead. */
  remakeBatch: (batchId: string) => void
  /** A batch that wasn't made: clear the leftover meals that depended on it. */
  dropLeftovers: (batchId: string) => void
  eat: (id: string) => void
  buy: (itemId: string, packages: number) => void
  undoPurchase: (id: string) => void
  cook: (recipeId: string) => void
  /** Put a confirmed receipt into the pantry. */
  addReceipt: (lines: ConfirmedLine[], store: string) => void
  loadExample: () => void
  replaceData: (data: AppData) => void
}

export interface Slot { date: string; meal: MealType }

/**
 * Make sure data from the cloud (or an old save) has every list, even if empty, and upgrade older saves:
 * recipes get a type (several meals = batch, with the default shelf life).
 */
export function normalize(raw: unknown): AppData {
  const d = (raw ?? {}) as Partial<AppData>
  const arr = <T,>(v: T[] | undefined) => (Array.isArray(v) ? v : [])
  const recipes = arr(d.recipes).map((r) => {
    if (r.type) return r
    const type = recipeType(r)
    return type === 'batch' ? { ...r, type, shelfLifeDays: r.shelfLifeDays ?? DEFAULT_SHELF_LIFE } : { ...r, type }
  })
  return { items: arr(d.items), recipes, meals: arr(d.meals), purchases: arr(d.purchases) }
}

/** Free these slots of planned meals. A planned cooking meal that goes also takes its planned leftovers with it. */
function clearSlots(meals: Meal[], slots: Slot[]): Meal[] {
  const keys = new Set(slots.map((x) => `${x.date}|${x.meal}`))
  const gone = meals.filter((m) => m.status === 'planned' && keys.has(`${m.date}|${m.meal}`))
  const batches = new Set(gone.filter((m) => m.role === 'cook' && m.batchId).map((m) => m.batchId))
  return meals.filter(
    (m) => !gone.includes(m) && !(m.status === 'planned' && m.role === 'leftover' && m.batchId && batches.has(m.batchId)),
  )
}

export function snapshot(s: AppData): AppData {
  return { items: s.items, recipes: s.recipes, meals: s.meals, purchases: s.purchases }
}

const empty: AppData = { items: [], recipes: [], meals: [], purchases: [] }

export const useStore = create<AppData & Actions>()(
  persist(
    (set, get) => ({
      ...empty,

      tick: () => set((s) => consumePastMeals(s, todayKey())),

      saveItem: (item) => {
        const id = item.id ?? newId()
        set((s) => ({
          items: item.id ? s.items.map((i) => (i.id === id ? { ...i, ...item, id } : i)) : [...s.items, { ...item, id }],
        }))
        return id
      },

      deleteItem: (id) =>
        set((s) => ({
          items: s.items.filter((i) => i.id !== id),
          // Keep the recipe line, just stop tracking it.
          recipes: s.recipes.map((r) => ({ ...r, ingredients: r.ingredients.map((g) => (g.itemId === id ? { ...g, itemId: undefined } : g)) })),
          meals: s.meals.filter((m) => !(m.kind === 'item' && m.refId === id && m.status === 'planned')),
        })),

      adjustStock: (id, delta) =>
        set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, stock: round(Math.max(0, i.stock + delta)) } : i)) })),

      toggleLow: (id) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, low: !i.low } : i)) })),

      saveRecipe: (recipe) => {
        const id = recipe.id ?? newId()
        set((s) => ({
          recipes: recipe.id ? s.recipes.map((r) => (r.id === id ? { ...recipe, id } : r)) : [...s.recipes, { ...recipe, id }],
          items: s.items.map((i) => (i.batchOf === id ? { ...i, name: `Leftovers: ${recipe.name}` } : i)),
        }))
        return id
      },

      deleteRecipe: (id) =>
        set((s) => ({
          recipes: s.recipes.filter((r) => r.id !== id),
          meals: s.meals.filter((m) => !(m.kind === 'recipe' && m.refId === id && m.status === 'planned')),
        })),

      planMeal: (dates, meal, kind, refId) =>
        set((s) => {
          const kept = clearSlots(s.meals, dates.map((date) => ({ date, meal })))
          const added = dates.map((date) => ({ id: newId(), date, meal, kind, refId, status: 'planned' as const }))
          return { meals: [...kept, ...added] }
        }),

      planBatch: (date, meal, recipeId, leftovers) =>
        set((s) => {
          const batchId = newId()
          const slots = [{ date, meal }, ...leftovers]
          const kept = clearSlots(s.meals, slots)
          const added: Meal[] = slots.map((x, i) => ({
            id: newId(), date: x.date, meal: x.meal, kind: 'recipe', refId: recipeId, status: 'planned',
            batchId, role: i === 0 ? 'cook' : 'leftover',
          }))
          return { meals: [...kept, ...added] }
        }),

      removeMeal: (id) =>
        set((s) => {
          const m = s.meals.find((x) => x.id === id)
          const batch = m?.role === 'cook' && m.status === 'planned' ? m.batchId : undefined
          return {
            meals: s.meals.filter((x) => x.id !== id && !(batch && x.batchId === batch && x.role === 'leftover' && x.status === 'planned')),
          }
        }),

      toggleSkip: (id) => set((s) => toggleSkipped(s, id)),

      skip: (id) => set((s) => skipMeal(s, id)),

      remakeBatch: (batchId) => set((s) => remakeBatch(s, batchId, newId(), todayKey())),

      dropLeftovers: (batchId) => set((s) => dropLeftovers(s, batchId, todayKey())),

      eat: (id) => set((s) => eatMeal(s, id)),

      buy: (itemId, packages) =>
        set((s) => {
          const item = s.items.find((i) => i.id === itemId)
          if (!item) return {}
          return {
            // Food gains servings; a staple or household item just stops being "low".
            items: s.items.map((i) => (i.id === itemId ? { ...i, stock: isCounted(i) ? round(i.stock + packages * i.servingsPerPackage) : i.stock, low: undefined } : i)),
            purchases: [...s.purchases, { id: newId(), itemId, packages, date: todayKey() }].slice(-MAX_PURCHASES),
          }
        }),

      undoPurchase: (id) =>
        set((s) => {
          const p = s.purchases.find((x) => x.id === id)
          if (!p) return {}
          return {
            purchases: s.purchases.filter((x) => x.id !== id),
            items: s.items.map((i) =>
              i.id !== p.itemId ? i
                : isCounted(i) ? { ...i, stock: round(Math.max(0, i.stock - (p.servings ?? p.packages * i.servingsPerPackage))) }
                : { ...i, low: true },
            ),
          }
        }),

      cook: (recipeId) => set((s) => cookBatch(s, recipeId, newId, todayKey())),

      addReceipt: (lines, store) => set((s) => applyReceipt(s, lines, { date: todayKey(), store }, newId)),

      replaceData: (data) => set(normalize(data)),

      loadExample: () => {
        const mon = defaultWeekStart(todayKey())
        const d = (i: number) => addDays(mon, i)
        const items: Item[] = [
          { id: 'ex-yog', name: 'Greek yogurt (tub)', location: 'fridge', servingsPerPackage: 8, stock: 3 },
          { id: 'ex-gran', name: 'Granola', location: 'pantry', servingsPerPackage: 10, stock: 6 },
          { id: 'ex-pot', name: 'Russet potatoes (bag)', location: 'pantry', servingsPerPackage: 4, stock: 0 },
          { id: 'ex-beef', name: 'Ground beef (1 lb)', location: 'fridge', servingsPerPackage: 4, stock: 0 },
          { id: 'ex-pasta', name: 'Spaghetti (box)', location: 'pantry', servingsPerPackage: 8, stock: 8 },
          { id: 'ex-sauce', name: 'Marinara (jar)', location: 'pantry', servingsPerPackage: 4, stock: 0 },
          { id: 'ex-tort', name: 'Tortillas', location: 'pantry', servingsPerPackage: 5, stock: 0 },
          { id: 'ex-bread', name: 'Bread (loaf)', location: 'pantry', servingsPerPackage: 10, stock: 4 },
          { id: 'ex-turkey', name: 'Deli turkey', location: 'fridge', servingsPerPackage: 5, stock: 0 },
        ]
        const recipes: Recipe[] = [
          { id: 'ex-r-yog', name: 'Yogurt & granola', type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-yog', servings: 1 }, { itemId: 'ex-gran', servings: 1 }] },
          { id: 'ex-r-bp', name: 'Baked potato', type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-pot', servings: 1 }] },
          { id: 'ex-r-spag', name: 'Spaghetti & meatballs', type: 'batch', makes: 4, shelfLifeDays: 4, ingredients: [{ itemId: 'ex-pasta', servings: 4 }, { itemId: 'ex-sauce', servings: 4 }, { itemId: 'ex-beef', servings: 2 }] },
          { id: 'ex-r-taco', name: 'Beef tacos', type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-beef', servings: 1 }, { itemId: 'ex-tort', servings: 2 }] },
          { id: 'ex-r-sand', name: 'Turkey sandwich', type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-bread', servings: 2 }, { itemId: 'ex-turkey', servings: 1 }] },
        ]
        const m = (i: number, meal: MealType, refId: string, extra: Partial<Meal> = {}): Meal =>
          ({ id: newId(), date: d(i), meal, kind: 'recipe', refId, status: 'planned', ...extra })
        const spag = newId()
        const meals: Meal[] = [
          ...[0, 1, 2, 3, 4].map((i) => m(i, 'breakfast', 'ex-r-yog')),
          ...[0, 2, 4].map((i) => m(i, 'lunch', 'ex-r-sand')),
          m(0, 'dinner', 'ex-r-spag', { batchId: spag, role: 'cook' }),
          m(1, 'lunch', 'ex-r-spag', { batchId: spag, role: 'leftover' }),
          m(3, 'lunch', 'ex-r-spag', { batchId: spag, role: 'leftover' }),
          m(1, 'dinner', 'ex-r-bp'), m(2, 'dinner', 'ex-r-taco'), m(3, 'dinner', 'ex-r-bp'), m(5, 'dinner', 'ex-r-taco'),
        ]
        const s = get()
        set(consumePastMeals({ items: [...s.items, ...items], recipes: [...s.recipes, ...recipes], meals: [...s.meals, ...meals], purchases: s.purchases }, todayKey()))
      },
    }),
    {
      name: 'stocked-v1',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ items: s.items, recipes: s.recipes, meals: s.meals, purchases: s.purchases }),
      // Older saves on this device get the same upgrade as cloud data.
      merge: (persisted, current) => ({ ...current, ...normalize(persisted) }),
    },
  ),
)
