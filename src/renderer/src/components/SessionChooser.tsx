import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import type { AppInfo, MachineDetail, OrbMachine, OrbMachines } from '../../../shared/types'
import { currentFontSize } from '../terminal-font'
import { subscribeZoom } from '../terminal-zoom'

interface SessionChooserProps {
  appInfo: AppInfo | null
  /** Apre una sessione per ogni voce: `undefined` = shell locale. */
  onCreate(machines: Array<string | undefined>): Promise<void>
  /** Scarta la bozza dopo la creazione. */
  onDone(): void
  /** Esc con query vuota e almeno una sessione a cui tornare. */
  onCancel(): void
}

interface Item {
  id: string
  name: string
  image: string
  state: string
  machine?: OrbMachine
}

interface Result {
  item: Item
  score: number
  indices: number[]
}

// Lista già riscaldata dal main: il primo frame è pieno, senza caricamento.
let machinesCache: OrbMachines | null = window.api?.orb.machinesInitial() ?? null
const detailCache = new Map<string, MachineDetail>()

const NOT_INSTALLED = 'OrbStack is not installed.'

/** Chooser a tutta area: fzf dentro il pannello, non un overlay. */
export function SessionChooser({ appInfo, onCreate, onDone, onCancel }: SessionChooserProps) {
  const [query, setQuery] = useState('')
  const [caret, setCaret] = useState(0)
  const [index, setIndex] = useState(0)
  const [marked, setMarked] = useState<Set<string>>(new Set())
  const [machines, setMachines] = useState<OrbMachines | null>(machinesCache)
  const [detail, setDetail] = useState<MachineDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [spawnError, setSpawnError] = useState<string | null>(null)
  const [fontSize, setFontSize] = useState(() => currentFontSize())
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    return subscribeZoom(() => setFontSize(currentFontSize()))
  }, [])

  // Rivalida a ogni apertura; la cache module-level evita il lampo iniziale.
  useEffect(() => {
    let live = true
    window.api.orb.machines().then(
      (result) => {
        machinesCache = result
        if (live) setMachines(result)
      },
      (error: unknown) => {
        const result: OrbMachines = {
          machines: machinesCache?.machines ?? [],
          error: describe(error)
        }
        machinesCache = result
        if (live) setMachines(result)
      }
    )
    return () => {
      live = false
    }
  }, [])

  const items = useMemo<Item[]>(() => {
    const local: Item = { id: 'local', name: 'local', image: 'macOS', state: '' }
    const remote = (machines?.machines ?? []).map((machine) => ({
      id: `machine:${machine.name}`,
      name: machine.name,
      image: [machine.distro, machine.version, machine.arch].filter(Boolean).join(' '),
      state: machine.state ?? '',
      machine
    }))
    return [local, ...remote]
  }, [machines])

  const results = useMemo<Result[]>(() => {
    if (query.length === 0) return items.map((item) => ({ item, score: 0, indices: [] }))
    const found: Result[] = []
    for (const item of items) {
      const match = fuzzyMatch(item.name, query)
      if (match) found.push({ item, ...match })
    }
    // Array.sort è stabile: a parità di punteggio resta l'ordine originale.
    return found.sort((a, b) => b.score - a.score)
  }, [items, query])

  const selected = results[index]?.item

  // Preview: debounce 80ms, cache per macchina, nessuno spinner.
  useEffect(() => {
    const name = selected?.machine?.name
    if (!name) {
      setDetail(null)
      return
    }
    const cached = detailCache.get(name)
    if (cached) setDetail(cached)
    let live = true
    const timer = window.setTimeout(() => {
      window.api.orb.machineInfo(name).then(
        (next) => {
          detailCache.set(name, next)
          if (live) setDetail(next)
        },
        () => {
          // Senza dettagli restano i campi della lista: niente contenuto vuoto.
        }
      )
    }, 80)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [selected?.machine?.name])

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [index, query, machines])

  // Query o lista cambiate: l'indice non deve restare fuori range.
  useEffect(() => {
    setIndex((current) => (current < results.length ? current : 0))
  }, [results.length])

  // Il caret nativo segue lo stato anche dopo le modifiche programmatiche.
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input && (input.selectionStart !== caret || input.selectionEnd !== caret)) {
      input.setSelectionRange(caret, caret)
    }
  }, [caret, query])

  const changeQuery = (next: string, nextCaret: number): void => {
    setQuery(next)
    setCaret(nextCaret)
    setIndex(0)
  }

  const moveCaret = (next: number): void => {
    setCaret(next)
    inputRef.current?.setSelectionRange(next, next)
  }

  const toggleMark = (): void => {
    const item = results[index]?.item
    if (!item) return
    setMarked((current) => {
      const next = new Set(current)
      if (next.has(item.id)) next.delete(item.id)
      else next.add(item.id)
      return next
    })
    if (results.length > 0) setIndex((current) => (current + 1) % results.length)
  }

  const open = (itemsToOpen: Item[]): void => {
    if (busy || itemsToOpen.length === 0) return
    setBusy(true)
    setSpawnError(null)
    onCreate(itemsToOpen.map((item) => item.machine?.name)).then(onDone, (error: unknown) => {
      setBusy(false)
      setSpawnError(describe(error))
    })
  }

  const openMarked = (): void => {
    const targets = items.filter((item) => marked.has(item.id))
    const chosen = targets.length > 0 ? targets : results[index] ? [results[index].item] : []
    open(chosen)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const withCtrl = event.ctrlKey && !event.metaKey && !event.altKey
    const key = event.key.toLowerCase()

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      // Esc svuota la query; solo con query vuota torna alla sessione precedente.
      if (query.length > 0) changeQuery('', 0)
      else onCancel()
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      toggleMark()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      openMarked()
      return
    }

    const page = Math.max(
      1,
      Math.floor((listRef.current?.clientHeight ?? 0) / (fontSize * 1.15)) - 1
    )
    if (event.key === 'ArrowDown' || (withCtrl && (key === 'n' || key === 'j'))) {
      event.preventDefault()
      if (results.length > 0) setIndex((current) => (current + 1) % results.length)
      return
    }
    if (event.key === 'ArrowUp' || (withCtrl && (key === 'p' || key === 'k'))) {
      event.preventDefault()
      if (results.length > 0) {
        setIndex((current) => (current - 1 + results.length) % results.length)
      }
      return
    }
    if (event.key === 'PageDown') {
      event.preventDefault()
      setIndex((current) => Math.min(Math.max(0, results.length - 1), current + page))
      return
    }
    if (event.key === 'PageUp') {
      event.preventDefault()
      setIndex((current) => Math.max(0, current - page))
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setIndex(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setIndex(Math.max(0, results.length - 1))
      return
    }

    // Cursore della query: il blocco è l'unico caret visibile.
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveCaret(Math.max(0, caret - 1))
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveCaret(Math.min(query.length, caret + 1))
      return
    }
    if (withCtrl && key === 'a') {
      event.preventDefault()
      moveCaret(0)
      return
    }
    if (withCtrl && key === 'e') {
      event.preventDefault()
      moveCaret(query.length)
      return
    }
    if (withCtrl && key === 'u') {
      event.preventDefault()
      changeQuery('', 0)
      return
    }
    if (withCtrl && key === 'w') {
      event.preventDefault()
      const before = query.slice(0, caret)
      const trimmed = before.replace(/\s*\S+$/, '')
      const nextBefore = trimmed === before ? before.replace(/\s+$/, '') : trimmed
      changeQuery(nextBefore + query.slice(caret), nextBefore.length)
      return
    }
    if (withCtrl && key === 'h') {
      event.preventDefault()
      if (caret > 0) changeQuery(query.slice(0, caret - 1) + query.slice(caret), caret - 1)
    }
  }

  const nameWidth = Math.max('name'.length, ...items.map((item) => item.name.length))
  const imageWidth = Math.max('image'.length, ...items.map((item) => item.image.length))
  const stateWidth = Math.max('state'.length, ...items.map((item) => item.state.length))
  const columns = {
    '--chooser-name-col': `${nameWidth}ch`,
    '--chooser-image-col': `${imageWidth}ch`,
    '--chooser-state-col': `${stateWidth}ch`
  } as CSSProperties

  const notFound = machines?.error === NOT_INSTALLED
  const loading = machines === null
  const noMachines = machines !== null && !machines.error && machines.machines.length === 0

  return (
    <section
      className="pane active chooser-pane"
      aria-label="New session"
      onMouseDown={(event) => {
        // Mantiene il focus nell'input anche cliccando su preview, header o spazio vuoto.
        if (event.target !== inputRef.current) {
          event.preventDefault()
          inputRef.current?.focus()
        }
      }}
    >
      <div className="chooser" style={{ fontSize }}>
        <div className="chooser-body">
          <div className="chooser-main" style={columns}>
            <div className="chooser-prompt-row">
              <span className="chooser-prompt" aria-hidden="true">
                <span className="chooser-prompt-label">new session </span>
                <span className="chooser-prompt-arrow">❯</span>{' '}
              </span>
              <div className="chooser-typing">
                <input
                  ref={inputRef}
                  className="chooser-input"
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="chooser-listbox"
                  aria-autocomplete="list"
                  aria-activedescendant={selected ? `chooser-option-${index}` : undefined}
                  aria-label="Filter sessions"
                  value={query}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => {
                    const next = event.target.value
                    setQuery(next)
                    setCaret(event.target.selectionStart ?? next.length)
                    setIndex(0)
                  }}
                  onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
                  onKeyDown={onKeyDown}
                />
                <span
                  className="chooser-cursor"
                  style={{ left: `${caret}ch` }}
                  aria-hidden="true"
                >
                  {query[caret] ?? ''}
                </span>
              </div>
              <span className="chooser-counter">
                {results.length}/{items.length}
                {marked.size > 0 ? ` (${marked.size})` : ''}
              </span>
            </div>

            <div className="chooser-separator" aria-hidden="true" />

            <div className="chooser-row chooser-column-head" aria-hidden="true">
              <span className="chooser-pointer" />
              <span className="chooser-mark" />
              <span>name</span>
              <span>image</span>
              <span>state</span>
            </div>

            <div
              className="chooser-list"
              id="chooser-listbox"
              role="listbox"
              aria-label="Sessions"
              aria-multiselectable="true"
              aria-busy={loading}
              ref={listRef}
            >
              {results.map((result, i) => {
                const item = result.item
                const isMarked = marked.has(item.id)
                return (
                  <div
                    key={item.id}
                    id={`chooser-option-${i}`}
                    className={`chooser-row ${i === index ? 'selected' : ''}`}
                    role="option"
                    aria-selected={i === index}
                    aria-disabled={busy}
                    onMouseMove={() => {
                      if (i !== index) setIndex(i)
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => open([item])}
                  >
                    <span className="chooser-pointer">{i === index ? '❯' : ' '}</span>
                    <span className="chooser-mark">{isMarked ? '+' : ' '}</span>
                    <span className="chooser-name">
                      <HighlightedName name={item.name} indices={result.indices} />
                    </span>
                    <span className="chooser-image">{item.image}</span>
                    <span className={stateClass(item.machine?.state)}>{item.state}</span>
                  </div>
                )
              })}

              {loading && <div className="chooser-note">looking for OrbStack machines</div>}
              {!loading && notFound && <div className="chooser-note">OrbStack not found</div>}
              {!loading && machines?.error && !notFound && (
                <div className="chooser-note error" role="alert">
                  {machines.error}
                </div>
              )}
              {!loading && noMachines && <div className="chooser-note">no OrbStack machines</div>}
              {spawnError && (
                <div className="chooser-note error" role="alert">
                  {spawnError}
                </div>
              )}
            </div>
          </div>

          <Preview item={selected} detail={detail} appInfo={appInfo} />
        </div>

        <div className="chooser-hints">enter open   esc back   tab mark   up/down move</div>
      </div>
    </section>
  )
}

