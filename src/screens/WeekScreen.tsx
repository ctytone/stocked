import { Fragment, useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import type { AppData, Meal, MealType } from '../lib/types'
import { MEAL_TYPES } from '../lib/types'
import {
  allocate, batchItemFor, brokenBatches, fmt, type BrokenBatch, isCounted, isExpired, lastLeftoverDay, leftoverId, recipeType, shelfLife, sortMeals,
} from '../lib/planner'
import { addDays, defaultWeekStart, label, todayKey, weekDays } from '../lib/dates'
import { ingredientName } from '../lib/ingredients'
import { useUi } from '../ui'
import { Sheet } from '../components/Sheet'
import { ItemForm } from '../components/ItemForm'
import { Icon } from '../components/Icon'

const MEAL_LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

function mealName(data: Pick<AppData, 'items' | 'recipes'>, m: Pick<Meal, 'kind' | 'refId'>): string {
  if (m.kind === 'recipe') return data.recipes.find((r) => r.id === m.refId)?.name ?? 'Deleted recipe'
  return data.items.find((i) => i.id === m.refId)?.name ?? 'Deleted item'
}

/** nobatch: a leftover meal whose batch wasn't made. */
type SlotStatus = '' | 'ok' | 'tobuy' | 'eaten' | 'skipped' | 'nobatch'

function useWide(query = '(min-width: 900px)') {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return wide
}

export function WeekScreen() {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const meals = useStore((s) => s.meals)
  const purchases = useStore((s) => s.purchases)
  const today = todayKey()
  const wide = useWide()
  const [monday, setMonday] = useState(() => defaultWeekStart(today))
  const [selected, setSelected] = useState(today)
  // Set only after an arrow tap, so the week doesn't slide on first open (the screen already does).
  const [weekDir, setWeekDir] = useState<'left' | 'right' | undefined>(undefined)
  const [open, setOpen] = useState<{ date: string; meal: MealType; choose?: boolean } | null>(null)

  const days = weekDays(monday)
  const day = days.includes(selected) ? selected : days.includes(today) ? today : days[0]
  const { covered } = useMemo(
    () => allocate({ items, recipes, meals, purchases }, today, '9999-12-31'),
    [items, recipes, meals, purchases, today],
  )
  const slot = (date: string, meal: MealType) => meals.find((m) => m.date === date && m.meal === meal)
  const broken = useMemo(() => brokenBatches({ items, recipes, meals, purchases }, today), [items, recipes, meals, purchases, today])
  const orphaned = new Set(broken.flatMap((b) => b.leftovers.map((m) => m.id)))
  const statusOf = (m?: Meal): SlotStatus =>
    !m ? '' : m.status !== 'planned' ? m.status : orphaned.has(m.id) ? 'nobatch' : covered[m.id] === false ? 'tobuy' : 'ok'
  const toBuyCount = meals.filter((m) => m.status === 'planned' && m.date >= today && covered[m.id] === false && !orphaned.has(m.id)).length

  const moveWeek = (n: number) => {
    const next = addDays(monday, 7 * n)
    setMonday(next)
    setWeekDir(n > 0 ? 'right' : 'left')
    setSelected(weekDays(next).includes(today) ? today : next)
  }

  const renderSlot = (date: string, mt: MealType, compact = false) => {
    const m = slot(date, mt)
    const status = statusOf(m)
    const past = date < today
    return (
      <button
        key={mt}
        className={`slot ${m ? 'filled' : 'empty-slot'} ${status}${compact ? ' compact' : ''}`}
        disabled={past && !m}
        onClick={() => setOpen({ date, meal: mt })}
        aria-label={`${label(date, { weekday: 'long' })} ${MEAL_LABEL[mt]}: ${m ? mealName({ items, recipes }, m) : 'empty'}`}
      >
        <span className="slot-label">{MEAL_LABEL[mt]}</span>
        <span className="slot-name">{m ? mealName({ items, recipes }, m) : past ? '—' : '+ Add'}</span>
        {m?.role === 'cook' && <span className="chip info">Cook</span>}
        {m?.role === 'leftover' && <span className="chip info">Leftovers</span>}
        {status === 'tobuy' && <span className="chip warn">To buy</span>}
        {status === 'eaten' && <span className="chip ok">Eaten</span>}
        {status === 'skipped' && <span className="chip muted-chip">Skipped</span>}
        {status === 'nobatch' && <span className="chip danger">Not made</span>}
      </button>
    )
  }

  return (
    <>
      <header className="top">
        <button className="icon-btn" onClick={() => moveWeek(-1)} aria-label="Previous week"><Icon name="chevronLeft" /></button>
        <div className="top-title">
          <h1>{label(days[0], { month: 'short', day: 'numeric' })} – {label(days[6], { month: 'short', day: 'numeric' })}</h1>
          <p className="muted">
            {toBuyCount > 0 ? (
              <span className="stat--warn">{toBuyCount} planned meal{toBuyCount > 1 ? 's' : ''} still need shopping</span>
            ) : meals.some((m) => m.status === 'planned' && m.date >= today) ? (
              <span className="stat--up">Everything planned is in stock</span>
            ) : (
              'Tap a meal to plan it'
            )}
          </p>
        </div>
        <button className="icon-btn" onClick={() => moveWeek(1)} aria-label="Next week"><Icon name="chevronRight" /></button>
      </header>

      {broken.map((b) => <BatchAlert key={b.batchId} broken={b} today={today} />)}

      <GettingStarted />

      <div className="week-anim" key={monday} data-dir={weekDir}>
      {wide ? (
        <div className="week-grid">
          {days.map((date) => (
            <section
              key={date}
              className={`grid-day surface${date === today ? ' today' : ''}${date < today ? ' past' : ''}`}
              aria-label={label(date, { weekday: 'long', month: 'long', day: 'numeric' })}
            >
              <h3 className="grid-day-head">
                <span className="wd">{label(date, { weekday: 'short' })}</span>
                <span className="dn">{label(date, { day: 'numeric' })}</span>
              </h3>
              {MEAL_TYPES.map((mt) => renderSlot(date, mt, true))}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="strip well" role="tablist" aria-label="Days of the week">
            {days.map((date) => (
              <button
                key={date}
                role="tab"
                aria-selected={date === day}
                aria-label={label(date, { weekday: 'long', month: 'long', day: 'numeric' })}
                className={`strip-day${date === day ? ' on' : ''}${date === today ? ' today' : ''}${date < today ? ' past' : ''}`}
                onClick={() => setSelected(date)}
              >
                <span className="wd">{label(date, { weekday: 'narrow' })}</span>
                <span className="dn">{label(date, { day: 'numeric' })}</span>
                <span className="dots" aria-hidden="true">
                  {MEAL_TYPES.map((mt) => <span key={mt} className={`dot-s ${statusOf(slot(date, mt)) || 'none'}`} />)}
                </span>
              </button>
            ))}
          </div>

          <section key={day} className={`day day-anim surface${day === today ? ' today' : ''}${day < today ? ' past' : ''}`}>
            <h2 className="day-head">
              {label(day, { weekday: 'long' })}
              <span className="muted"> {label(day, { month: 'long', day: 'numeric' })}</span>
              {day === today && <span className="pill">Today</span>}
            </h2>
            {MEAL_TYPES.map((mt) => renderSlot(day, mt))}
          </section>
          <p className="legend" aria-hidden="true">
            <span><span className="dot-s ok" /> In stock</span>
            <span><span className="dot-s tobuy" /> To buy</span>
            <span><span className="dot-s eaten" /> Eaten</span>
          </p>
        </>
      )}
      </div>

      {open && (() => {
        const existing = slot(open.date, open.meal)
        if (existing && !open.choose) {
          return (
            <MealSheet
              meal={existing}
              covered={covered[existing.id] !== false}
              onChange={() => setOpen({ ...open, choose: true })}
              onClose={() => setOpen(null)}
            />
          )
        }
        return <SlotSheet date={open.date} meal={open.meal} weekDates={days} onClose={() => setOpen(null)} />
      })()}
    </>
  )
}

/** "Today", "Tomorrow", or the weekday. */
function dayWord(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === addDays(today, 1)) return 'Tomorrow'
  return label(date, { weekday: 'long' })
}

/** On-screen alert when a skipped batch was feeding later meals, with one-tap fixes. */
function BatchAlert({ broken, today }: { broken: BrokenBatch; today: string }) {
  const { remakeBatch, dropLeftovers } = useStore.getState()
  const days = [...new Set(broken.leftovers.map((m) => dayWord(m.date, today)))]
  const list = days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days[0]
  const name = broken.recipe?.name ?? 'A batch'
  const first = broken.leftovers[0]
  return (
    <section className="alert surface" role="alert">
      <p>
        <Icon name="alert" size={18} /> <strong>{name}</strong> wasn't made
        {broken.cook ? <> {broken.cook.date === today ? 'today' : `on ${label(broken.cook.date, { weekday: 'long' })}`}</> : ''}.{' '}
        {list} depended on it.
      </p>
      <div className="actions">
        <button className="btn ghost small" onClick={() => dropLeftovers(broken.batchId)}>
          Clear {broken.leftovers.length === 1 ? 'that meal' : 'those meals'}
        </button>
        <button className="btn primary small" onClick={() => remakeBatch(broken.batchId)}>
          Make it {first.date <= addDays(today, 1) ? dayWord(first.date, today).toLowerCase() : dayWord(first.date, today)}{' '}
          {MEAL_LABEL[first.meal].toLowerCase()}
        </button>
      </div>
    </section>
  )
}

/** First-run checklist: pantry → recipe → plan → shop. Disappears once dismissed. */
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
    { done: meals.length > 0, title: 'Plan a meal', hint: 'Tap any empty slot below.', action: undefined, cta: '' },
    { done: !!onboarding.shopped, title: 'Check your shopping list', hint: 'Only what your plan needs and you don’t have.', action: () => go('shop'), cta: 'Open list' },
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
        <button className="text-btn" onClick={loadExample}>Or look around with an example week first</button>
      )}
    </section>
  )
}

