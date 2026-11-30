import type { IDisposable } from '@xterm/xterm'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { parseOrbOsc, type OrbInfo } from '../state/orb'
import { subscribePty } from '../state/pty-bus'
import type { Session } from '../state/sessions'
import { cellSize, fitTerminal } from '../terminal-fit'
import { currentFontSize, FONT_FAMILY, waitForFont } from '../terminal-font'
import { attachGutter, buildPalette } from '../terminal-gutter'
import {
  activeTerminal,
  applyZoom,
  forgetTerminal,
  rememberTerminal,
  subscribeZoom,
  terminalOf
} from '../terminal-zoom'

const THEME = {
  background: '#000000',
  foreground: '#d6d6db',
  cursor: '#e7e7ea',
  cursorAccent: '#000000',
  selectionBackground: 'rgba(122, 162, 247, 0.28)',
  scrollbarSliderBackground: 'rgba(214, 214, 219, 0.22)',
  scrollbarSliderHoverBackground: 'rgba(214, 214, 219, 0.4)',
  scrollbarSliderActiveBackground: 'rgba(214, 214, 219, 0.55)',
  black: '#1b1b20',
  red: '#e06c75',
  green: '#98c379',
  yellow: '#e5c07b',
  blue: '#61afef',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#d6d6db',
  brightBlack: '#5c6370',
  brightRed: '#ef8089',
  brightGreen: '#a9d48a',
  brightYellow: '#f0cd8a',
  brightBlue: '#7cb8f7',
  brightMagenta: '#d38fe6',
  brightCyan: '#6cc7d2',
  brightWhite: '#f0f0f2'
}

const PALETTE = buildPalette(THEME)

/*
 * Scrollback "infinito": tremila schermate. La cella è indicizzata per riga,
 * quindi xterm reflowa (righe lunghe comprese) anche cambiando lo zoom senza
 * perdere la coda; le righe si scartano a blocchi, non una per una, così un
 * `find /` non riscrive mai il buffer intero.
 */
const SCROLLBACK = 100_000


interface TerminalViewProps {
  session: Session
  active: boolean
  onTitle(title: string): void
  onOrb(info: OrbInfo): void
}