function Preview({
  item,
  detail,
  appInfo
}: {
  item: Item | undefined
  detail: MachineDetail | null
  appInfo: AppInfo | null
}) {
  if (!item) return <aside className="chooser-preview" aria-hidden="true" />
  const rows: Array<[string, string | undefined]> = []
  if (!item.machine) {
    rows.push(['shell', appInfo?.shell], ['cwd', appInfo?.cwd])
    rows.push(['user', appInfo ? `${appInfo.user}@${appInfo.host}` : undefined])
  } else {
    const machine = item.machine
    const info = detail?.name === machine.name ? detail : null
    rows.push(
      ['name', machine.name],
      ['state', info?.state ?? machine.state ?? undefined],
      [
        'image',
        [info?.distro ?? machine.distro, info?.version ?? machine.version, info?.arch ?? machine.arch]
          .filter(Boolean)
          .join(' ') || undefined
      ],
      ['ip', info?.ip ?? machine.ip],
      ['user', info?.user ?? machine.user],
      ['domain', `${machine.name}.orb.local`],
      ['cpus', info?.cpus],
      ['memory', info?.memory],
      ['disk', info?.disk]
    )
  }

  const stopped = item.machine
    ? (detail?.state ?? item.machine.state)?.toLowerCase() === 'stopped'
    : false

  return (
    <aside className="chooser-preview">
      <div className="chooser-preview-body">
        {rows
          .filter(([, value]) => Boolean(value))
          .map(([key, value]) => (
            <div className="chooser-preview-row" key={key}>
              <span className="chooser-preview-key">{key}</span>
              <span className="chooser-preview-value">{value}</span>
            </div>
          ))}
        {stopped && (
          // shortcut: `orb -m <vm>` avvia le VM ferme; da riverificare su OrbStack reale.
          <div className="chooser-preview-note">starts on open</div>
        )}
      </div>
    </aside>
  )
}

