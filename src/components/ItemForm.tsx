import { useState } from 'react'
import type { Item, ItemKind, Location } from '../lib/types'
import { ITEM_KINDS, KIND_LABEL, LOCATIONS } from '../lib/types'

export type ItemDraft = Omit<Item, 'id'> & { id?: string }

const KIND_HINT: Record<ItemKind, string> = {
  food: 'Counted in servings from the package label.',
  staple: 'Sauces, spices, oil. Not counted: mark it “low” when it’s running out.',
  household: 'Paper towels, soap. Not counted: mark it “low” when it’s running out.',
}

/** Kind, name, where it lives, and (for food) servings per package and on hand. */
export function ItemForm({
  initial,
  showStock = true,
  kinds = ITEM_KINDS,
  submitLabel = 'Save',
  onSubmit,
  onCancel,
}: {
  initial?: Partial<ItemDraft>
  showStock?: boolean
  /** Which kinds can be picked (planning a meal only allows food). */
  kinds?: ItemKind[]
  submitLabel?: string
  onSubmit: (item: ItemDraft) => void
  onCancel?: () => void
}) {
  const [kind, setKind] = useState<ItemKind>(initial?.kind ?? kinds[0])
  const [name, setName] = useState(initial?.name ?? '')
  const [location, setLocation] = useState<Location>(initial?.location ?? 'fridge')
  const [spp, setSpp] = useState(String(initial?.servingsPerPackage ?? ''))
  const [stock, setStock] = useState(String(initial?.stock ?? 0))

  const food = kind === 'food'
  const sppNum = Number(spp)
  const valid = name.trim() !== '' && (!food || sppNum > 0)

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        onSubmit({
          ...initial,
          kind,
          name: name.trim(),
          location: kind === 'household' ? 'pantry' : location,
          servingsPerPackage: food ? sppNum : 1,
          stock: food ? Math.max(0, Number(stock) || 0) : 0,
          low: food ? undefined : initial?.low,
        })
      }}
    >
      {kinds.length > 1 && (
        <>
          <div className="seg" role="radiogroup" aria-label="Kind of item">
            {kinds.map((k) => (
              <button type="button" key={k} role="radio" aria-checked={k === kind} className={k === kind ? 'on' : ''} onClick={() => setKind(k)}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <p className="hint">{KIND_HINT[kind]}</p>
        </>
      )}
      <label>
        Name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={food ? 'Greek yogurt (tub)' : kind === 'staple' ? 'Buffalo sauce' : 'Paper towels'}
          autoFocus
        />
      </label>
      {food && (
        <div className="row2">
          <label>
            Servings per package
            <input inputMode="decimal" value={spp} onChange={(e) => setSpp(e.target.value)} placeholder="8" />
          </label>
          {showStock && (
            <label>
              Servings on hand
              <input inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} />
            </label>
          )}
        </div>
      )}
      {kind !== 'household' && (
        <div className="seg" role="radiogroup" aria-label="Where it's kept">
          {LOCATIONS.map((l) => (
            <button type="button" key={l} role="radio" aria-checked={l === location} className={l === location ? 'on' : ''} onClick={() => setLocation(l)}>
              {l[0].toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
      )}
      <div className="actions">
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" disabled={!valid}>{submitLabel}</button>
      </div>
    </form>
  )
}
