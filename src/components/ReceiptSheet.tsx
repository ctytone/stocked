import { useState } from 'react'
import { useStore } from '../store'
import type { Item, ItemKind } from '../lib/types'
import { ITEM_KINDS, KIND_LABEL } from '../lib/types'
import { kindOf } from '../lib/planner'
import { guessItem } from '../lib/ingredients'
import {
  SAMPLE_RECEIPT, STORES, cleanReceiptName, findByReceiptName, guessKind, guessProductName, money, parseReceiptText,
  type ConfirmedLine, type ReceiptLine,
} from '../lib/receipt'
import { Sheet } from './Sheet'

interface Row {
  key: string
  receiptName: string
  include: boolean
  /** '' = new pantry item */
  itemId: string
  name: string
  kind: ItemKind
  servings: string
  quantity: string
  price: string
  /** Seen on an earlier receipt: servings are remembered, nothing to fill in. */
  remembered: boolean
}

let rowKey = 0

/** Match each line to what you've bought before; otherwise guess a name, kind, and existing pantry item. */
function toRows(lines: ReceiptLine[], items: Item[]): Row[] {
  return lines.map((l) => {
    const receiptName = cleanReceiptName(l.name)
    const base = { key: `rc${rowKey++}`, receiptName, include: true, quantity: String(l.quantity || 1), price: l.price ? l.price.toFixed(2) : '' }
    const known = findByReceiptName(items, receiptName)
    if (known) {
      return { ...base, itemId: known.item.id, name: known.item.name, kind: kindOf(known.item), servings: String(known.servings), remembered: true }
    }
    const name = guessProductName(receiptName)
    const match = items.find((i) => i.id === guessItem(name, items))
    return {
      ...base,
      itemId: match?.id ?? '',
      name,
      kind: match ? kindOf(match) : guessKind(name),
      servings: match && kindOf(match) === 'food' ? String(match.servingsPerPackage) : '',
      remembered: false,
    }
  })
}