function HighlightedName({ name, indices }: { name: string; indices: number[] }) {
  if (indices.length === 0) return <>{name}</>
  const matched = new Set(indices)
  const parts: ReactNode[] = []
  let plain = ''
  for (let i = 0; i < name.length; i++) {
    if (matched.has(i)) {
      if (plain) {
        parts.push(plain)
        plain = ''
      }
      parts.push(
        <span className="chooser-match" key={i}>
          {name[i]}
        </span>
      )
    } else {
      plain += name[i]
    }
  }
  if (plain) parts.push(plain)
  return <>{parts}</>
}

function stateClass(state: string | null | undefined): string {
  if (state?.toLowerCase() === 'running') return 'chooser-state running'
  return 'chooser-state'
}

/**
 * Subsequence case-insensitive con punteggio: bonus per match consecutivi e
 * per l'inizio del nome, penalità per ogni carattere saltato.
 */
function fuzzyMatch(label: string, query: string): { score: number; indices: number[] } | null {
  const text = label.toLowerCase()
  const needle = query.toLowerCase()
  if (needle.length === 0) return { score: 0, indices: [] }
  if (needle.length > text.length) return null

  const memo = new Map<number, { score: number; indices: number[] } | null>()
  const best = (qi: number, from: number): { score: number; indices: number[] } | null => {
    if (qi === needle.length) return { score: 0, indices: [] }
    const key = qi * (text.length + 1) + from
    if (memo.has(key)) return memo.get(key) ?? null

    let winner: { score: number; indices: number[] } | null = null
    for (let p = from; p <= text.length - (needle.length - qi); p++) {
      if (text[p] !== needle[qi]) continue
      const tail = best(qi + 1, p + 1)
      if (!tail) continue
      const consecutive = qi > 0 && p === from ? 8 : 0
      const start = p === 0 ? 10 : 0
      const score = 1 + consecutive + start - (p - from) + tail.score
      if (!winner || score > winner.score) winner = { score, indices: [p, ...tail.indices] }
    }
    memo.set(key, winner)
    return winner
  }
  return best(0, 0)
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  // Electron antepone "Error invoking remote method ...": tieni la coda utile.
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').split('\n')[0]
}
