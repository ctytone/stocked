import { describe, expect, it } from 'vitest'
import type { AppData, Meal } from './types'
import { cookBatch, eatNow, mealAt, missingFor, stockLevel, suits, undoMeal } from './planner'
import { mondayOf } from './dates'

const yogurt = { id: 'yog', name: 'Yogurt', location: 'fridge' as const, servingsPerPackage: 8, stock: 0 }
const potatoes = { id: 'pot', name: 'Potatoes', location: 'pantry' as const, servingsPerPackage: 4, stock: 0 }
const beef = { id: 'beef', name: 'Ground beef', location: 'fridge' as const, servingsPerPackage: 4, stock: 0 }
const bakedPotato = { id: 'bp', name: 'Baked potato', makes: 1, ingredients: [{ itemId: 'pot', servings: 1 }] }
const tacoMeat = { id: 'taco', name: 'Taco meat', makes: 4, ingredients: [{ itemId: 'beef', servings: 4 }] }

const base = (meals: Meal[], stock: Record<string, number> = {}): AppData => ({
  items: [yogurt, potatoes, beef].map((i) => ({ ...i, stock: stock[i.id] ?? 0 })),
  recipes: [bakedPotato, tacoMeat],
  meals,
  purchases: [],
})

describe('dates', () => {
  it('weeks run Monday to Sunday', () => {
    expect(mondayOf('2026-11-22')).toBe('2026-11-16')
    expect(mondayOf('2026-11-16')).toBe('2026-11-16')
  })
})

describe('batch cooking', () => {
  it('cooking taco meat turns 4 beef servings into 4 leftovers with a use-by day', () => {
    const data = cookBatch(base([], { beef: 4 }), 'taco', () => 'b', '2026-11-15')
    expect(data.items.find((i) => i.id === 'beef')?.stock).toBe(0)
    expect(data.items.find((i) => i.batchOf === 'taco')).toMatchObject({ stock: 4, useBy: '2026-11-19' })
  })
})

describe('stock colors', () => {
  it('yellow under half a package, red at zero', () => {
    expect(stockLevel({ ...yogurt, stock: 5 })).toBe('ok')
    expect(stockLevel({ ...yogurt, stock: 3 })).toBe('low')
    expect(stockLevel({ ...yogurt, stock: 0 })).toBe('out')
  })
})

describe("today: what's for this meal", () => {
  const tap = { id: 't1', date: '2026-11-16', meal: 'dinner' as const, kind: 'recipe' as const }
  const stockOf = (d: AppData, id: string) => d.items.find((i) => i.id === id)?.stock

  it('the clock picks the meal; nothing between or outside the ranges', () => {
    expect(['04:59', '05:00', '10:59', '11:00', '16:00', '23:00'].map((t) => mealAt(t)))
      .toEqual([undefined, 'breakfast', 'breakfast', 'lunch', 'dinner', undefined])
  })
  it('uses your own ranges, including a gap, an overlap and one past midnight', () => {
    const mine = { breakfast: { from: '10:00', to: '12:00' }, lunch: { from: '11:00', to: '15:00' }, dinner: { from: '20:00', to: '01:00' } }
    expect(['09:00', '11:30', '12:00', '17:00', '23:30', '00:30', '01:00'].map((t) => mealAt(t, mine)))
      .toEqual([undefined, 'breakfast', 'lunch', undefined, 'dinner', 'dinner', undefined])
  })
  it('a labeled recipe is only offered for its meals; no labels means any', () => {
    expect([suits({ meals: ['dinner'] }, 'dinner'), suits({ meals: ['dinner'] }, 'breakfast')]).toEqual([true, false])
    expect([suits({}, 'breakfast'), suits({ meals: [] }, 'extra')]).toEqual([true, true])
  })
  it('says what is missing; a batch needs enough for the whole batch', () => {
    const { items } = base([], { pot: 1, beef: 3 })
    expect(missingFor(bakedPotato, items)).toEqual([])
    expect(missingFor(tacoMeat, items).map((i) => i.id)).toEqual(['beef'])
  })
  it('a tap takes servings out, undo puts them back and forgets the meal', () => {
    const before = base([], { pot: 2 })
    const after = eatNow(before, { ...tap, refId: 'bp' }, 'b')
    expect(stockOf(after, 'pot')).toBe(1)
    expect(after.meals[0].status).toBe('eaten')
    expect(undoMeal(after, 't1')).toEqual(before)
  })
  it('a batch recipe leaves leftovers, and undo removes them', () => {
    const before = base([], { beef: 4 })
    const after = eatNow(before, { ...tap, refId: 'taco' }, 'b')
    expect(stockOf(after, 'beef')).toBe(0)
    expect(stockOf(after, 'lo-b')).toBe(3)
    expect(undoMeal(after, 't1')).toEqual(before)
  })
  it('one thing from the pantry takes one serving', () => {
    const after = eatNow(base([], { yog: 3 }), { ...tap, kind: 'item', refId: 'yog' }, 'b')
    expect(stockOf(after, 'yog')).toBe(2)
  })
  it('never goes below zero, and undo puts back only what was taken', () => {
    const chili = { id: 'chili', name: 'Chili', makes: 1, ingredients: [{ itemId: 'beef', servings: 3 }] }
    const before = { ...base([], { beef: 1 }), recipes: [chili] }
    const after = eatNow(before, { ...tap, refId: 'chili' }, 'b')
    expect(stockOf(after, 'beef')).toBe(0)
    expect(undoMeal(after, 't1')).toEqual(before)
  })
})

describe('pantry kinds', () => {
  const sauce = { id: 'sauce', name: 'Buffalo sauce', kind: 'staple' as const, location: 'fridge' as const, servingsPerPackage: 1, stock: 0 }
  const wings = { id: 'wings', name: 'Wings', makes: 1, ingredients: [{ itemId: 'beef', servings: 1 }, { itemId: 'sauce', servings: 1 }, { servings: 1, text: 'salt' }] }

  it('staples and untracked lines are never missing and never counted down', () => {
    const data = { ...base([], { beef: 4 }), items: [...base([], { beef: 4 }).items, sauce], recipes: [wings] }
    expect(missingFor(wings, data.items)).toEqual([])
    const after = eatNow(data, { id: 't1', date: '2026-11-16', meal: 'extra', kind: 'recipe', refId: 'wings' }, 'b')
    expect(after.items.find((i) => i.id === 'sauce')?.stock).toBe(0)
    expect(after.items.find((i) => i.id === 'beef')?.stock).toBe(3)
  })

  it('staples and household are only "low" when marked by hand', () => {
    expect(stockLevel(sauce)).toBe('ok')
    expect(stockLevel({ ...sauce, low: true })).toBe('low')
    expect(stockLevel({ ...sauce, kind: 'household', low: true })).toBe('low')
  })
})
