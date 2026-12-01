import { describe, expect, it } from 'vitest'
import type { AppData } from './types'
import {
  SAMPLE_RECEIPT, applyReceipt, cleanReceiptName, estimate, findByReceiptName, guessKind, guessProductName,
  parseReceiptText, weeklySpending,
} from './receipt'

describe('reading receipt text', () => {
  it('keeps item lines, skips totals and payment, applies discounts and quantities', () => {
    expect(parseReceiptText(SAMPLE_RECEIPT)).toEqual([
      { name: 'GV CHKN BRST', quantity: 1, price: 7.99 },
      { name: 'PUB GRK YGT 32OZ', quantity: 2, price: 5 },
      { name: 'KINGS HAW RLS 16CT', quantity: 1, price: 4 },
      { name: 'FRANKS BUFF SCE', quantity: 1, price: 3.49 },
      { name: 'BNTY PPR TWLS 6RL', quantity: 1, price: 12.99 },
    ])
  })

  it('drops Costco item numbers from names', () => {
    expect(cleanReceiptName('1234567 KS ROTISS CHKN')).toBe('KS ROTISS CHKN')
    expect(parseReceiptText('E 1234567 KS ROTISS CHKN 4.99 E')[0]).toMatchObject({ name: 'KS ROTISS CHKN', price: 4.99 })
  })
})

describe('naming and kinds', () => {
  it('guesses a readable name and the kind', () => {
    expect(guessProductName('GV CHKN BRST')).toBe('Chicken breast')
    expect(guessProductName('PUB GRK YGT 32OZ')).toBe('Greek yogurt')
    expect(guessKind(guessProductName('BNTY PPR TWLS 6RL'))).toBe('household')
    expect(guessKind(guessProductName('FRANKS BUFF SCE'))).toBe('staple')
    expect(guessKind('Chicken breast')).toBe('food')
  })
})

describe('applying a confirmed receipt', () => {
  const base = (): AppData => ({
    items: [
      { id: 'chick', name: 'Chicken breast', location: 'fridge', servingsPerPackage: 4, stock: 1 },
      { id: 'sauce', name: 'Buffalo sauce', kind: 'staple', location: 'fridge', servingsPerPackage: 1, stock: 0, low: true },
    ],
    recipes: [], meals: [], purchases: [],
  })
  let n = 0
  const id = () => `id${n++}`

  it('adds servings, remembers the receipt name with its servings, saves prices, clears "low"', () => {
    const d = applyReceipt(base(), [
      { receiptName: 'KS CHKN BRST', itemId: 'chick', name: '', kind: 'food', servings: 12, quantity: 1, price: 19.99 },
      { receiptName: 'FRANKS BUFF SCE', itemId: 'sauce', name: '', kind: 'staple', servings: 1, quantity: 1, price: 3.49 },
      { receiptName: 'PUB GRK YGT', name: 'Greek yogurt', kind: 'food', servings: 8, quantity: 2, price: 10 },
    ], { date: '2026-11-15', store: 'Costco' }, id)
    const chick = d.items.find((i) => i.id === 'chick')!
    expect(chick.stock).toBe(13) // Costco pack: 12 servings, even though the item's usual pack is 4
    expect(chick.lastPrice).toBe(19.99)
    expect(findByReceiptName(d.items, 'KS CHKN BRST')).toMatchObject({ item: { id: 'chick' }, servings: 12 })
    expect(d.items.find((i) => i.id === 'sauce')?.low).toBeUndefined()
    const yog = d.items.find((i) => i.name === 'Greek yogurt')!
    expect(yog).toMatchObject({ stock: 16, servingsPerPackage: 8, lastPrice: 5 })
    expect(d.purchases).toHaveLength(3)
    expect(estimate(yog, 3)).toBe(15)
  })

  it('adds up weekly spending from receipt prices', () => {
    const d = applyReceipt(base(), [
      { receiptName: 'A', itemId: 'chick', name: '', kind: 'food', servings: 4, quantity: 1, price: 8 },
    ], { date: '2026-11-15', store: 'Publix' }, id) // Sunday: belongs to the week of Mon Nov 9
    const d2 = applyReceipt(d, [
      { receiptName: 'A', itemId: 'chick', name: '', kind: 'food', servings: 4, quantity: 2, price: 16 },
    ], { date: '2026-11-19', store: 'Publix' }, id)
    expect(weeklySpending(d2.purchases, '2026-11-20', 2)).toEqual([
      { monday: '2026-11-16', total: 16 },
      { monday: '2026-11-09', total: 8 },
    ])
  })
})
