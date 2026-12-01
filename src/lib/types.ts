export type Location = 'fridge' | 'freezer' | 'pantry'
export type MealType = 'breakfast' | 'lunch' | 'dinner'
export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner']
export const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry']

/**
 * food: counted in servings from the package label.
 * staple: sauces, spices, oil — not counted, marked "low" by hand.
 * household: paper towels, soap — not food, marked "low" by hand.
 */
export type ItemKind = 'food' | 'staple' | 'household'
export const ITEM_KINDS: ItemKind[] = ['food', 'staple', 'household']

/** Something you buy and keep: a tub of yogurt, a bag of potatoes, or a cooked batch. */
export interface Item {
  id: string
  name: string
  /** Missing = food (older saves). */
  kind?: ItemKind
  location: Location
  servingsPerPackage: number
  /** Servings you have right now. */
  stock: number
  /** Set when this item is a cooked batch of a recipe. */
  batchOf?: string
  /** Created automatically (e.g. from a recipe import) with a guessed package size — worth a quick check. */
  needsReview?: boolean
  /** Staples and household items: marked "low" by hand, which puts them on the shopping list. */
  low?: boolean
}

export interface Ingredient {
  /** Pantry item this ingredient comes out of. Missing = not tracked (salt, oil…). */
  itemId?: string
  /** Servings of the item the whole recipe uses. */
  servings: number
  /** The line as written in the recipe, e.g. "1 lb ground beef". */
  text?: string
}

export interface Recipe {
  id: string
  name: string
  url?: string
  /** How many meals one batch of this recipe makes. */
  makes: number
  ingredients: Ingredient[]
  /** Cooking steps, in order. */
  steps?: string[]
  notes?: string
}

export type MealStatus = 'planned' | 'eaten' | 'skipped'

export interface Meal {
  id: string
  /** Local date, YYYY-MM-DD */
  date: string
  meal: MealType
  kind: 'recipe' | 'item'
  refId: string
  status: MealStatus
  /** Servings actually taken from the pantry when it was eaten (so "didn't eat it" can put them back). */
  used?: Record<string, number>
}

export interface Purchase {
  id: string
  itemId: string
  packages: number
  date: string
}

export interface AppData {
  items: Item[]
  recipes: Recipe[]
  meals: Meal[]
  purchases: Purchase[]
}

export const KIND_LABEL: Record<ItemKind, string> = { food: 'Food', staple: 'Staple', household: 'Household' }
