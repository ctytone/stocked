import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { Meal, MealType } from '../lib/types'
import { MEAL_LABEL, MEAL_TYPES } from '../lib/types'
import { fmt, isCounted, isExpired, mealAt, missingFor, recipeType, suits } from '../lib/planner'
import { label, todayKey } from '../lib/dates'
import { useUi } from '../ui'
import { Sheet } from '../components/Sheet'
import { Icon } from '../components/Icon'

/** The current time, refreshed while the app stays open and when it comes back on screen. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setInterval(update, 10_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return now
}

function useMealName() {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  return (m: Meal) => (m.kind === 'recipe' ? recipes : items).find((x) => x.id === m.refId)?.name ?? 'Deleted'
}

const eatenAt = (meals: Meal[], date: string, meal: MealType) =>
  meals.filter((m) => m.date === date && m.meal === meal && m.status === 'eaten')

export function TodayScreen() {
  const meals = useStore((s) => s.meals)
  const mealName = useMealName()
  const now = useNow()
  const today = todayKey()
  const mealTimes = useStore((s) => s.mealTimes)
  const current = mealAt(now.toTimeString().slice(0, 5), mealTimes)
  // The checklist goes first only while there's nothing to eat yet.
  const brandNew = useStore((s) => s.items.length + s.recipes.length === 0)
  const [open, setOpen] = useState<MealType | null>(null)

  return (
    <>
      {brandNew && <GettingStarted />}
      <div className="today">
        <header className="top">
          <h1>{now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</h1>
        </header>

        <section className="day surface">
          <h2 className="day-head">
            {label(today, { weekday: 'long' })}
            <span className="muted"> {label(today, { month: 'long', day: 'numeric' })}</span>
          </h2>
          {MEAL_TYPES.map((mt) => {
            const names = eatenAt(meals, today, mt).map(mealName).join(', ')
            return (
              <button key={mt} className={`slot ${names ? 'eaten' : 'empty-slot'}`} onClick={() => setOpen(mt)}>
                <span className="slot-label">
                  {MEAL_LABEL[mt]}
                  {mt === current && <span className="pill">Now</span>}
                </span>
                <span className="slot-name">{names || '+ Add'}</span>
              </button>
            )
          })}
        </section>
      </div>
      {!brandNew && <GettingStarted />}

      {open && <MealSheet meal={open} date={today} onClose={() => setOpen(null)} />}
    </>
  )
}

/** Tapping a box: what you had (with Undo) and everything you could have. A tap takes it out of the pantry. */
function MealSheet({ meal, date, onClose }: { meal: MealType; date: string; onClose: () => void }) {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const meals = useStore((s) => s.meals)
  const { eatNow, undoMeal } = useStore.getState()
  const mealName = useMealName()
  const [query, setQuery] = useState('')

  const eaten = eatenAt(meals, date, meal)
  const q = query.trim().toLowerCase()
  const find = <T extends { name: string }>(list: T[]) =>
    list.filter((x) => x.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name))
  // Searching looks through every recipe, whatever its labels say.
  const shown = q ? recipes : recipes.filter((r) => suits(r, meal))
  const hidden = recipes.length - shown.length
  const choices = find(shown).map((recipe) => ({ recipe, missing: missingFor(recipe, items) }))
  const ready = choices.filter((c) => c.missing.length === 0)
  const notReady = choices.filter((c) => c.missing.length > 0)
  const foods = find(items.filter((i) => isCounted(i) && i.stock > 0 && !isExpired(i, date)))
  const leftovers = foods.filter((i) => i.batchOf)
  const singles = foods.filter((i) => !i.batchOf)
  const have = (kind: Meal['kind'], id: string) => { eatNow(meal, kind, id); onClose() }

  return (
    <Sheet title={`${MEAL_LABEL[meal]} · ${label(date)}`} onClose={onClose}>
      {eaten.length > 0 && (
        <>
          <p className="group-label">You had</p>
          <div className="surface list">
            {eaten.map((m) => (
              <div key={m.id} className="shop-row done">
                <span className="check">✓</span>
                <span className="shop-main">
                  <span className="shop-name">{mealName(m)}</span>
                  <span className="muted">Taken out of your pantry</span>
                </span>
                <button className="btn ghost small" aria-label={`Undo ${mealName(m)}`} onClick={() => undoMeal(m.id)}>Undo</button>
              </div>
            ))}
          </div>
          <p className="group-label">Add something else</p>
        </>
      )}

      <input
        className="search"
        placeholder="Search recipes and pantry…"
        aria-label="Search recipes and pantry"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p className="hint">Tap what you're having. It comes out of your pantry right away.</p>

      {leftovers.length + choices.length > 0 && <h3 className="pick-head">Recipes</h3>}
      <div className="options">
        {leftovers.map((i) => (
          <button key={i.id} className="option" onClick={() => have('item', i.id)}>
            {i.name} <span className="muted">· {fmt(i.stock)} left{i.useBy && `, use by ${label(i.useBy)}`}</span>
          </button>
        ))}
        {ready.map(({ recipe }) => (
          <button key={recipe.id} className="option" onClick={() => have('recipe', recipe.id)}>
            {recipe.name}
            {recipeType(recipe) === 'batch' && <span className="muted"> · batch, feeds {fmt(recipe.makes)}; the rest becomes leftovers</span>}
          </button>
        ))}
        {notReady.map(({ recipe, missing }) => (
          <button key={recipe.id} className="option" disabled>
            {recipe.name} <span className="muted">· need more {missing.map((i) => i.name).join(', ')}</span>
          </button>
        ))}
      </div>

      {hidden > 0 && (
        <p className="hint">{hidden} recipe{hidden === 1 ? ' is' : 's are'} labeled for other meals. Search to find {hidden === 1 ? 'it' : 'them'}.</p>
      )}

      {singles.length > 0 && <h3 className="pick-head">Individual items</h3>}
      <div className="options">
        {singles.map((i) => (
          <button key={i.id} className="option" onClick={() => have('item', i.id)}>
            {i.name} <span className="muted">· {fmt(i.stock)} on hand</span>
          </button>
        ))}
      </div>

      {choices.length + foods.length + hidden === 0 && (
        <p className="muted">{recipes.length + items.length === 0 ? 'Add food on the Pantry tab first.' : 'Nothing matches.'}</p>
      )}
    </Sheet>
  )
}

