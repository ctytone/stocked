import { describe, expect, it } from 'vitest'
import type { AppData, Meal } from './types'
import {
  allocate, brokenBatches, consumePastMeals, cookBatch, dropLeftovers, eatMeal, remakeBatch, shoppingList, skipMeal, stockLevel, toggleSkipped,
} from './planner'
import { defaultWeekStart, mondayOf, shoppingEnd } from './dates'

const yogurt = { id: 'yog', name: 'Yogurt', location: 'fridge' as const, servingsPerPackage: 8, stock: 0 }
const potatoes = { id: 'pot', name: 'Potatoes', location: 'pantry' as const, servingsPerPackage: 4, stock: 0 }
const beef = { id: 'beef', name: 'Ground beef', location: 'fridge' as const, servingsPerPackage: 4, stock: 0 }
const bakedPotato = { id: 'bp', name: 'Baked potato', makes: 1, ingredients: [{ itemId: 'pot', servings: 1 }] }
const tacoMeat = { id: 'taco', name: 'Taco meat', makes: 4, ingredients: [{ itemId: 'beef', servings: 4 }] }

let n = 0
const meal = (date: string, m: Meal['meal'], kind: Meal['kind'], refId: string): Meal => ({
  id: `m${n++}`, date, meal: m, kind, refId, status: 'planned',
})

const base = (meals: Meal[], stock: Record<string, number> = {}): AppData => ({
  items: [yogurt, potatoes, beef].map((i) => ({ ...i, stock: stock[i.id] ?? 0 })),
  recipes: [bakedPotato, tacoMeat],
  meals,
  purchases: [],
})

// Sunday Nov 15 2026 is shopping day; week is Mon 16 – Sun 22
const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']

describe('dates', () => {
  it('Sunday shopping covers through next Sunday', () => {
    expect(shoppingEnd('2026-11-15')).toBe('2026-11-22')
    expect(shoppingEnd('2026-11-18')).toBe('2026-11-22')
  })
  it('weeks run Monday to Sunday; on Sunday show the coming week', () => {
    expect(mondayOf('2026-11-22')).toBe('2026-11-16')
    expect(defaultWeekStart('2026-11-15')).toBe('2026-11-16')
    expect(defaultWeekStart('2026-11-18')).toBe('2026-11-16')
  })
})

describe('shopping list', () => {
  it('yogurt Mon–Fri with an empty fridge: buy 1 tub', () => {
    const data = base(week.slice(0, 5).map((d) => meal(d, 'breakfast', 'item', 'yog')))
    const list = shoppingList(data, '2026-11-15', '2026-11-22')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ short: 5, packages: 1 })
  })

  it('3 yogurt servings left and 5 planned: still buy 1 tub; with 8 left buy nothing', () => {
    const meals = week.slice(0, 5).map((d) => meal(d, 'breakfast', 'item', 'yog'))
    expect(shoppingList(base(meals, { yog: 3 }), '2026-11-15', '2026-11-22')[0].packages).toBe(1)
    expect(shoppingList(base(meals, { yog: 8 }), '2026-11-15', '2026-11-22')).toHaveLength(0)
  })

  it('baked potatoes Tue + Thu: one 4-serving bag, and none next week while 2 remain', () => {
    const meals = [meal(week[1], 'dinner', 'recipe', 'bp'), meal(week[3], 'dinner', 'recipe', 'bp')]
    expect(shoppingList(base(meals), '2026-11-15', '2026-11-22')[0].packages).toBe(1)
    expect(shoppingList(base(meals, { pot: 4 }), '2026-11-15', '2026-11-22')).toHaveLength(0)
  })

  it('taco meat 4 nights uses one 4-serving pack of beef', () => {
    const meals = week.slice(0, 4).map((d) => meal(d, 'dinner', 'recipe', 'taco'))
    expect(shoppingList(base(meals), '2026-11-15', '2026-11-22')[0]).toMatchObject({ item: { id: 'beef' }, packages: 1 })
  })

  it('9 yogurt days: first 8 covered by a full tub, 9th is "to buy"', () => {
    const days = [...week, '2026-11-23', '2026-11-24']
    const meals = days.map((d) => meal(d, 'breakfast', 'item', 'yog'))
    const { covered } = allocate(base(meals, { yog: 8 }), '2026-11-15', '2026-12-31')
    expect(meals.map((m) => covered[m.id])).toEqual([true, true, true, true, true, true, true, true, false])
  })
})