/** Shrink a photo to a JPEG that's plenty for reading text, as base64 without the data: prefix. */
async function photoToJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('Couldn’t open that photo.'))
      i.src = url
    })
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Scan a receipt (or paste its text), fix names on the confirm screen, and fill the pantry. */
export function ReceiptSheet({ onClose }: { onClose: () => void }) {
  const items = useStore((s) => s.items)
  const purchases = useStore((s) => s.purchases)
  const addReceipt = useStore((s) => s.addReceipt)
  const [store, setStore] = useState<string>(() => [...purchases].reverse().find((p) => p.store)?.store ?? 'Publix')
  const [mode, setMode] = useState<'start' | 'paste' | 'confirm'>('start')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[]>([])

  const load = (lines: ReceiptLine[]) => {
    if (lines.length === 0) {
      setError('No items found on that receipt. Try pasting the text, one item per line with its price.')
      return
    }
    setRows(toRows(lines, items))
    setError('')
    setMode('confirm')
  }

  const readPhoto = async (file: File) => {
    setBusy(true)
    setError('')
    try {
      const image = await photoToJpeg(file)
      const res = await fetch('/api/receipt', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ image, store }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) throw new Error(data?.error ?? 'Receipt photos only work on the hosted app. Paste the text instead.')
      load(data.lines as ReceiptLine[])
    } catch (e) {
      setError(e instanceof TypeError || !(e instanceof Error) ? 'Couldn’t reach the receipt reader. Paste the text instead.' : e.message)
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'confirm') {
    return <ConfirmScreen rows={rows} setRows={setRows} store={store} onBack={() => setMode('start')} onDone={(lines) => { addReceipt(lines, store); onClose() }} />
  }

  return (
    <Sheet title="Add a receipt" onClose={onClose}>
      <div className="form">
        <div className="seg" role="radiogroup" aria-label="Store">
          {STORES.map((s) => (
            <button type="button" key={s} role="radio" aria-checked={s === store} className={s === store ? 'on' : ''} onClick={() => setStore(s)}>
              {s}
            </button>
          ))}
        </div>
        {mode === 'start' ? (
          <>
            <label className={`btn primary full photo-btn${busy ? ' disabled' : ''}`}>
              {busy ? 'Reading the receipt…' : 'Take or choose a photo'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readPhoto(f) }}
              />
            </label>
            {error && <p className="warn-text">{error}</p>}
            <button className="btn ghost full" onClick={() => setMode('paste')}>Paste the receipt text</button>
            <button className="text-btn" onClick={() => load(parseReceiptText(SAMPLE_RECEIPT))}>Try a sample receipt</button>
            <p className="hint">Next you'll check the names. Servings are only asked the first time a product shows up.</p>
          </>
        ) : (
          <>
            <textarea
              className="paste"
              rows={9}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'GV CHKN BRST      7.99\nPUB GRK YGT       4.29\nTOTAL            12.28'}
              aria-label="Receipt text"
              autoFocus
            />
            {error && <p className="warn-text">{error}</p>}
            <div className="actions">
              <button className="btn ghost" onClick={() => { setMode('start'); setError('') }}>Back</button>
              <button className="btn primary" disabled={!text.trim()} onClick={() => load(parseReceiptText(text))}>Next</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}

function ConfirmScreen({
  rows, setRows, store, onBack, onDone,
}: {
  rows: Row[]
  setRows: (fn: (r: Row[]) => Row[]) => void
  store: string
  onBack: () => void
  onDone: (lines: ConfirmedLine[]) => void
}) {
  const items = useStore((s) => s.items)
  const pickable = items.filter((i) => !i.batchOf).sort((a, b) => a.name.localeCompare(b.name))
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const included = rows.filter((r) => r.include)
  const needsServings = (r: Row) => r.kind === 'food' && !(Number(r.servings) > 0)
  const missing = included.filter(needsServings).length
  const total = included.reduce((s, r) => s + (Number(r.price) || 0), 0)

  const pickItem = (r: Row, itemId: string) => {
    const it = items.find((i) => i.id === itemId)
    if (!it) return set(r.key, { itemId: '', name: guessProductName(r.receiptName), kind: guessKind(guessProductName(r.receiptName)) })
    set(r.key, { itemId, name: it.name, kind: kindOf(it), servings: r.servings || (kindOf(it) === 'food' ? String(it.servingsPerPackage) : '') })
  }

  return (
    <Sheet title={`Check your ${store} receipt`} onClose={onBack}>
      <p className="muted">
        Fix any names and fill in servings for new products. Uncheck anything you don't want in the pantry.
      </p>
      <div className="receipt-rows">
        {rows.map((r) => (
          <div key={r.key} className={`receipt-row well${r.include ? '' : ' off'}`}>
            <div className="receipt-head">
              <label className="receipt-include">
                <input type="checkbox" checked={r.include} onChange={(e) => set(r.key, { include: e.target.checked })} />
                <span className="receipt-raw">{r.receiptName}</span>
              </label>
              <label className="price">
                <span aria-hidden="true">$</span>
                <input inputMode="decimal" aria-label={`Price for ${r.receiptName}`} value={r.price} onChange={(e) => set(r.key, { price: e.target.value })} />
              </label>
            </div>
            {r.include && (r.remembered ? (
              <p className="receipt-known">
                {r.name}
                {r.kind === 'food' && <span className="muted"> · {r.servings} servings per package</span>}
                {Number(r.quantity) > 1 && <span className="muted"> · ×{r.quantity}</span>}
                <button className="text-btn" onClick={() => set(r.key, { remembered: false })}>Change</button>
              </p>
            ) : (
              <div className="receipt-edit">
                <select value={r.itemId} aria-label="Pantry item" onChange={(e) => pickItem(r, e.target.value)}>
                  <option value="">+ New pantry item</option>
                  {pickable.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
                {!r.itemId && (
                  <>
                    <input value={r.name} aria-label="Name" onChange={(e) => set(r.key, { name: e.target.value })} placeholder="Chicken breast" />
                    <div className="seg small" role="radiogroup" aria-label="Kind">
                      {ITEM_KINDS.map((k) => (
                        <button type="button" key={k} role="radio" aria-checked={k === r.kind} className={k === r.kind ? 'on' : ''} onClick={() => set(r.key, { kind: k })}>
                          {KIND_LABEL[k]}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="row2">
                  {r.kind === 'food' && (
                    <label>
                      Servings per package
                      <input
                        inputMode="decimal"
                        className={needsServings(r) ? 'invalid' : ''}
                        value={r.servings}
                        onChange={(e) => set(r.key, { servings: e.target.value })}
                        placeholder="From the label"
                      />
                    </label>
                  )}
                  <label>
                    How many
                    <input inputMode="numeric" value={r.quantity} onChange={(e) => set(r.key, { quantity: e.target.value })} />
                  </label>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      {missing > 0 && <p className="warn-text">{missing} new product{missing > 1 ? 's need' : ' needs'} servings per package.</p>}
      <div className="actions">
        <button className="btn ghost" onClick={onBack}>Back</button>
        <button
          className="btn primary"
          disabled={included.length === 0 || missing > 0}
          onClick={() =>
            onDone(
              included.map((r) => ({
                receiptName: r.receiptName,
                itemId: r.itemId || undefined,
                name: r.name,
                kind: r.kind,
                servings: Number(r.servings) || 1,
                quantity: Math.max(1, Math.round(Number(r.quantity) || 1)),
                price: Number(r.price) || 0,
              })),
            )
          }
        >
          Add {included.length} item{included.length === 1 ? '' : 's'} · {money(total)}
        </button>
      </div>
    </Sheet>
  )
}
