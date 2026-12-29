export type Location = 'fridge' | 'freezer' | 'pantry'
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'extra'
export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'extra']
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
  /** Set when this item is a cooked batch (leftovers) of a recipe. */
  batchOf?: string
  /** Leftovers: the batch that made them. */
  batchId?: string
  /** Leftovers: last safe day to eat them (YYYY-MM-DD). */
  useBy?: string
  /** Created automatically (e.g. from a recipe import) with a guessed package size — worth a quick check. */
  needsReview?: boolean
  /** Staples and household items: marked "low" by hand, which puts them on the shopping list. */
  low?: boolean
  /**
   * Receipt names this item was bought under, each with the servings one package of it holds — entered the
   * first time it shows up, remembered after. (A Costco pack can hold more servings than a Publix one.)
   */
  receiptNames?: ReceiptName[]
  /** Price of one package, from the latest receipt. */
  lastPrice?: number
}

export interface ReceiptName {
  /** Normalized receipt text, e.g. "GV CHKN BRST" */
  name: string
  servings: number
}

export interface Ingredient {
  /** Pantry item this ingredient comes out of. Missing = not tracked (salt, oil…). */
  itemId?: string
  /** Serving recipe: servings per meal. Batch recipe: servings the whole batch uses. */
  servings: number
  /** The line as written in the recipe, e.g. "1 lb ground beef". */
  text?: string
}

/**
 * serving: each meal takes its ingredient servings from the pantry; the rest stays, no rush.
 * batch: cooking uses up the ingredients and makes a leftovers item that feeds `makes` meals.
 */
export type RecipeType = 'serving' | 'batch'

export interface Recipe {
  id: string
  name: string
  url?: string
  /** Missing in older saves: batch when makes > 1, otherwise serving (see normalize). */
  type?: RecipeType
  /** Batch: how many meals one batch feeds (including the one eaten on cooking day). Serving: 1. */
  makes: number
  /** Batch: how many days the leftovers keep (food safety). */
  shelfLifeDays?: number
  /** Meals this is offered for on Today. Missing = any meal. */
  meals?: MealType[]
  ingredients: Ingredient[]
  /** Cooking steps, in order. */
  steps?: string[]
  notes?: string
}

/** Only 'eaten' is created now; the others are in saves from when the app planned whole weeks. */
export type MealStatus = 'planned' | 'eaten' | 'skipped'

export interface Meal {
  id: string
  /** Local date, YYYY-MM-DD */
  date: string
  meal: MealType
  kind: 'recipe' | 'item'
  refId: string
  status: MealStatus
  /** Batch recipes: the cooking meal and the leftover meals it feeds share a batchId. */
  batchId?: string
  role?: 'cook' | 'leftover'
  /** Servings actually taken from the pantry when it was eaten (so "didn't eat it" can put them back). */
  used?: Record<string, number>
}

export interface Purchase {
  id: string
  itemId: string
  packages: number
  date: string
  /** Servings added (receipts; otherwise packages × servings per package). */
  servings?: number
  /** Dollars paid for this line (from a receipt). */
  price?: number
  store?: string
}

/** When each meal runs, as "HH:MM" (24-hour). Extra has no set time. */
export type TimedMeal = Exclude<MealType, 'extra'>
export type MealTimes = Record<TimedMeal, { from: string; to: string }>

export interface AppData {
  items: Item[]
  recipes: Recipe[]
  meals: Meal[]
  purchases: Purchase[]
  /** Set on the Account tab. Missing = the defaults. */
  mealTimes?: MealTimes
}

export const MEAL_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', extra: 'Extra' }
export const KIND_LABEL: Record<ItemKind, string> = { food: 'Food', staple: 'Staple', household: 'Household' }