describe('eating and skipping', () => {
  it('past days are eaten automatically; "didn\'t eat it" puts servings back', () => {
    const meals = week.slice(0, 3).map((d) => meal(d, 'breakfast', 'item', 'yog'))
    let data = consumePastMeals(base(meals, { yog: 8 }), '2026-11-18') // Mon + Tue are past
    expect(data.items.find((i) => i.id === 'yog')!.stock).toBe(6)
    expect(data.meals.map((m) => m.status)).toEqual(['eaten', 'eaten', 'planned'])
    data = toggleSkipped(data, meals[1].id)
    expect(data.items.find((i) => i.id === 'yog')!.stock).toBe(7)
    data = toggleSkipped(data, meals[1].id)
    expect(data.items.find((i) => i.id === 'yog')!.stock).toBe(6)
  })

  it('never goes below zero', () => {
    const meals = week.slice(0, 3).map((d) => meal(d, 'breakfast', 'item', 'yog'))
    const data = consumePastMeals(base(meals, { yog: 1 }), '2026-11-20')
    expect(data.items.find((i) => i.id === 'yog')!.stock).toBe(0)
  })
})

describe('batch cooking', () => {
  it('cooking taco meat turns 4 beef servings into 4 cooked servings, which meals use first', () => {
    let k = 0
    const meals = week.slice(0, 2).map((d) => meal(d, 'dinner', 'recipe', 'taco'))
    let data = cookBatch(base(meals, { beef: 4 }), 'taco', () => `batch${k++}`, '2026-11-15')
    const batch = data.items.find((i) => i.batchOf === 'taco')!
    expect(batch.stock).toBe(4)
    expect(data.items.find((i) => i.id === 'beef')!.stock).toBe(0)
    expect(shoppingList(data, '2026-11-15', '2026-11-22')).toHaveLength(0)
    data = consumePastMeals(data, '2026-11-18')
    expect(data.items.find((i) => i.batchOf === 'taco')!.stock).toBe(2)
  })
})

describe('stock colors', () => {
  it('yellow under half a package, red at zero', () => {
    expect(stockLevel({ ...yogurt, stock: 5 })).toBe('ok')
    expect(stockLevel({ ...yogurt, stock: 3 })).toBe('low')
    expect(stockLevel({ ...yogurt, stock: 0 })).toBe('out')
  })
})

describe('eating a meal now', () => {
  it('takes servings out right away, and "did not eat it" puts them back', () => {
    const m = meal(week[0], 'breakfast', 'item', 'yog')
    const eaten = eatMeal(base([m], { yog: 3 }), m.id)
    expect(eaten.items.find((i) => i.id === 'yog')?.stock).toBe(2)
    expect(eaten.meals[0].status).toBe('eaten')
    const undone = toggleSkipped(eaten, m.id)
    expect(undone.items.find((i) => i.id === 'yog')?.stock).toBe(3)
    expect(undone.meals[0].status).toBe('skipped')
  })

  it('ignores untracked recipe lines', () => {
    const dip = { id: 'dip', name: 'Dip', makes: 2, ingredients: [{ itemId: 'beef', servings: 2 }, { servings: 1, text: 'salt' }] }
    const m = meal(week[0], 'dinner', 'recipe', 'dip')
    const data = { ...base([m], { beef: 4 }), recipes: [dip] }
    expect(eatMeal(data, m.id).items.find((i) => i.id === 'beef')?.stock).toBe(3)
  })
})