/** First-run checklist: pantry → recipe → eat → shop. Disappears once dismissed. */
function GettingStarted() {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const meals = useStore((s) => s.meals)
  const loadExample = useStore((s) => s.loadExample)
  const { onboarding, go, dismissOnboarding } = useUi()
  if (onboarding.dismissed) return null

  const steps = [
    { done: items.some((i) => !i.batchOf), title: "Add what's in your kitchen", hint: 'Tap the staples you have.', action: () => go('pantry', 'quick-add'), cta: 'Quick add' },
    { done: recipes.length > 0, title: 'Add a recipe', hint: 'Paste a link. Missing ingredients go to your pantry list.', action: () => go('recipes', 'add-recipe'), cta: 'Add recipe' },
    { done: meals.some((m) => m.status === 'eaten'), title: 'Log a meal', hint: 'Tap a meal box and pick what you’re having.', action: undefined, cta: '' },
    { done: !!onboarding.shopped, title: 'Check your shopping list', hint: 'See what you’re running low on.', action: () => go('shop'), cta: 'Open list' },
  ]
  const doneCount = steps.filter((s) => s.done).length
  const brandNew = items.length === 0 && recipes.length === 0 && meals.length === 0

  return (
    <section className="onboard surface" aria-labelledby="onboard-title">
      <div className="onboard-head">
        <div>
          <h2 id="onboard-title">{doneCount === steps.length ? "You're all set" : 'Get started'}</h2>
          <p className="muted">{doneCount} of {steps.length} done</p>
        </div>
        <button className="text-btn" onClick={dismissOnboarding}>{doneCount === steps.length ? 'Done' : 'Hide'}</button>
      </div>
      <div className="meter" style={{ '--value': `${(doneCount / steps.length) * 100}%` } as React.CSSProperties} aria-hidden="true" />
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : ''}>
            <span className="step-mark" aria-hidden="true">{s.done ? <Icon name="check" size={16} /> : i + 1}</span>
            <span className="step-text">
              <span className="step-title">{s.title}{s.done && <span className="sr-only"> (done)</span>}</span>
              {!s.done && <span className="muted">{s.hint}</span>}
            </span>
            {!s.done && s.action && <button className="btn small" onClick={s.action}>{s.cta}</button>}
          </li>
        ))}
      </ol>
      {brandNew && (
        <button className="text-btn" onClick={loadExample}>Or look around with an example pantry first</button>
      )}
    </section>
  )
}
