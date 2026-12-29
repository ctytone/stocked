import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { AppData, Item, Meal, MealTimes, MealType, Recipe } from './lib/types'
import {
  DEFAULT_SHELF_LIFE, cookBatch, eatNow, isCounted, recipeType, round, undoMeal,
} from './lib/planner'
import { todayKey } from './lib/dates'
import { MAX_PURCHASES, applyReceipt, type ConfirmedLine } from './lib/receipt'

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// Browser storage can be missing or blocked (private mode, some embeds) — fail quietly.
const safeStorage: StateStorage = {
  getItem: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } },
  removeItem: (k) => { try { localStorage.removeItem(k) } catch { /* ignore */ } },
}

interface Actions {
  saveItem: (item: Omit<Item, 'id'> & { id?: string }) => string
  deleteItem: (id: string) => void
  adjustStock: (id: string, delta: number) => void
  /** Staples and household: flip the hand-set "low" flag. */
  toggleLow: (id: string) => void
  saveRecipe: (recipe: Omit<Recipe, 'id'> & { id?: string }) => string
  deleteRecipe: (id: string) => void
  /** Having this now: its servings leave the pantry right away. */
  eatNow: (meal: MealType, kind: Meal['kind'], refId: string) => void
  undoMeal: (id: string) => void
  buy: (itemId: string, packages: number) => void
  undoPurchase: (id: string) => void
  cook: (recipeId: string) => void
  /** Put a confirmed receipt into the pantry. */
  addReceipt: (lines: ConfirmedLine[], store: string) => void
  loadExample: () => void
  setMealTimes: (mealTimes: MealTimes) => void
  replaceData: (data: AppData) => void
}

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
  return { items: arr(d.items), recipes, meals: arr(d.meals), purchases: arr(d.purchases), mealTimes: d.mealTimes }
}

export function snapshot(s: AppData): AppData {
  return { items: s.items, recipes: s.recipes, meals: s.meals, purchases: s.purchases, mealTimes: s.mealTimes }
}

const empty: AppData = { items: [], recipes: [], meals: [], purchases: [] }

export const useStore = create<AppData & Actions>()(
  persist(
    (set, get) => ({
      ...empty,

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

      eatNow: (meal, kind, refId) => set((s) => eatNow(s, { id: newId(), date: todayKey(), meal, kind, refId }, newId())),

      undoMeal: (id) => set((s) => undoMeal(s, id)),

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

      setMealTimes: (mealTimes) => set({ mealTimes }),

      replaceData: (data) => set(normalize(data)),

      loadExample: () => {
        const items: Item[] = [
          { id: 'ex-yog', name: 'Greek yogurt (tub)', location: 'fridge', servingsPerPackage: 8, stock: 3 },
          { id: 'ex-gran', name: 'Granola', location: 'pantry', servingsPerPackage: 10, stock: 6 },
          { id: 'ex-pot', name: 'Russet potatoes (bag)', location: 'pantry', servingsPerPackage: 4, stock: 4 },
          { id: 'ex-beef', name: 'Ground beef (1 lb)', location: 'fridge', servingsPerPackage: 4, stock: 0 },
          { id: 'ex-pasta', name: 'Spaghetti (box)', location: 'pantry', servingsPerPackage: 8, stock: 8 },
          { id: 'ex-sauce', name: 'Marinara (jar)', location: 'pantry', servingsPerPackage: 4, stock: 0 },
          { id: 'ex-tort', name: 'Tortillas', location: 'pantry', servingsPerPackage: 5, stock: 0 },
          { id: 'ex-bread', name: 'Bread (loaf)', location: 'pantry', servingsPerPackage: 10, stock: 4 },
          { id: 'ex-turkey', name: 'Deli turkey', location: 'fridge', servingsPerPackage: 5, stock: 3 },
        ]
        const recipes: Recipe[] = [
          { id: 'ex-r-yog', name: 'Yogurt & granola', meals: ['breakfast', 'extra'], type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-yog', servings: 1 }, { itemId: 'ex-gran', servings: 1 }] },
          { id: 'ex-r-bp', name: 'Baked potato', meals: ['lunch', 'dinner'], type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-pot', servings: 1 }] },
          { id: 'ex-r-spag', name: 'Spaghetti & meatballs', meals: ['dinner'], type: 'batch', makes: 4, shelfLifeDays: 4, ingredients: [{ itemId: 'ex-pasta', servings: 4 }, { itemId: 'ex-sauce', servings: 4 }, { itemId: 'ex-beef', servings: 2 }] },
          { id: 'ex-r-taco', name: 'Beef tacos', meals: ['dinner'], type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-beef', servings: 1 }, { itemId: 'ex-tort', servings: 2 }] },
          { id: 'ex-r-sand', name: 'Turkey sandwich', meals: ['lunch'], type: 'serving', makes: 1, ingredients: [{ itemId: 'ex-bread', servings: 2 }, { itemId: 'ex-turkey', servings: 1 }] },
        ]
        const s = get()
        set({ items: [...s.items, ...items], recipes: [...s.recipes, ...recipes] })
      },
    }),
    {
      name: 'stocked-v1',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => snapshot(s),
      // Older saves on this device get the same upgrade as cloud data.
      merge: (persisted, current) => ({ ...current, ...normalize(persisted) }),
    },
  ),
)
