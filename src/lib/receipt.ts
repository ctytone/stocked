import type { AppData, Item, ItemKind, Location, Purchase } from './types'
import { addDays, mondayOf } from './dates'
import { guessLocation, isStaple } from './ingredients'
import { isCounted, round } from './planner'

export const STORES = ['Publix', 'Food Lion', 'Costco', 'Other'] as const

/** One item line read off a receipt. */
export interface ReceiptLine {
  name: string
  quantity: number
  /** Dollars paid for the whole line */
  price: number
}

const SKIP =
  /\b(sub\s*total|total|tax|balance|change|cash|visa|mastercard|amex|discover|debit|credit|card|tend(er)?|payment|auth|approval|ref\s*#|account|you saved|savings|saved|points|rewards|member|thank|receipt|cashier|store\s*#|items? sold|bottle deposit|crv)\b/i
const PRICE_AT_END = /(-?\d{1,4}\.\d{2})(-)?\s*[A-Z*]{0,2}\s*$/
const QTY_AT = /^\s*(\d+)\s*@\s*\d*\.?\d+/

/**
 * Read pasted receipt text: one item per line ending in a price. Totals, tax and payment lines are skipped;
 * a discount line ("1.00-" or "-1.00") comes off the item above it; "2 @ 3.99" sets that item's quantity.
 */
export function parseReceiptText(text: string): ReceiptLine[] {
  const out: ReceiptLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const qty = line.match(QTY_AT)
    if (qty && out.length) {
      out[out.length - 1].quantity = Number(qty[1])
      continue
    }
    if (SKIP.test(line)) continue
    const m = line.match(PRICE_AT_END)
    if (!m) continue
    const amount = Number(m[1])
    const discount = amount < 0 || m[2] === '-'
    const name = cleanReceiptName(line.slice(0, m.index))
    if (discount) {
      if (out.length) out[out.length - 1].price = round(Math.max(0, out[out.length - 1].price - Math.abs(amount)))
      continue
    }
    if (!/[a-z]{2}/i.test(name)) continue
    out.push({ name, quantity: 1, price: amount })
  }
  return out
}

