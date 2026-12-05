import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { OrbMachines } from '../../../shared/types'

interface CommandPaletteProps {
  onClose(): void
  onLocal(): Promise<void>
  onOrb(machine: string): Promise<void>
}

type View = 'root' | 'orb'

interface Item {
  label: string
  sub?: string
  /** Stato della macchina, se orbctl lo riporta. */
  state?: string | null
  run(): void
}

/** ⌘T: scelta della shell (Orbstack o macOS), stile Raycast. */
export function CommandPalette({ onClose, onLocal, onOrb }: CommandPaletteProps) {
  const [view, setView] = useState<View>('root')
  const [index, setIndex] = useState(0)
  // null = lista non ancora chiesta.
  const [machines, setMachines] = useState<OrbMachines | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    cardRef.current?.focus()
  }, [view])

  useEffect(() => {
    if (view !== 'orb' || machines !== null) return
    let cancelled = false
    void window.api.orb.machines().then(
      (result) => {
        if (!cancelled) setMachines(result)
      },
      (error: unknown) => {
        if (!cancelled) setMachines({ machines: [], error: describe(error) })
      }
    )
    return () => {
      cancelled = true
    }
  }, [view, machines])

  const choose = (action: () => Promise<void>): void => {
    if (busy) return
    setBusy(true)
    setActionError(null)
    action().then(
      () => onClose(),
      (error: unknown) => {
        setBusy(false)
        setActionError(describe(error))
      }
    )
  }

  const enterOrb = (): void => {
    // Rifai la richiesta a ogni ingresso: le macchine possono essere cambiate.
    setMachines(null)
    setView('orb')
    setIndex(0)
  }

  const items: Item[] =
    view === 'root'
      ? [
          { label: 'Orbstack', sub: 'Shell in a Linux VM', run: enterOrb },
          { label: 'Local', sub: 'macOS shell', run: () => choose(onLocal) }
        ]
      : (machines?.machines ?? []).map((machine) => ({
          label: machine.name,
          state: machine.state,
          run: () => choose(() => onOrb(machine.name))
        }))

  useEffect(() => {
    listRef.current?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' })
  }, [index, view])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'Tab') {
      // Il popup è l'unica cosa in focus.
      event.preventDefault()
      return
    }
    if (busy) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length === 0) return
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setIndex((current) => (current + delta + items.length) % items.length)
      return
    }
    if (event.key === 'Backspace' && view === 'orb') {
      event.preventDefault()
      setView('root')
      setIndex(0)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      items[index]?.run()
    }
  }

  const machineCount = machines?.machines.length ?? 0

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="New session"
        tabIndex={-1}
        ref={cardRef}
        onKeyDown={onKeyDown}
      >
        <div className="palette-head">{view === 'orb' ? 'Orbstack' : 'New session'}</div>

        <div className="palette-list" ref={listRef}>
          {view === 'orb' && machines === null && (
            <div className="palette-note">Loading machines…</div>
          )}
          {view === 'orb' && machines?.error && (
            <div className="palette-note error">{machines.error}</div>
          )}
          {view === 'orb' && machines && !machines.error && machineCount === 0 && (
            <div className="palette-note">No OrbStack machines.</div>
          )}

          {items.map((item, i) => (
            <button
              key={item.label}
              className={`palette-item ${view === 'orb' ? 'mono' : ''} ${i === index ? 'active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={item.run}
              disabled={busy}
            >
              <span className="palette-label">{item.label}</span>
              {item.state && (
                <span
                  className={`palette-dot ${item.state.toLowerCase() === 'running' ? 'running' : ''}`}
                  aria-label={item.state}
                />
              )}
              {item.sub && <span className="palette-sub">{item.sub}</span>}
            </button>
          ))}

          {actionError && <div className="palette-note error">{actionError}</div>}
        </div>

        <div className="palette-foot">
          <span>↑↓ naviga</span>
          <span>↵ apri</span>
          {view === 'orb' && <span>⌫ indietro</span>}
          <span>esc chiudi</span>
        </div>
      </div>
    </div>
  )
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  // Electron antepone "Error invoking remote method ...": tieni la coda utile.
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
