import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const CLOSE_MS = 220
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Bottom sheet: slides up from the bottom on phones, centered card on wide screens.
 *  Rendered into <body> so screen transitions (which use transforms) never shift it.
 *  Closing from the backdrop, Escape or ✕ plays a short exit animation first. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [closing, setClosing] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  const close = useCallback(() => {
    if (timer.current !== undefined) return
    if (reducedMotion()) return onClose()
    setClosing(true)
    timer.current = window.setTimeout(onClose, CLOSE_MS)
  }, [onClose])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [close])

  return createPortal(
    <div className={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={close}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