/** Tapping a planned meal: what it is, what it uses vs. what you have, the steps, and "I ate it". */
function MealSheet({ meal, covered, onChange, onClose }: { meal: Meal; covered: boolean; onChange: () => void; onClose: () => void }) {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const { eat, skip, toggleSkip, removeMeal } = useStore.getState()
  const today = todayKey()
  const title = `${label(meal.date, { weekday: 'long' })} · ${MEAL_LABEL[meal.meal]}`
  const recipe = meal.kind === 'recipe' ? recipes.find((r) => r.id === meal.refId) : undefined
  const item = meal.kind === 'item' ? items.find((i) => i.id === meal.refId) : undefined
  const meals = useStore((s) => s.meals)
  const role = meal.batchId ? meal.role : undefined
  // Leftover meal: its batch's leftovers (once cooked). Plain meal of a batch recipe: any leftovers on hand.
  const batch = role === 'leftover'
    ? items.find((i) => i.id === leftoverId(meal.batchId!))
    : recipe && !role ? batchItemFor(items, recipe.id) : undefined
  const useBatch = !!batch && batch.stock >= 1 && meal.status === 'planned'
  const canEat = meal.status === 'planned' && meal.date <= today
  const isBatchRecipe = !!recipe && recipeType(recipe) === 'batch'
  const makes = recipe && recipe.makes > 0 ? recipe.makes : 1
  /** Servings of an ingredient this meal needs: the whole batch on cooking day, otherwise one meal's worth. */
  const perMeal = (servings: number) => (role === 'cook' || !isBatchRecipe ? servings : servings / makes)
  const siblings = meal.batchId ? meals.filter((m) => m.batchId === meal.batchId && m.id !== meal.id) : []
  const cookMeal = siblings.find((m) => m.role === 'cook')
  const leftoverMeals = sortMeals(siblings.filter((m) => m.role === 'leftover'))
  const slotName = (m: Meal) => `${label(m.date, { weekday: 'short' })} ${MEAL_LABEL[m.meal].toLowerCase()}`

  return (
    <Sheet title={title} onClose={onClose}>
      <p className="big">{mealName({ items, recipes }, meal)}</p>
      <p className="muted meal-sub">
        {meal.status === 'eaten' && <span className="stat--up">Eaten. Its servings came out of your pantry.</span>}
        {meal.status === 'skipped' && 'Marked as not eaten. Its servings stay in your pantry.'}
        {meal.status === 'planned' && (covered
          ? <span className="stat--up">You have everything for this.</span>
          : <span className="stat--warn">Some of this is on your shopping list.</span>)}
      </p>

      {recipe && role === 'cook' && (
        <p className="notice">
          Cooking day: uses the whole batch and feeds {fmt(makes)} meals.{' '}
          {leftoverMeals.length > 0 ? <>Leftovers on {leftoverMeals.map(slotName).join(', ')}.</> : 'No leftover days picked.'}{' '}
          Keeps {shelfLife(recipe)} days.
        </p>
      )}
      {recipe && role === 'leftover' && (
        <p className="notice">
          Leftovers from {cookMeal ? slotName(cookMeal) : 'a batch'}.
          {batch && <> {fmt(batch.stock)} serving{batch.stock === 1 ? '' : 's'} left{batch.useBy && <>, use by {label(batch.useBy)}</>}.</>}
          {batch && isExpired(batch, meal.date) && <strong className="warn-text"> Past its use-by date by then.</strong>}
        </p>
      )}
      {useBatch && batch && role !== 'leftover' && (
        <p className="notice">Using your leftovers: {fmt(batch.stock)} serving{batch.stock === 1 ? '' : 's'} left.</p>
      )}

      {item && (
        <div className="well compare">
          <CompareRow name={item.name} need={1} have={item.stock} />
        </div>
      )}

      {recipe && recipe.ingredients.length > 0 && (
        <>
          <h3 className="group-label">{role === 'cook' ? 'Ingredients for the whole batch' : 'Ingredients for this meal'}</h3>
          <ul className="well compare">
            {recipe.ingredients.map((g, i) => {
              const it = g.itemId ? items.find((x) => x.id === g.itemId) : undefined
              return it && isCounted(it) ? (
                <CompareRow key={i} name={it.name} detail={g.text} need={perMeal(g.servings)} have={it.stock} dim={useBatch || role === 'leftover'} />
              ) : (
                <li key={i} className="cmp untracked">
                  <span className="cmp-mark" aria-hidden="true">·</span>
                  <span className="cmp-main"><span>{it?.name ?? (g.text ? ingredientName(g.text) : 'Ingredient')}</span>{g.text && <span className="muted">{g.text}</span>}</span>
                  {it?.low
                    ? <span className="cmp-num stat--warn">staple · low</span>
                    : <span className="muted cmp-num">{it ? 'staple' : 'not tracked'}</span>}
                </li>
              )
            })}
          </ul>
        </>
      )}

      {recipe?.steps && recipe.steps.length > 0 && (
        <>
          <h3 className="group-label">Steps</h3>
          <ol className="recipe-steps">
            {recipe.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </>
      )}
      {recipe?.notes && <p className="hint">{recipe.notes}</p>}
      {recipe?.url && (
        <a className="link" href={recipe.url} target="_blank" rel="noreferrer">Open original recipe <Icon name="link" size={16} /></a>
      )}

      <div className="actions">
        {meal.status === 'planned' ? (
          <>
            <button className="btn ghost danger" onClick={() => { removeMeal(meal.id); onClose() }}>
              {role === 'cook' && leftoverMeals.some((m) => m.status === 'planned') ? 'Remove with leftovers' : 'Remove'}
            </button>
            <button className="btn ghost" onClick={onChange}>Change</button>
            {canEat && <button className="btn ghost" onClick={() => { skip(meal.id); onClose() }}>Didn't eat</button>}
            {canEat && <button className="btn primary" onClick={() => { eat(meal.id); onClose() }}>I ate it</button>}
          </>
        ) : (
          <button className="btn primary" onClick={() => { toggleSkip(meal.id); onClose() }}>
            {meal.status === 'eaten' ? "Didn't eat it (put servings back)" : 'Actually, I ate it'}
          </button>
        )}
      </div>
      {meal.status === 'planned' && (
        <p className="hint">
          {canEat
            ? role === 'cook' && leftoverMeals.some((m) => m.status === 'planned')
              ? 'If you didn’t make it, tap “Didn’t eat”: the ingredients stay, and you’ll get a quick way to fix the leftover days.'
              : 'Nothing to do if you ate it: it comes out of your pantry when the day ends. Didn’t eat it? The servings stay.'
            : 'When this day ends, these servings come out of your pantry automatically.'}
        </p>
      )}
    </Sheet>
  )
}

function CompareRow({ name, detail, need, have, dim }: { name: string; detail?: string; need: number; have: number; dim?: boolean }) {
  const ok = have + 1e-9 >= need
  return (
    <li className={`cmp ${ok ? 'have' : 'short'}${dim ? ' dim' : ''}`}>
      <span className="cmp-mark" aria-hidden="true"><Icon name={ok ? 'check' : 'alert'} size={16} /></span>
      <span className="cmp-main">
        <span>{name}</span>
        {detail && <span className="muted">{detail}</span>}
      </span>
      <span className={`cmp-num ${ok ? 'stat--up' : 'stat--warn'}`}>
        needs {fmt(need)} · have {fmt(have)}
        <span className="sr-only">{ok ? ' (enough)' : ' (not enough)'}</span>
      </span>
    </li>
  )
}

function SlotSheet({ date, meal, weekDates, onClose }: { date: string; meal: MealType; weekDates: string[]; onClose: () => void }) {
  const items = useStore((s) => s.items)
  const recipes = useStore((s) => s.recipes)
  const meals = useStore((s) => s.meals)
  const { planMeal, planBatch, removeMeal, saveItem } = useStore.getState()
  const today = todayKey()
  const existing = meals.find((m) => m.date === date && m.meal === meal)
  const [choice, setChoice] = useState<{ kind: Meal['kind']; refId: string } | null>(
    existing ? { kind: existing.kind, refId: existing.refId } : null,
  )
  const [repeat, setRepeat] = useState<Set<string>>(() => new Set([date]))
  const [leftovers, setLeftovers] = useState<Set<string>>(() => {
    const b = existing?.role === 'cook' ? existing.batchId : undefined
    return new Set(meals.filter((m) => b && m.batchId === b && m.role === 'leftover' && m.status === 'planned').map((m) => `${m.date}|${m.meal}`))
  })
  const batchRecipe = choice?.kind === 'recipe' ? recipes.find((r) => r.id === choice.refId && recipeType(r) === 'batch') : undefined
  const maxLeftovers = batchRecipe ? Math.max(0, batchRecipe.makes - 1) : 0
  const leftoverDays: string[] = []
  if (batchRecipe) for (let d = addDays(date, 1); d <= lastLeftoverDay(batchRecipe, date); d = addDays(d, 1)) leftoverDays.push(d)
  const slotKey = (d: string, mt: MealType) => `${d}|${mt}`

  /** Pick a recipe; a batch recipe starts with its leftovers on the following days at the same meal. */
  const chooseRecipe = (id: string) => {
    setChoice({ kind: 'recipe', refId: id })
    const r = recipes.find((x) => x.id === id)
    if (!r || recipeType(r) !== 'batch') return
    const keys: string[] = []
    for (let d = addDays(date, 1); d <= lastLeftoverDay(r, date) && keys.length < r.makes - 1; d = addDays(d, 1)) keys.push(slotKey(d, meal))
    setLeftovers(new Set(keys))
  }
  const toggleLeftover = (k: string) =>
    setLeftovers((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else if (n.size < maxLeftovers) n.add(k)
      return n
    })
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const title = `${label(date, { weekday: 'long' })} · ${MEAL_LABEL[meal]}`

  const q = query.trim().toLowerCase()
  const recipeOpts = recipes.filter((r) => r.name.toLowerCase().includes(q))
  const itemOpts = items.filter((i) => isCounted(i) && (!i.batchOf || i.stock > 0) && i.name.toLowerCase().includes(q))
  const busyAt = (d: string, mt: MealType) => meals.find((m) => m.date === d && m.meal === mt && m.status === 'planned')
  const futureDays = weekDates.filter((d) => d >= today)

  const toggleDay = (d: string) =>
    setRepeat((s) => {
      const n = new Set(s)
      if (n.has(d)) n.delete(d)
      else n.add(d)
      return n
    })

  return (
    <Sheet title={title} onClose={onClose}>
      {creating ? (
        <>
          <p className="muted">New pantry item. You can plan it right away and it'll go on your shopping list.</p>
          <ItemForm
            initial={{ name: query, stock: 0 }}
            kinds={['food']}
            submitLabel="Add & choose"
            onCancel={() => setCreating(false)}
            onSubmit={(draft) => {
              const id = saveItem(draft)
              setChoice({ kind: 'item', refId: id })
              setCreating(false)
              setQuery('')
            }}
          />
        </>
      ) : (
        <>
          <input
            className="search"
            placeholder="Search recipes and pantry…"
            aria-label="Search recipes and pantry"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="options">
            {recipeOpts.length > 0 && <p className="group-label">Recipes</p>}
            {recipeOpts.map((r) => (
              <button
                key={r.id}
                className={`option ${choice?.kind === 'recipe' && choice.refId === r.id ? 'on' : ''}`}
                aria-pressed={choice?.kind === 'recipe' && choice.refId === r.id}
                onClick={() => chooseRecipe(r.id)}
              >
                {r.name}
                {recipeType(r) === 'batch' && <span className="muted"> · batch, feeds {fmt(r.makes)}</span>}
              </button>
            ))}
            {itemOpts.length > 0 && <p className="group-label">Pantry items</p>}
            {itemOpts.map((i) => (
              <button
                key={i.id}
                className={`option ${choice?.kind === 'item' && choice.refId === i.id ? 'on' : ''}`}
                aria-pressed={choice?.kind === 'item' && choice.refId === i.id}
                onClick={() => setChoice({ kind: 'item', refId: i.id })}
              >
                {i.name} <span className="muted">· {fmt(i.stock)} on hand</span>
              </button>
            ))}
            {recipeOpts.length + itemOpts.length === 0 && (
              <p className="muted">{recipes.length + items.length === 0 ? 'No recipes or pantry items yet.' : 'Nothing matches.'}</p>
            )}
            <button className="option add" onClick={() => setCreating(true)}>+ New pantry item{query ? ` “${query}”` : ''}</button>
          </div>

          {batchRecipe && (
            <>
              <p className="group-label">Leftovers on ({leftovers.size} of {maxLeftovers})</p>
              <p className="hint">
                Pick where the leftovers go; they don't need to be in a row. They keep {shelfLife(batchRecipe)} days.
                A dot means something is planned there already; leftovers replace it.
              </p>
              {leftoverDays.length > 0 && maxLeftovers > 0 && (
                <div className="lo-grid" style={{ '--cols': leftoverDays.length } as React.CSSProperties}>
                  <span />
                  {leftoverDays.map((d) => <span key={d} className="lo-day">{label(d, { weekday: 'short' })}</span>)}
                  {MEAL_TYPES.map((mt) => (
                    <Fragment key={mt}>
                      <span className="lo-meal">{MEAL_LABEL[mt]}</span>
                      {leftoverDays.map((d) => {
                        const k = slotKey(d, mt)
                        const on = leftovers.has(k)
                        const busy = busyAt(d, mt)
                        const busyName = busy ? mealName({ items, recipes }, busy) : ''
                        return (
                          <button
                            key={k}
                            className={`lo-cell${on ? ' on' : ''}${busy && !on ? ' busy' : ''}`}
                            aria-pressed={on}
                            aria-label={`${label(d, { weekday: 'long' })} ${MEAL_LABEL[mt]}${busy ? `, now ${busyName}` : ''}`}
                            title={busy ? `Now: ${busyName}` : undefined}
                            disabled={!on && leftovers.size >= maxLeftovers}
                            onClick={() => toggleLeftover(k)}
                          >
                            {on ? <Icon name="check" size={16} /> : busy ? '•' : ''}
                          </button>
                        )
                      })}
                    </Fragment>
                  ))}
                </div>
              )}
            </>
          )}

          {!batchRecipe && futureDays.length > 1 && (
            <>
              <p className="group-label">Same {MEAL_LABEL[meal].toLowerCase()} on</p>
              <div className="day-chips">
                {futureDays.map((d) => (
                  <button key={d} className={repeat.has(d) ? 'on' : ''} aria-pressed={repeat.has(d)} onClick={() => toggleDay(d)}>
                    {label(d, { weekday: 'short' })}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="actions">
            {existing && (
              <button className="btn ghost danger" onClick={() => { removeMeal(existing.id); onClose() }}>Remove</button>
            )}
            <button
              className="btn primary"
              disabled={!choice || (!batchRecipe && repeat.size === 0)}
              onClick={() => {
                if (!choice) return
                if (batchRecipe) {
                  const slots = [...leftovers].map((k) => {
                    const [d, mt] = k.split('|')
                    return { date: d, meal: mt as MealType }
                  })
                  planBatch(date, meal, batchRecipe.id, slots)
                } else planMeal([...repeat], meal, choice.kind, choice.refId)
                onClose()
              }}
            >
              {batchRecipe
                ? `Save with ${leftovers.size} leftover meal${leftovers.size === 1 ? '' : 's'}`
                : `Save${repeat.size > 1 ? ` to ${repeat.size} days` : ''}`}
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}
