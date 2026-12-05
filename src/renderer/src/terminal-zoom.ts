import type { Terminal } from '@xterm/xterm'
import { clampFontSize, currentFontSize, FONT_SIZE, setFontSize } from './terminal-font'

interface Mounted {
  term: Terminal
  /** Riadatta righe/colonne e avvisa il PTY: un font più grande mangia colonne. */
  refit(): void
}

/** Terminale di ogni pane: le scorciatoie lo raggiungono dal DOM. */
const terminals = new WeakMap<Element, Mounted>()

/** Ultimo pane sotto il puntatore: i keyup di ⌘ arrivano alla finestra, senza target. */
let active: (() => Terminal | null) | null = null

const zoomListeners = new Set<() => void>()

export function rememberTerminal(page: Element, term: Terminal, refit: () => void): void {
  terminals.set(page, { term, refit })
  active = () => terminalOf(page)
}

export function forgetTerminal(page: Element): void {
  terminals.delete(page)
}

export function terminalOf(node: EventTarget | null): Terminal | null {
  const page = node instanceof Element ? node.closest('.pane') : null
  return page ? (terminals.get(page)?.term ?? null) : null
}

/** Il terminale dell'ultimo pane puntato (per menu e keyup). */
export function activeTerminal(): Terminal | null {
  return active?.() ?? null
}

/** La barra comandi mostra il corpo del carattere: si iscrive qui per ridisegnarlo. */
export function subscribeZoom(listener: () => void): () => void {
  zoomListeners.add(listener)
  return () => {
    zoomListeners.delete(listener)
  }
}

export const ZOOM_CODES = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0']

export function isZoomChord(event: KeyboardEvent): boolean {
  return event.metaKey && !event.ctrlKey && !event.altKey && ZOOM_CODES.includes(event.code)
}

export function zoomStepFromCode(code: string): number {
  if (code === 'Digit0' || code === 'Numpad0') return 0
  if (code === 'Minus' || code === 'NumpadSubtract') return -1
  return 1
}

/**
 * Zoom su *ogni* terminale: sono la stessa vista, con un carattere solo.
 * `fontSize` di xterm rifà misura della cella; poi ogni pane deve rifare il fit,
 * altrimenti la griglia cresce oltre la cornice e l'ultima colonna sparisce.
 */
export function applyZoom(steps: number): void {
  if (steps === 0) setFontSize(FONT_SIZE.default)
  else setFontSize(clampFontSize(currentFontSize() + steps))
  for (const page of document.querySelectorAll('.pane')) {
    const mounted = terminals.get(page)
    if (!mounted) continue
    if (mounted.term.options.fontSize === currentFontSize()) continue
    mounted.term.options.fontSize = currentFontSize()
    mounted.refit()
  }
  for (const listener of zoomListeners) listener()
}