describe('pantry kinds', () => {
  const sauce = { id: 'sauce', name: 'Buffalo sauce', kind: 'staple' as const, location: 'fridge' as const, servingsPerPackage: 1, stock: 0 }
  const wings = { id: 'wings', name: 'Wings', makes: 1, ingredients: [{ itemId: 'beef', servings: 1 }, { itemId: 'sauce', servings: 1 }] }

  it('staples in a recipe are not counted and never go on the list as a shortfall', () => {
    const m = meal(week[0], 'dinner', 'recipe', 'wings')
    const data = { ...base([m], { beef: 4 }), items: [...base([], { beef: 4 }).items, sauce], recipes: [wings] }
    expect(allocate(data, '2026-11-15', '2026-11-22').covered[m.id]).toBe(true)
    expect(shoppingList(data, '2026-11-15', '2026-11-22')).toHaveLength(0)
    const eaten = eatMeal(data, m.id)
    expect(eaten.items.find((i) => i.id === 'sauce')?.stock).toBe(0)
    expect(eaten.items.find((i) => i.id === 'beef')?.stock).toBe(3)
  })

  it('staples and household are only "low" when marked by hand', () => {
    expect(stockLevel(sauce)).toBe('ok')
    expect(stockLevel({ ...sauce, low: true })).toBe('low')
    expect(stockLevel({ ...sauce, kind: 'household', low: true })).toBe('low')
  })
})

describe('serving vs. batch recipes', () => {
  const rolls = { id: 'rolls', name: 'Hawaiian rolls', location: 'pantry' as const, servingsPerPackage: 16, stock: 16 }
  const chicken = { id: 'chick', name: 'Rotisserie chicken', location: 'fridge' as const, servingsPerPackage: 4, stock: 4 }
  const sliders = {
    id: 'sliders', name: 'Buffalo chicken sliders', type: 'batch' as const, makes: 4, shelfLifeDays: 4,
    ingredients: [{ itemId: 'rolls', servings: 16 }, { itemId: 'chick', servings: 4 }],
  }
  const pasta = { id: 'pasta', name: 'Pasta', location: 'pantry' as const, servingsPerPackage: 4, stock: 4 }
  const pastaBowl = { id: 'pb', name: 'Pasta bowl', type: 'serving' as const, makes: 1, ingredients: [{ itemId: 'pasta', servings: 1 }] }
  const data = (meals: Meal[]): AppData => ({ items: [rolls, chicken, pasta], recipes: [sliders, pastaBowl], meals, purchases: [] })
  const cook = { ...meal(week[0], 'dinner', 'recipe', 'sliders'), batchId: 'b1', role: 'cook' as const }
  const wed = { ...meal(week[2], 'lunch', 'recipe', 'sliders'), batchId: 'b1', role: 'leftover' as const }
  const fri = { ...meal(week[4], 'dinner', 'recipe', 'sliders'), batchId: 'b1', role: 'leftover' as const }

  it('a serving recipe takes one serving each time; the rest stays', () => {
    const m = meal(week[0], 'dinner', 'recipe', 'pb')
    expect(eatMeal(data([m]), m.id).items.find((i) => i.id === 'pasta')?.stock).toBe(3)
  })

  it('cooking a batch uses up its ingredients and leftovers cover the picked days', () => {
    const d = data([cook, wed, fri])
    const { covered } = allocate(d, '2026-11-15', '2026-11-22')
    expect([covered[cook.id], covered[wed.id], covered[fri.id]]).toEqual([true, true, true])
    const after = consumePastMeals(d, '2026-11-19') // Mon cooked, Wed eaten
    expect(after.items.find((i) => i.id === 'rolls')?.stock).toBe(0)
    expect(after.items.find((i) => i.id === 'chick')?.stock).toBe(0)
    const lo = after.items.find((i) => i.batchId === 'b1')!
    expect(lo).toMatchObject({ stock: 2, useBy: '2026-11-20', batchOf: 'sliders' })
  })

  it('without the ingredients, the cook day and its leftovers are all "to buy"', () => {
    const d = { ...data([cook, wed]), items: [{ ...rolls, stock: 0 }, chicken, pasta] }
    const { covered } = allocate(d, '2026-11-15', '2026-11-22')
    expect([covered[cook.id], covered[wed.id]]).toEqual([false, false])
    expect(shoppingList(d, '2026-11-15', '2026-11-22')).toEqual([expect.objectContaining({ item: expect.objectContaining({ id: 'rolls' }), packages: 1 })])
  })

  it('"didn\'t eat it" on a cooked batch puts the ingredients back and removes the leftovers', () => {
    let d = consumePastMeals(data([cook, wed]), '2026-11-17')
    d = toggleSkipped(d, cook.id)
    expect(d.items.find((i) => i.batchId === 'b1')).toBeUndefined()
    expect(d.items.find((i) => i.id === 'rolls')?.stock).toBe(16)
    // The leftovers never existed, so Wednesday's leftover meal can't be eaten.
    d = consumePastMeals(d, '2026-11-19')
    expect(d.meals.find((m) => m.id === wed.id)?.status).toBe('skipped')
  })
})

