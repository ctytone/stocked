import { useState } from 'react'
import { useStore } from '../store'
import { ReceiptSheet } from '../components/ReceiptSheet'
import { estimate, money, weeklySpending } from '../lib/receipt'
import type { Item } from '../lib/types'
import { fmt, isCounted, kindOf, shoppingList, stockLevel } from '../lib/planner'
import { addDays, label, shoppingEnd, todayKey } from '../lib/dates'

/** The list builds itself: what planned meals need minus the pantry, plus staples and household marked low. */
export function ShopScreen() {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const meals = useStore((s) => s.meals)
  const purchases = useStore((s) => s.purchases)
  const { buy, undoPurchase } = useStore.getState()
  const today = todayKey()
  const end = shoppingEnd(today)
  const lines = shoppingList({ items, recipes, meals, purchases }, today, end)
  const needed = new Set(lines.map((l) => l.item.id))
  const marked = items.filter((i) => !isCounted(i) && i.low).sort((a, b) => kindOf(a).localeCompare(kindOf(b)) || a.name.localeCompare(b.name))
  const boughtToday = purchases.filter((p) => p.date === today).reverse()
  const runningLow = items.filter((i) => isCounted(i) && !i.batchOf && !needed.has(i.id) && stockLevel(i) !== 'ok')
  const count = lines.length + marked.length
  const [scanning, setScanning] = useState(false)
  // Estimated cost from prices paid before; items never bought with a receipt have no price yet.
  const costs = [...lines.map((l) => estimate(l.item, l.packages)), ...marked.map((i) => estimate(i, 1))]
  const estTotal = costs.reduce<number>((s, c) => s + (c ?? 0), 0)
  const unpriced = costs.filter((c) => c === undefined).length
  // Weeks since the first receipt with prices (no $0 rows from before you started).
  const firstPriced = purchases.find((p) => p.price)?.date
  const weeks = weeklySpending(purchases, today).filter((w) => firstPriced && addDays(w.monday, 6) >= firstPriced)
  const spent = weeks.some((w) => w.total > 0)

  return (
    <>
      <header className="top">
        <div className="top-title">
          <h1>Shopping list</h1>
          <p className="muted">
            {count > 0 ? `${count} thing${count === 1 ? '' : 's'} · ` : ''}meals planned through{' '}
            {label(end, { weekday: 'long', month: 'short', day: 'numeric' })}
          </p>
        </div>
      </header>

      <div className="toolbar">
        <button className="btn primary" onClick={() => setScanning(true)}>Scan a receipt</button>
      </div>

      {count > 0 && estTotal > 0 && (
        <p className="estimate">
          Estimated <strong>{money(estTotal)}</strong>
          {unpriced > 0 && <span className="muted"> · {unpriced} item{unpriced === 1 ? '' : 's'} without a price yet</span>}
        </p>
      )}

      {count === 0 && (
        <div className="empty surface">
          <p>
            <strong>Nothing to buy.</strong> Your pantry covers every meal planned through {label(end, { weekday: 'long' })},
            and nothing is marked low.
          </p>
        </div>
      )}

      {lines.length > 0 && (
        <section>
          <h2 className="section-label">For your meals</h2>
          <div className="surface list">
            {lines.map(({ item, short, packages }) => (
              <label key={item.id} className="shop-row">
                <input type="checkbox" checked={false} onChange={() => buy(item.id, packages)} />
                <span className="shop-main">
                  <span className="shop-name">{item.name}</span>
                  <span className="muted">
                    Buy {packages} ({fmt(packages * item.servingsPerPackage)} servings) · you need {fmt(short)} more
                  </span>
                </span>
                {estimate(item, packages) !== undefined && <span className="cost">~{money(estimate(item, packages)!)}</span>}
                <span className="loc">{item.location}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {marked.length > 0 && (
        <section>
          <h2 className="section-label">Marked low</h2>
          <div className="surface list">
            {marked.map((it) => (
              <label key={it.id} className="shop-row">
                <input type="checkbox" checked={false} onChange={() => buy(it.id, 1)} />
                <span className="shop-main">
                  <span className="shop-name">{it.name}</span>
                  <span className="muted">{kindOf(it) === 'household' ? 'Household' : 'Staple'}</span>
                </span>
                {it.lastPrice !== undefined && <span className="cost">~{money(it.lastPrice)}</span>}
              </label>
            ))}
          </div>
        </section>
      )}
      {count > 0 && <p className="hint">Checking an item adds it to your pantry. Scanning the receipt does the same, with prices.</p>}

      {boughtToday.length > 0 && (
        <section>
          <h2 className="section-label">Bought today</h2>
          <div className="surface list">
            {boughtToday.map((p) => {
              const it = items.find((i) => i.id === p.itemId)
              return (
                <div key={p.id} className="shop-row done">
                  <span className="check">✓</span>
                  <span className="shop-main">
                    <span className="shop-name">{it?.name ?? 'Deleted item'}</span>
                    <span className="muted">{boughtLine(it, p.packages)}</span>
                  </span>
                  <button className="btn ghost small" onClick={() => undoPurchase(p.id)}>Undo</button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {runningLow.length > 0 && (
        <section>
          <h2 className="section-label">Running low (not needed this week)</h2>
          <div className="surface list">
            {runningLow.map((it) => (
              <div key={it.id} className="shop-row">
                <span className={`dot ${stockLevel(it)}`} />
                <span className="shop-main">
                  <span className="shop-name">{it.name}</span>
                  <span className="muted">{stockLevel(it) === 'out' ? 'Out' : `${fmt(it.stock)} servings left`}</span>
                </span>
                <button className="btn ghost small" onClick={() => buy(it.id, 1)}>Bought 1</button>
              </div>
            ))}
          </div>
        </section>
      )}
      {spent && (
        <section>
          <h2 className="section-label">Spending</h2>
          <div className="surface list">
            {weeks.map((w, i) => (
              <div key={w.monday} className="shop-row">
                <span className="shop-main">
                  <span className="shop-name">{i === 0 ? 'This week' : i === 1 ? 'Last week' : `Week of ${label(w.monday, { month: 'short', day: 'numeric' })}`}</span>
                </span>
                <span className="cost">{money(w.total)}</span>
              </div>
            ))}
          </div>
          <p className="hint">From receipt prices.</p>
        </section>
      )}

      {scanning && <ReceiptSheet onClose={() => setScanning(false)} />}
    </>
  )
}

function boughtLine(it: Item | undefined, packages: number): string {
  if (it && !isCounted(it)) return 'Restocked'
  return `${packages} package${packages > 1 ? 's' : ''} added to pantry`
}
