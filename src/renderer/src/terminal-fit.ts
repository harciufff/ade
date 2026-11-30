import type { Terminal } from '@xterm/xterm'

/**
 * Adatta righe/colonne al riquadro disponibile.
 *
 * Il `FitAddon` di xterm non è utilizzabile con un contenitore che ha padding:
 * misura il `getComputedStyle().width` del contenitore, che con
 * `box-sizing: border-box` è la larghezza *border box*, e sottrae solo il
 * padding dell'elemento `.xterm` (qui inesistente). Il padding del contenitore
 * viene così ignorato e la griglia sborda: la colonna più a destra finisce
 * tagliata fuori e non resta nessuna cornice.
 *
 * Qui la matematica è sul content box effettivo (client size meno i padding
 * calcolati), così la griglia sta sempre dentro la cornice.
 */

/**
 * Spazio extra riservato: la scrollbar è spostata nella cornice destra (vedi
 * styles.css), quindi non ruba colonne e non si riserva niente.
 */
const RESERVED_WIDTH = 0

interface CellSize {
  width: number
  height: number
}

interface TerminalInternals {
  _core?: {
    _renderService?: { dimensions?: { css?: { cell?: Partial<CellSize> } } }
  }
}

/** Cella vera, misurata dal renderer per il font corrente. */
export function cellSize(term: Terminal): CellSize | null {
  const cell = (term as unknown as TerminalInternals)._core?._renderService?.dimensions?.css?.cell
  if (cell?.width && cell.height) return { width: cell.width, height: cell.height }

  // Ripiego pubblico: ricava la cella dalla griglia già disegnata.
  const screen = term.element?.querySelector<HTMLElement>('.xterm-screen')
  if (!screen || term.cols === 0 || term.rows === 0) return null
  const rect = screen.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  return { width: rect.width / term.cols, height: rect.height / term.rows }
}

/** Un passo in più era una riga di `overflow`: in xterm 6 righe e colonne non hanno margine. */
const SLACK = 0

/** Ritorna true se righe o colonne sono cambiate (il PTY va avvisato). */
export function fitTerminal(term: Terminal, host: HTMLElement): boolean {
  const cell = cellSize(term)
  if (!cell) return false

  const style = getComputedStyle(host)
  const paddingX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  const paddingY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)

  const availableWidth = host.clientWidth - paddingX - RESERVED_WIDTH
  const availableHeight = host.clientHeight - paddingY
  if (availableWidth <= 0 || availableHeight <= 0) return false

  const cols = Math.max(2, Math.floor(availableWidth / cell.width) - SLACK)
  const rows = Math.max(1, Math.floor(availableHeight / cell.height) - SLACK)
  if (cols === term.cols && rows === term.rows) return false

  term.resize(cols, rows)
  return true
}
