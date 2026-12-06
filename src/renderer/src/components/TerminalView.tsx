import type { IDisposable, ITheme } from '@xterm/xterm'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { parseOrbOsc, type OrbInfo } from '../state/orb'
import { subscribePty } from '../state/pty-bus'
import type { Session } from '../state/sessions'
import { attachExtend } from '../terminal-extend'
import { cellSize, fitTerminal } from '../terminal-fit'
import { FONT_SIZE, FONT_FAMILY, waitForFont } from '../terminal-font'
import { attachScrollbar } from '../terminal-scrollbar'
import { activeTerminal, forgetTerminal, rememberTerminal, terminalOf } from '../terminal-zoom'

/** I colori vivono solo in tokens.css: xterm li legge da lì. */
function terminalTheme(): ITheme {
  const style = getComputedStyle(document.documentElement)
  const color = (token: string): string => style.getPropertyValue(token).trim()
  return {
    background: color('--terminal-bg'),
    foreground: color('--terminal-fg'),
    cursor: color('--terminal-cursor'),
    cursorAccent: color('--terminal-cursor-accent'),
    selectionBackground: color('--terminal-selection-bg'),
    selectionForeground: color('--terminal-selection-fg'),
    scrollbarSliderBackground: color('--terminal-scrollbar'),
    scrollbarSliderHoverBackground: color('--terminal-scrollbar-hover'),
    scrollbarSliderActiveBackground: color('--terminal-scrollbar-active'),
    black: color('--ansi-0'),
    red: color('--ansi-1'),
    green: color('--ansi-2'),
    yellow: color('--ansi-3'),
    blue: color('--ansi-4'),
    magenta: color('--ansi-5'),
    cyan: color('--ansi-6'),
    white: color('--ansi-7'),
    brightBlack: color('--ansi-8'),
    brightRed: color('--ansi-9'),
    brightGreen: color('--ansi-10'),
    brightYellow: color('--ansi-11'),
    brightBlue: color('--ansi-12'),
    brightMagenta: color('--ansi-13'),
    brightCyan: color('--ansi-14'),
    brightWhite: color('--ansi-15')
  }
}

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
  canFocus: boolean
  onTitle(title: string): void
  onOrb(info: OrbInfo): void
}

