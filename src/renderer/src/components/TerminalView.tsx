import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef } from 'react'
import { parseOrbOsc, type OrbInfo } from '../state/orb'
import { subscribePty } from '../state/pty-bus'
import type { Session } from '../state/sessions'

const FONT_FAMILY =
  '"Berkeley Mono", "SF Mono", "JetBrains Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace'
const FONT_SIZE = 13
const THEME = {
  background: '#000000',
  foreground: '#d6d6db',
  cursor: '#e7e7ea',
  cursorAccent: '#000000',
  selectionBackground: 'rgba(122, 162, 247, 0.28)',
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

interface TerminalViewProps {
  session: Session
  active: boolean
  onTitle(title: string): void
  onOrb(info: OrbInfo): void
}

export function TerminalView({ session, active, onTitle, onOrb }: TerminalViewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const onOrbRef = useRef(onOrb)
  onOrbRef.current = onOrb

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const term = new Terminal({
      fontFamily: FONT_FAMILY,
      fontSize: FONT_SIZE,
      lineHeight: 1.2,
      letterSpacing: 0,
      fontWeight: '400',
      fontWeightBold: '600',
      theme: THEME,
      cursorBlink: true,
      cursorStyle: 'block',
      macOptionIsMeta: true,
      scrollback: 10_000
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)

    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
      // shortcut: WebGL sempre attivo; se il contesto si perde si torna al renderer DOM.
    } catch {
      // fallback al renderer DOM
    }

    termRef.current = term
    fitRef.current = fit
    fitIfChanged(term, fit, session.id)

    // Prima del flush del buffer: un OSC title nel primo output non va perso.
    const orbListener = term.parser.registerOscHandler(3008, (data) => {
      const info = parseOrbOsc(data)
      if (info) {
        onOrbRef.current(info)
        // La cwd della VM serve al main per far ripartire la shell locale dopo `exit`.
        window.api.pty.setCwd(session.id, info.cwd)
      }
      return true
    })
    const titleListener = term.onTitleChange((title) => onTitleRef.current(title))
    const offData = subscribePty(session.id, (data) => term.write(data))
    const inputListener = term.onData((data) => window.api.pty.write(session.id, data))

    let timer: number | undefined
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (host.clientWidth > 0 && host.clientHeight > 0) fitIfChanged(term, fit, session.id)
      }, 60)
    })
    observer.observe(host)

    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      offData()
      inputListener.dispose()
      titleListener.dispose()
      orbListener.dispose()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [session.id])

  useEffect(() => {
    if (!active) return
    const term = termRef.current
    const fit = fitRef.current
    if (!term || !fit) return
    const frame = requestAnimationFrame(() => fitIfChanged(term, fit, session.id))
    return () => cancelAnimationFrame(frame)
  }, [active, session.id])

  return (
    <section className={active ? 'pane active' : 'pane'} aria-hidden={!active}>
      <div className="terminal-host" ref={hostRef} />
    </section>
  )
}

/** `fit()` ridimensiona xterm: manda il resize al PTY solo se righe/colonne cambiano. */
function fitIfChanged(term: Terminal, fit: FitAddon, id: string): void {
  const cols = term.cols
  const rows = term.rows
  fit.fit()
  if (term.cols !== cols || term.rows !== rows) window.api.pty.resize(id, term.cols, term.rows)
}