describe('"didn\'t eat" and the batch alert', () => {
  const rolls = { id: 'rolls', name: 'Rolls', location: 'pantry' as const, servingsPerPackage: 16, stock: 16 }
  const sliders = { id: 'sliders', name: 'Sliders', type: 'batch' as const, makes: 4, shelfLifeDays: 4, ingredients: [{ itemId: 'rolls', servings: 16 }] }
  const cook = { ...meal(week[0], 'dinner', 'recipe', 'sliders'), batchId: 'b1', role: 'cook' as const }
  const tue = { ...meal(week[1], 'lunch', 'recipe', 'sliders'), batchId: 'b1', role: 'leftover' as const }
  const wed = { ...meal(week[2], 'dinner', 'recipe', 'sliders'), batchId: 'b1', role: 'leftover' as const }
  const data = (): AppData => ({ items: [rolls, yogurt], recipes: [sliders], meals: [cook, tue, wed], purchases: [] })

  it('a skipped serving meal leaves the pantry alone and does not roll over', () => {
    const m = meal(week[0], 'breakfast', 'item', 'yog')
    const d = skipMeal({ ...data(), items: [{ ...yogurt, stock: 3 }], meals: [m] }, m.id)
    expect(d.meals[0].status).toBe('skipped')
    expect(consumePastMeals(d, '2026-11-20').items[0].stock).toBe(3)
  })

  it('skipping a batch flags the later days that depended on it', () => {
    expect(brokenBatches(data(), '2026-11-16')).toHaveLength(0)
    const d = skipMeal(data(), cook.id)
    const [b] = brokenBatches(d, '2026-11-16')
    expect(b.leftovers.map((m) => m.id)).toEqual([tue.id, wed.id])
    expect(d.items.find((i) => i.id === 'rolls')?.stock).toBe(16)
  })

  it('"make it tomorrow" cooks at the first leftover meal; the rest become its leftovers', () => {
    const d = remakeBatch(skipMeal(data(), cook.id), 'b1', 'b2', '2026-11-16')
    expect(brokenBatches(d, '2026-11-16')).toHaveLength(0)
    expect(d.meals.find((m) => m.id === tue.id)).toMatchObject({ role: 'cook', batchId: 'b2' })
    expect(d.meals.find((m) => m.id === wed.id)).toMatchObject({ role: 'leftover', batchId: 'b2' })
    expect(allocate(d, '2026-11-16', '2026-11-22').covered[wed.id]).toBe(true)
  })

  it('or the leftover meals can be cleared', () => {
    const d = dropLeftovers(skipMeal(data(), cook.id), 'b1', '2026-11-16')
    expect(d.meals.map((m) => m.id)).toEqual([cook.id])
  })
})