/** "1234567 KS CHKN BRST  " -> "KS CHKN BRST": what's remembered to recognize a product next time. */
export function cleanReceiptName(s: string): string {
  return s
    .replace(/^\s*[EF]?\s*\d{4,}\s+/, '') // Costco / club item numbers
    .replace(/\s+\d+(\.\d+)?\s*(lb|lbs|oz|kg)\s*@.*$/i, '')
    .replace(/[^\w&'%/ .-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

const ABBREV: Record<string, string> = {
  CHKN: 'chicken', CHK: 'chicken', BRST: 'breast', BNLS: 'boneless', SKNLS: 'skinless', GRD: 'ground', GRND: 'ground',
  BF: 'beef', TKY: 'turkey', TRKY: 'turkey', PRK: 'pork', SAUS: 'sausage', BCN: 'bacon', ORG: 'organic', ORGNC: 'organic',
  YGT: 'yogurt', YOG: 'yogurt', YOGRT: 'yogurt', GRK: 'greek', MLK: 'milk', CHS: 'cheese', SHRD: 'shredded', SHR: 'shredded',
  CHED: 'cheddar', MOZZ: 'mozzarella', BTR: 'butter', BRD: 'bread', WHT: 'white', WW: 'whole wheat', TORT: 'tortillas',
  PB: 'peanut butter', SCE: 'sauce', VEG: 'vegetables', VEGS: 'vegetables', FRZ: 'frozen', FZN: 'frozen', BAN: 'bananas',
  POT: 'potatoes', POTS: 'potatoes', TOM: 'tomatoes', LTC: 'lettuce', APPL: 'apples', STRAWB: 'strawberries',
  CRM: 'cream', SR: 'sour', EGG: 'eggs', EGGS: 'eggs', LG: 'large', DZ: 'dozen', OJ: 'orange juice', JC: 'juice',
  PPR: 'paper', TWL: 'towels', TWLS: 'towels', TP: 'toilet paper', BTH: 'bath', TISS: 'tissue', DET: 'detergent',
  LNDRY: 'laundry', DSH: 'dish', SP: 'soap', TRSH: 'trash', BGS: 'bags', HAW: 'hawaiian', RLS: 'rolls', ROTIS: 'rotisserie',
  ROTISS: 'rotisserie', BUFF: 'buffalo', WNG: 'wing', WNGS: 'wings', PSTA: 'pasta', SPAG: 'spaghetti', MAR: 'marinara',
}
/** Store-brand prefixes that don't help name the product. */
const BRANDS = new Set(['GV', 'PUB', 'PBX', 'KS', 'KIRK', 'FL', 'FDLN', 'HT', 'MM', 'SS', 'TT'])

/** A readable guess at a messy receipt name: "GV CHKN BRST" -> "Chicken breast". You fix it on the confirm screen. */
export function guessProductName(receiptName: string): string {
  const words = receiptName.split(/\s+/).filter(Boolean)
  const kept = words.filter((w, i) => !(i === 0 && BRANDS.has(w)))
  const s = kept
    .map((w) => ABBREV[w] ?? w.toLowerCase())
    .join(' ')
    .replace(/\b\d+(ct|pk|oz|lb|z|rl|roll|rolls)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return s ? s[0].toUpperCase() + s.slice(1) : receiptName
}

const HOUSEHOLD =
  /\b(paper|towels?|napkins?|toilet|tissue|soap|detergent|laundry|bleach|cleaner|wipes|sponges?|trash|garbage|bags|foil|plastic wrap|batteries|shampoo|toothpaste|deodorant|razor|light ?bulb)\b/i
const STAPLE =
  /\b(sauce|ketchup|mustard|mayo|mayonnaise|dressing|ranch|vinegar|syrup|honey|spice|seasoning|salt|pepper|oil|flour|sugar|baking)\b/i

export function guessKind(name: string): ItemKind {
  if (HOUSEHOLD.test(name)) return 'household'
  if (STAPLE.test(name) || isStaple(name)) return 'staple'
  return 'food'
}

/** The item this receipt name was bought as before, if any. */
export function findByReceiptName(items: Item[], receiptName: string): { item: Item; servings: number } | undefined {
  for (const item of items) {
    const hit = item.receiptNames?.find((r) => r.name === receiptName)
    if (hit) return { item, servings: hit.servings }
  }
  return undefined
}

/** A receipt line after the confirm screen. */
export interface ConfirmedLine {
  receiptName: string
  /** Existing pantry item, or missing to create one. */
  itemId?: string
  /** For a new item */
  name: string
  kind: ItemKind
  location?: Location
  /** Servings in one package of this product (food only). */
  servings: number
  quantity: number
  price: number
}

/**
 * Put a confirmed receipt into the pantry: food gains servings, staples and household stop being "low",
 * each receipt name is remembered with its servings, and prices are saved.
 */
export function applyReceipt(
  data: AppData,
  lines: ConfirmedLine[],
  meta: { date: string; store: string },
  newId: () => string,
): AppData {
  const items: Item[] = data.items.map((i) => (i.receiptNames ? { ...i, receiptNames: i.receiptNames.map((r) => ({ ...r })) } : { ...i }))
  const purchases: Purchase[] = []
  for (const l of lines) {
    let item = l.itemId ? items.find((i) => i.id === l.itemId) : undefined
    const food = (item ? isCounted(item) : l.kind === 'food')
    const spp = food && l.servings > 0 ? l.servings : 1
    if (!item) {
      item = {
        id: newId(), name: l.name.trim() || guessProductName(l.receiptName), kind: l.kind,
        location: l.kind === 'household' ? 'pantry' : (l.location ?? guessLocation(l.name)),
        servingsPerPackage: spp, stock: 0,
      }
      items.push(item)
    }
    const names = item.receiptNames ?? []
    const known = names.find((r) => r.name === l.receiptName)
    if (known) known.servings = spp
    else names.push({ name: l.receiptName, servings: spp })
    item.receiptNames = names
    const qty = l.quantity > 0 ? l.quantity : 1
    const servings = food ? round(qty * spp) : 0
    if (food) item.stock = round(item.stock + servings)
    else item.low = undefined
    if (l.price > 0) item.lastPrice = round(l.price / qty)
    purchases.push({
      id: newId(), itemId: item.id, packages: qty, date: meta.date, servings,
      price: l.price > 0 ? l.price : undefined, store: meta.store,
    })
  }
  return { ...data, items, purchases: [...data.purchases, ...purchases].slice(-MAX_PURCHASES) }
}

/** Enough history for a few months of weekly spending. */
export const MAX_PURCHASES = 2000

/** Dollars spent per week (Mon–Sun), newest first, for the last `weeks` weeks. */
export function weeklySpending(purchases: Purchase[], today: string, weeks = 6): { monday: string; total: number }[] {
  const out: { monday: string; total: number }[] = []
  const thisMonday = mondayOf(today)
  for (let w = 0; w < weeks; w++) {
    const monday = addDays(thisMonday, -7 * w)
    const sunday = addDays(monday, 6)
    const total = purchases.filter((p) => p.price && p.date >= monday && p.date <= sunday).reduce((s, p) => s + (p.price ?? 0), 0)
    out.push({ monday, total: round(total) })
  }
  return out
}

/** Estimated cost of buying `packages` of an item, from the last price paid. */
export function estimate(item: Item, packages: number): number | undefined {
  return item.lastPrice ? round(item.lastPrice * packages) : undefined
}

export function money(n: number): string {
  return `$${n.toFixed(2)}`
}

/** A sample receipt for trying the confirm screen without a photo. */
export const SAMPLE_RECEIPT = `PUBLIX SUPER MARKETS
GV CHKN BRST          7.99 F
PUB GRK YGT 32OZ      5.00 F
  2 @ 2.50
KINGS HAW RLS 16CT    5.00 F
PROMOTION             1.00-
FRANKS BUFF SCE       3.49 F
BNTY PPR TWLS 6RL    12.99 T
SUBTOTAL             36.76
TAX                   0.91
TOTAL                37.67
VISA                 37.67`
