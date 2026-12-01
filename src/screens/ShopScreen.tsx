import { useStore } from '../store'
import type { Item } from '../lib/types'
import { fmt, isCounted, kindOf, shoppingList, stockLevel } from '../lib/planner'
import { label, shoppingEnd, todayKey } from '../lib/dates'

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
              </label>
            ))}
          </div>
        </section>
      )}
      {count > 0 && <p className="hint">Checking an item adds it to your pantry. Scanning the receipt does the same.</p>}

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
    </>
  )
}

function boughtLine(it: Item | undefined, packages: number): string {
  if (it && !isCounted(it)) return 'No longer marked low'
  return `${packages} package${packages > 1 ? 's' : ''} added to pantry`
}
