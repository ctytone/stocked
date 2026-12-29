import { useState } from 'react'
import { useStore } from '../store'
import { ReceiptSheet } from '../components/ReceiptSheet'
import { estimate, money, weeklySpending } from '../lib/receipt'
import type { Item } from '../lib/types'
import { fmt, isCounted, kindOf, stockLevel } from '../lib/planner'
import { addDays, label, todayKey } from '../lib/dates'

/** The list builds itself: food that's out or low, plus staples and household marked low. */
export function ShopScreen() {
  const items = useStore((s) => s.items)
  const purchases = useStore((s) => s.purchases)
  const { buy, undoPurchase } = useStore.getState()
  const today = todayKey()
  const food = items.filter((i) => isCounted(i) && !i.batchOf).sort((a, b) => a.name.localeCompare(b.name))
  const out = food.filter((i) => stockLevel(i) === 'out')
  const low = food.filter((i) => stockLevel(i) === 'low')
  const marked = items.filter((i) => !isCounted(i) && i.low).sort((a, b) => kindOf(a).localeCompare(kindOf(b)) || a.name.localeCompare(b.name))
  const boughtToday = purchases.filter((p) => p.date === today).reverse()
  const count = out.length + low.length + marked.length
  const [scanning, setScanning] = useState(false)
  // Estimated cost from prices paid before; items never bought with a receipt have no price yet.
  const costs = [...out, ...low, ...marked].map((i) => estimate(i, 1))
  const estTotal = costs.reduce<number>((s, c) => s + (c ?? 0), 0)
  const unpriced = costs.filter((c) => c === undefined).length
  // Weeks since the first receipt with prices (no $0 rows from before you started).
  const firstPriced = purchases.find((p) => p.price)?.date
  const weeks = weeklySpending(purchases, today).filter((w) => firstPriced && addDays(w.monday, 6) >= firstPriced)
  const spent = weeks.some((w) => w.total > 0)

  return (
    <>
      <header className="top">
        <h1>Shopping</h1>
        <p className="muted">
          {count > 0 ? `${count} thing${count === 1 ? '' : 's'} out or running low` : "What's out or running low"}
        </p>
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
            <strong>Nothing to buy.</strong> No food is out or low, and nothing is marked low.
          </p>
        </div>
      )}

      {[{ title: 'Out', list: out }, { title: 'Running low', list: low }].map(({ title, list }) => list.length > 0 && (
        <section key={title}>
          <h2 className="section-label">{title}</h2>
          <div className="surface list">
            {list.map((it) => (
              <label key={it.id} className="shop-row">
                <input type="checkbox" checked={false} onChange={() => buy(it.id, 1)} />
                <span className="shop-main">
                  <span className="shop-name">{it.name}</span>
                  <span className="muted">{fmt(it.stock)} left · a package adds {fmt(it.servingsPerPackage)}</span>
                </span>
                {it.lastPrice !== undefined && <span className="cost">~{money(it.lastPrice)}</span>}
                <span className="loc">{it.location}</span>
              </label>
            ))}
          </div>
        </section>
      ))}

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