export function TerminalView({ session, active, onTitle, onOrb }: TerminalViewProps) {
  const pageRef = useRef<HTMLElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const onOrbRef = useRef(onOrb)
  onOrbRef.current = onOrb

  useEffect(() => {
    const host = hostRef.current
    const page = pageRef.current
    if (!host || !page) return

    let teardown: (() => void) | null = null
    let cancelled = false

    const mount = (): (() => void) => {
      const term = new Terminal({
        fontFamily: FONT_FAMILY,
        fontSize: currentFontSize(),
        lineHeight: 1.2,
        letterSpacing: 0,
        fontWeight: '400',
        fontWeightBold: '700',
        theme: THEME,
        // Il cursore pieno è disegnato dal renderer, non dal font: non blinka.
        cursorBlink: false,
        cursorStyle: 'block',
        macOptionIsMeta: true,
        scrollback: SCROLLBACK,
        scrollSensitivity: 1,
        fastScrollSensitivity: 5
      })
      term.open(host)
      term.attachCustomKeyEventHandler(onKeyEvent)
      // All'avvio il focus dell'App arriva prima che il terminale esista (monta
      // dopo il font): senza questo, si scrive e non appare niente finché non
      // si clicca. Solo il pane visibile prende il focus.
      if (page.classList.contains('active')) term.focus()

      // La rotella si gestisce qui, in cattura: dentro xterm 6 il suo handler
      // legge `wheelDeltaY` (sempre 0 su Chromium) e per di più chiama
      // stopPropagation, quindi un handler normale non lo vedrebbe.
      const onWheel = (event: WheelEvent): void => handleWheel(term, event)
      host.addEventListener('wheel', onWheel, { capture: true, passive: false })

      // La cornice (padding) prende lo sfondo che il programma dipinge sul bordo.
      const gutter = attachGutter(term, host, {
        background: THEME.background,
        foreground: THEME.foreground,
        palette: PALETTE
      })

      let webgl: WebglAddon | null = null
      try {
        webgl = new WebglAddon()
        webgl.onContextLoss(() => {
          webgl?.dispose()
          webgl = null
        })
        term.loadAddon(webgl)
      } catch {
        // Contesto WebGL rifiutato o già perso: si resta sul renderer DOM.
      }

      rememberTerminal(page, term, () => fitIfChanged(term, host, session.id))
      fitIfChanged(term, host, session.id)
      gutter.paint()

      // Prima del flush del buffer: un OSC title nel primo output non va perso.
      const listeners: IDisposable[] = []
      listeners.push(
        term.parser.registerOscHandler(3008, (data) => {
          const info = parseOrbOsc(data)
          if (info) {
            onOrbRef.current(info)
            // La cwd della VM serve al main per far ripartire la shell locale dopo `exit`.
            window.api.pty.setCwd(session.id, info.cwd)
          }
          return true
        }),
        term.onTitleChange((title) => onTitleRef.current(title)),
        term.onData((data) => window.api.pty.write(session.id, data)),
        // La cwd del prompt è cambiata (OSC 7, anche dentro tmux):
        // `[cwd]` è "file://host/path" con il path già percent-encoded.
        term.parser.registerOscHandler(7, (data) => {
          const rest = data.startsWith('file://') ? data.slice('file://'.length) : data
          const path = rest.slice(rest.indexOf('/'))
          if (path.startsWith('/')) window.api.pty.setCwd(session.id, decodeURIComponent(path))
          return true
        })
      )
      const offData = subscribePty(session.id, (data) => term.write(data))

      let timer: number | undefined
      const observer = new ResizeObserver(() => {
        window.clearTimeout(timer)
        timer = window.setTimeout(() => {
          if (host.clientWidth > 0 && host.clientHeight > 0) {
            fitIfChanged(term, host, session.id)
            gutter.paint()
          }
        }, 60)
      })
      observer.observe(host)

      return () => {
        window.clearTimeout(timer)
        observer.disconnect()
        host.removeEventListener('wheel', onWheel, { capture: true })
        offData()
        for (const listener of listeners) listener.dispose()
        gutter.dispose()
        forgetTerminal(page)
        term.dispose()
      }
    }

    void waitForFont().then(() => {
      if (cancelled) return
      teardown = mount()
    })

    return () => {
      cancelled = true
      teardown?.()
    }
  }, [session.id])

  useEffect(() => {
    if (!active) return
    const host = hostRef.current
    const term = host ? terminalOf(host) : null
    if (!term || !host) return
    const frame = requestAnimationFrame(() => {
      fitIfChanged(term, host, session.id)
      // Cambio sessione: la tastiera va al terminale che si sta guardando.
      term.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active, session.id])

  return (
    <section ref={pageRef} className={active ? 'pane active' : 'pane'} aria-hidden={!active}>
      <div className="terminal-host" ref={hostRef} data-session={session.id}>
        <ShortcutBar page={pageRef} />
      </div>
    </section>
  )
}

/**
 * Controlli del terminale, in basso a destra della card. `onMouseDown` con
 * `preventDefault` non ruba il focus: la selezione del testo resta intatta.
 */
function ShortcutBar({ page }: { page: React.RefObject<HTMLElement | null> }) {
  const fontSize = useSyncExternalStore(subscribeZoom, currentFontSize)
  const run = (action: () => void) => (event: React.MouseEvent) => {
    // Sul `mousedown` il pane risale già dal browser: nessuna chiusura stantia.
    event.preventDefault()
    action()
  }
  return (
    <div className="shortcut-bar" role="toolbar" aria-label="Terminal controls">
      <ShortcutButton label="Smaller text (⌘−)" run={run(() => applyZoom(-1))}>
        <MinusIcon />
      </ShortcutButton>
      <ShortcutButton label="Reset text size (⌘0)" run={run(() => applyZoom(0))} wide>
        {fontSize}
      </ShortcutButton>
      <ShortcutButton label="Bigger text (⌘+)" run={run(() => applyZoom(1))}>
        <PlusIcon />
      </ShortcutButton>
      <span className="shortcut-sep" />
      <ShortcutButton
        label="Scroll to bottom (⌘↵)"
        run={run(() => {
          const term = page.current ? terminalOf(page.current) : null
          term?.scrollToBottom()
          term?.focus()
        })}
      >
        <BottomIcon />
      </ShortcutButton>
    </div>
  )
}

interface ShortcutButtonProps {
  label: string
  wide?: boolean
  run(event: React.MouseEvent): void
  children: ReactNode
}

function ShortcutButton({ label, wide, run, children }: ShortcutButtonProps) {
  return (
    <button
      className={wide ? 'shortcut shortcut-wide' : 'shortcut'}
      title={label}
      aria-label={label}
      onMouseDown={run}
    >
      {children}
    </button>
  )
}

/**
 * `false` consuma il tasto (xterm non lo manda al PTY); `true` lo lascia a xterm.
 *
 * Lo zoom non si ferma al keydown: il keyup di ⌘+ arriva con `shiftKey`,
 * perché "+" è Shift+"=", e il PTY riceverebbe un "=" spurio.
 */
function onKeyEvent(event: KeyboardEvent): boolean {
  if (isZoomChord(event)) {
    if (event.type !== 'keydown') return false
    const zoomOut = event.code === 'Minus' || event.code === 'NumpadSubtract'
    const reset = event.code === 'Digit0' || event.code === 'Numpad0'
    applyZoom(reset ? 0 : zoomOut ? -1 : 1)
    return false
  }
  const mod = event.metaKey && !event.ctrlKey && !event.altKey

  if (event.type !== 'keydown') return true

  const term = terminalOf(event.target) ?? activeTerminal()
  if (!term) return true

  if (mod && event.key === 'Enter') {
    term.scrollToBottom()
    return false
  }
  // ⌘K: pulisci lo scrollback, il processo non ne sa nulla.
  if (mod && event.code === 'KeyK') {
    term.clear()
    return false
  }
  // Pagine, inizio e fine della scrollback: consumate qui, il programma non le riceve.
  if (event.shiftKey && !event.altKey && (event.key === 'PageUp' || event.key === 'PageDown')) {
    event.preventDefault()
    term.scrollLines((event.key === 'PageUp' ? -1 : 1) * (term.rows - 1))
    return false
  }
  if (
    mod &&
    !event.shiftKey &&
    (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
    // In alt screen (vim, less) ⌘↑/↓ restano input del programma.
    term.buffer.active.type === 'normal'
  ) {
    if (event.key === 'ArrowUp') term.scrollToTop()
    else term.scrollToBottom()
    return false
  }
  return true
}

const ZOOM_CODES = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0']

function isZoomChord(event: KeyboardEvent): boolean {
  return event.metaKey && !event.ctrlKey && !event.altKey && ZOOM_CODES.includes(event.code)
}

/**
 * Rotella: ⌘ (o ctrl, cioè il pinch) fa lo zoom; altrimenti si scorre qui.
 *
 * Lo scorrimento di xterm 6 non funziona dentro Electron: legge il legacy
 * `wheelDeltaY`, che Chromium riporta sempre 0 su un WheelEvent, quindi calcola
 * uno spostamento nullo. `event.deltaY` è invece corretto, e la coda frazionaria
 * dà lo scroll fluido del trackpad. Nell'alternate screen (vim, less) e quando
 * il programma ha attivato il mouse si lascia fare a xterm, che manda la
 * rotella al programma o la traduce in frecce.
 */
const wheelRemainder = new WeakMap<Terminal, number>()

function handleWheel(term: Terminal, event: WheelEvent): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault()
    event.stopPropagation()
    applyZoom(event.deltaY < 0 ? 1 : -1)
    return
  }
  if (
    term.buffer.active.type !== 'normal' ||
    term.modes.mouseTrackingMode !== 'none' ||
    event.deltaY === 0
  ) {
    return
  }

  const cell = cellSize(term)?.height ?? (term.options.fontSize ?? 13) * 1.2
  const unit = event.deltaMode === 1 ? cell : event.deltaMode === 2 ? cell * term.rows : 1
  // stessi 50px per "tacca" di xterm (deltaY/40 * 50 = 1.25 * deltaY).
  const pixels = (wheelRemainder.get(term) ?? 0) + event.deltaY * unit * 1.25
  const lines = Math.trunc(pixels / cell)
  wheelRemainder.set(term, pixels - lines * cell)
  if (lines !== 0) term.scrollLines(lines)
  event.preventDefault()
  event.stopPropagation()
}

/** `fitTerminal` ridimensiona xterm: manda il resize al PTY solo se righe/colonne cambiano. */
function fitIfChanged(term: Terminal, host: HTMLElement, id: string): void {
  if (fitTerminal(term, host)) window.api.pty.resize(id, term.cols, term.rows)
}

function MinusIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M2 5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M5 2v6M2 5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function BottomIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
      <path
        d="M5.5 1.5v6M2.5 4.8l3 3 3-3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