export function TerminalView({ session, active, canFocus, onTitle, onOrb }: TerminalViewProps) {
  const pageRef = useRef<HTMLElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const extendRef = useRef<{ paint(): void } | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active
  const canFocusRef = useRef(canFocus)
  canFocusRef.current = canFocus
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const onOrbRef = useRef(onOrb)
  onOrbRef.current = onOrb

  // La cornice misura in `em`: dopo un cambio di dimensione il fit va rifatto
  // prima del paint, altrimenti la griglia resta dimensionata sul padding vecchio.
  useLayoutEffect(() => {
    const host = hostRef.current
    const page = pageRef.current
    const term = page ? terminalOf(page) : null
    if (host && term) fitIfChanged(term, host, session.id)
  }, [session.id])

  useEffect(() => {
    const host = hostRef.current
    const page = pageRef.current
    if (!host || !page) return

    let teardown: (() => void) | null = null
    let cancelled = false
    let focusFrame = 0

    const mount = (): (() => void) => {
      const term = new Terminal({
        fontFamily: FONT_FAMILY,
        fontSize: FONT_SIZE.default,
        lineHeight: 1.15,
        letterSpacing: 0,
        fontWeight: '400',
        fontWeightBold: '700',
        theme: terminalTheme(),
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

      // La rotella si gestisce qui, in cattura: dentro xterm 6 il suo handler
      // legge `wheelDeltaY` (sempre 0 su Chromium) e per di più chiama
      // stopPropagation, quindi un handler normale non lo vedrebbe.
      const onWheel = (event: WheelEvent): void => handleWheel(term, event)
      page.addEventListener('wheel', onWheel, { capture: true, passive: false })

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

      // All'avvio o apertura nuova sessione il terminale monta dopo waitForFont():
      // mette il focus qui (e al frame successivo, dopo layout/chiusura palette).
      if (activeRef.current && canFocusRef.current) {
        term.focus()
        focusFrame = requestAnimationFrame(() => {
          focusFrame = 0
          if (!cancelled && activeRef.current && canFocusRef.current) {
            fitIfChanged(term, host, session.id)
            term.focus()
          }
        })
      }

      const extend = attachExtend(page, term)
      extendRef.current = extend
      const track = scrollRef.current
      const scrollbar = track ? attachScrollbar(page, track, term) : { dispose: () => {} }

      // Se il font finisce di caricarsi dopo open, la cella va rimisurata.
      void document.fonts.ready.then(() => {
        if (!cancelled) fitIfChanged(term, host, session.id)
      })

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
            extend.paint()
          }
        }, 60)
      })
      observer.observe(host)

      return () => {
        cancelAnimationFrame(focusFrame)
        window.clearTimeout(timer)
        observer.disconnect()
        page.removeEventListener('wheel', onWheel, { capture: true })
        offData()
        for (const listener of listeners) listener.dispose()
        extendRef.current = null
        extend.dispose()
        scrollbar.dispose()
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
    if (!active || !canFocus) return
    const host = hostRef.current
    const term = host ? terminalOf(host) : null
    if (!term || !host) return
    const frame = requestAnimationFrame(() => {
      fitIfChanged(term, host, session.id)
      extendRef.current?.paint()
      // Cambio sessione o chiusura palette: la tastiera va al terminale attivo.
      term.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active, canFocus, session.id])

  return (
    <section ref={pageRef} className={active ? 'pane active' : 'pane'} aria-hidden={!active}>
      <div className="terminal-host" ref={hostRef} data-session={session.id} />
      <div className="term-scrollbar" ref={scrollRef}>
        <div className="term-thumb" />
      </div>
    </section>
  )
}

/**
 * `false` consuma il tasto (xterm non lo manda al PTY); `true` lo lascia a xterm.
 *
 * Lo zoom non passa di qui: App lo intercetta in cattura su window, prima del
 * textarea, così funziona anche quando il focus non è nel terminale.
 */
function onKeyEvent(event: KeyboardEvent): boolean {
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
  // Scorciatoie dell'app: xterm non deve mandarle al PTY. Il keydown della
  // finestra le esegue (⌘T launcher, ⌘W chiudi, ⌘1-9 sessione).
  if (isAppChord(event)) return false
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

function isAppChord(event: KeyboardEvent): boolean {
  if (!event.metaKey || event.ctrlKey || event.altKey) return false
  if (event.code === 'KeyT' || event.code === 'KeyW') return true
  if (/^Digit[1-9]$/.test(event.code)) return true
  return event.shiftKey && (event.code === 'BracketLeft' || event.code === 'BracketRight')
}

/**
 * Rotella: solo scorrimento, mai zoom.
 *
 * Da qui lo zoom è stato tolto del tutto. Su macOS il pinch del trackpad arriva
 * come un wheel con ctrlKey, e lo scroll inerziale continua per circa un secondo
 * dopo che le dita si sono alzate: se in quel momento si preme ⌘, i wheel
 * residui hanno metaKey e diventavano passi di zoom, cioè il carattere cambiava
 * da solo. Ora ctrl (pinch sintetizzato o ctrl+scroll) si consuma e basta — né
 * zoom né scroll — e ⌘+scroll scorre normalmente. Il corpo del carattere si
 * cambia solo con ⌘+/⌘−/⌘0 in keydown (App.tsx).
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
  // Pinch del trackpad (o ctrl+scroll): si blocca qui, senza zoom né scroll.
  if (event.ctrlKey) {
    event.preventDefault()
    event.stopPropagation()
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

/**
 * Prima riga sull'asse di `--first-line-center`: il padding è
 * `centro - metà riga`, e la metà riga è quella vera di xterm (altezza della
 * cella), non `0.5em`: la cella è char height × line-height e cambia con lo zoom.
 * Il valore va in `--first-line-offset`, così la formula resta in CSS.
 */
function alignFirstLine(host: HTMLElement, term: Terminal): void {
  const cell = cellSize(term)
  const panel = host.parentElement
  if (!cell || !panel) return
  const center = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--first-line-center')
  )
  const panelPadding = Number.parseFloat(getComputedStyle(panel).paddingTop)
  if (!Number.isFinite(center) || !Number.isFinite(panelPadding)) return
  const offset = Math.max(0, center - panelPadding - cell.height / 2)
  host.style.setProperty('--first-line-offset', `${offset.toFixed(2)}px`)
}

/** `fitTerminal` ridimensiona xterm: manda il resize al PTY solo se righe/colonne cambiano. */
function fitIfChanged(term: Terminal, host: HTMLElement, id: string): void {
  alignFirstLine(host, term)
  if (fitTerminal(term, host)) window.api.pty.resize(id, term.cols, term.rows)
}


