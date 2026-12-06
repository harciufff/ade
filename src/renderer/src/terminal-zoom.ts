import type { Terminal } from '@xterm/xterm'
import { clampFontSize, FONT_SIZE } from './terminal-font'

interface Mounted {
  term: Terminal
  /** Riadatta righe/colonne e avvisa il PTY: un font più grande mangia colonne. */
  refit(): void
}

/** Terminale di ogni pane: le scorciatoie lo raggiungono dal DOM. */
const terminals = new WeakMap<Element, Mounted>()

export function rememberTerminal(page: Element, term: Terminal, refit: () => void): void {
  terminals.set(page, { term, refit })
}

export function forgetTerminal(page: Element): void {
  terminals.delete(page)
}

export function terminalOf(node: EventTarget | null): Terminal | null {
  const page = node instanceof Element ? node.closest('.pane') : null
  return page ? (terminals.get(page)?.term ?? null) : null
}

/**
 * Terminale del pane attivo (`.pane.active`, cioè `activeId`): è l'unico
 * bersaglio dello zoom, non quello sotto il puntatore. Con il chooser aperto il
 * pane attivo è il chooser, che non ha terminale montato: qui non c'è niente.
 */
function activeMounted(): Mounted | null {
  const page = document.querySelector<Element>('.pane.active')
  return page ? (terminals.get(page) ?? null) : null
}

export function activeTerminal(): Terminal | null {
  return activeMounted()?.term ?? null
}

/*
 * I tasti si leggono dal carattere (`key`), non dalla posizione fisica
 * (`code`): su una tastiera italiana "+" sta sul tasto che sulla US è `]`,
 * quindi `code` è BracketRight e non Equal. I `code` restano solo per il
 * tastierino numerico, che manda `+`/`-` ma non sempre un `key` affidabile.
 */
const ZOOM_KEYS = ['+', '=', '-', '_', '0']
const ZOOM_CODES = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0']

export function isZoomChord(event: KeyboardEvent): boolean {
  if (!event.metaKey || event.ctrlKey || event.altKey) return false
  return ZOOM_KEYS.includes(event.key) || ZOOM_CODES.includes(event.code)
}

export function zoomStep(event: KeyboardEvent): number {
  if (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') return 0
  if (event.key === '-' || event.key === '_') return -1
  if (event.code === 'Minus' || event.code === 'NumpadSubtract') return -1
  return 1
}

/**
 * Zoom della sola sessione attiva. Lo stato è `term.options.fontSize`, quindi
 * ogni pane tiene il proprio corpo e cambiando sessione non si tocca niente.
 * `fontSize` di xterm rifà la misura della cella; poi quel pane rifà il fit
 * (righe/colonne al PTY) e riallinea la prima riga, altrimenti la griglia
 * crescerebbe oltre la cornice e l'ultima colonna sparirebbe.
 */
export function applyZoom(steps: number): void {
  const mounted = activeMounted()
  if (!mounted) return
  const current = mounted.term.options.fontSize ?? FONT_SIZE.default
  const next = clampFontSize(steps === 0 ? FONT_SIZE.default : current + steps)
  if (next === current) return
  mounted.term.options.fontSize = next
  // xterm rimisura la cella quando cambia `fontSize`, ma non promette che sia
  // già successo: un fit nello stesso tick leggerebbe la cella vecchia e la
  // griglia resterebbe dimensionata sul corpo precedente (righe/colonne al PTY
  // sbagliate, ultima riga e ultima colonna fuori dal pannello). Il fit si
  // ripete quindi ai due frame successivi, quando la misura è quella nuova.
  refitSoon(mounted)
}

function refitSoon(mounted: Mounted): void {
  mounted.refit()
  requestAnimationFrame(() => {
    mounted.refit()
    requestAnimationFrame(() => mounted.refit())
  })
}
