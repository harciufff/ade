import type { IBufferCell, ITheme, Terminal } from '@xterm/xterm'

/**
 * "Extend" come Ghostty: la cornice attorno alla griglia (padding del pannello +
 * eventuali pixel residui) continua il colore delle celle sui bordi, così
 * nvim/opencode/htop non mostrano strisce nere ai lati.
 *
 * Il bordo inferiore resta fuori: l'ultima riga è quasi sempre una statusline a
 * blocchi (nvim, tmux, opencode), e riportarne i colori nel padding la faceva
 * sembrare alta il doppio, con le fasce che "colavano" verso il basso. Sotto la
 * griglia resta il fondo del pannello, già campionato al centro a sinistra.
 */

const PALETTE_KEYS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
] as const

const CUBE = [0, 95, 135, 175, 215, 255]
const SIDES = ['top', 'bottom', 'left', 'right'] as const
type Side = (typeof SIDES)[number]
/** Bordi che continuano le celle; il basso no (vedi commento in testa). */
const EXTENDED_SIDES = ['top', 'left', 'right'] as const

function hex(value: number): string {
  return `#${value.toString(16).padStart(6, '0')}`
}

/** Tabella xterm a 256 colori per gli indici che il tema non copre (16-255). */
function paletteColor(index: number, theme: ITheme): string | null {
  if (index < 16) return theme[PALETTE_KEYS[index]] ?? null
  if (index < 232) {
    const n = index - 16
    return hex(
      (CUBE[Math.floor(n / 36)] << 16) | (CUBE[Math.floor(n / 6) % 6] << 8) | CUBE[n % 6]
    )
  }
  const value = 8 + (index - 232) * 10
  return hex((value << 16) | (value << 8) | value)
}

function cellBackground(cell: IBufferCell | undefined, theme: ITheme, fallback: string): string {
  if (!cell) return fallback
  if (cell.isInverse()) {
    const fgDefault = theme.foreground || fallback
    if (cell.isFgRGB()) return hex(cell.getFgColor())
    if (cell.isFgPalette()) return paletteColor(cell.getFgColor(), theme) ?? fgDefault
    return fgDefault
  }
  if (cell.isBgDefault()) return fallback
  if (cell.isBgRGB()) return hex(cell.getBgColor())
  if (cell.isBgPalette()) return paletteColor(cell.getBgColor(), theme) ?? fallback
  return fallback
}

/** Sfondo della cella (0, metà viewport); null = sfondo di default del tema. */
export function sampleBackground(term: Terminal): string | null {
  const buffer = term.buffer.active
  const line = buffer.getLine(buffer.viewportY + Math.floor(term.rows / 2))
  const cell = line?.getCell(0)
  if (!cell || (!cell.isInverse() && cell.isBgDefault())) return null
  return cellBackground(cell, term.options.theme ?? {}, '') || null
}

function edgeColors(term: Terminal, side: Side, fallback: string): string[] {
  const buffer = term.buffer.active
  const theme = term.options.theme ?? {}
  const base = buffer.viewportY
  const colors: string[] = []

  if (side === 'left' || side === 'right') {
    const col = side === 'left' ? 0 : term.cols - 1
    for (let row = 0; row < term.rows; row++) {
      const line = buffer.getLine(base + row)
      const cell = line && col < line.length ? line.getCell(col) : undefined
      colors.push(cellBackground(cell, theme, fallback))
    }
  } else {
    const line = buffer.getLine(base + (side === 'top' ? 0 : term.rows - 1))
    for (let col = 0; col < term.cols; col++) {
      const cell = line && col < line.length ? line.getCell(col) : undefined
      colors.push(cellBackground(cell, theme, fallback))
    }
  }
  return colors
}

/** Gradiente a bande nette, accorpando celle consecutive dello stesso colore. */
function bandGradient(
  colors: string[],
  cellSize: number,
  axis: 'to bottom' | 'to right',
  leadOffset = 0,
  totalSpan = 0
): string {
  if (colors.length === 0) return 'none'
  const runs: Array<{ color: string; count: number }> = []
  for (const color of colors) {
    const prev = runs[runs.length - 1]
    if (prev && prev.color === color) prev.count += 1
    else runs.push({ color, count: 1 })
  }
  if (runs.length === 1) return runs[0].color

  let pos = leadOffset
  const stops = runs.map(({ color, count }, index) => {
    const start = index === 0 ? 0 : pos
    pos += count * cellSize
    const end = index === runs.length - 1 && totalSpan > 0 ? totalSpan : pos + 0.5
    return `${color} ${start.toFixed(2)}px ${end.toFixed(2)}px`
  })
  return `linear-gradient(${axis}, ${stops.join(', ')})`
}

/** Applica lo sfondo esteso sui 4 bordi attorno alla griglia, al massimo una volta per frame. */
export function attachExtend(
  panel: HTMLElement,
  term: Terminal
): { paint(): void; dispose(): void } {
  // Nessun colore letterale qui: se il token non è leggibile si ricade sullo
  // sfondo già risolto del tema xterm.
  const fallback =
    getComputedStyle(panel).getPropertyValue('--terminal-bg').trim() ||
    term.options.theme?.background ||
    'transparent'
  const layer = document.createElement('div')
  layer.className = 'term-extend'
  layer.setAttribute('aria-hidden', 'true')

  const bands = {} as Record<Side, HTMLSpanElement>
  for (const side of SIDES) {
    const band = document.createElement('span')
    band.className = `term-extend-${side}`
    layer.append(band)
    bands[side] = band
  }
  panel.append(layer)

  const cachedCss = new Map<Side, string>()
  let lastBase = ''
  let frame = 0
  let disposed = false

  const paint = (): void => {
    if (disposed || !term.element) return
    const screen = term.element.querySelector<HTMLElement>('.xterm-screen')
    if (!screen || panel.clientWidth === 0 || panel.clientHeight === 0) return

    const baseColor = sampleBackground(term) || fallback
    if (baseColor !== lastBase) {
      lastBase = baseColor
      panel.style.setProperty('--terminal-extend', baseColor)
    }

    const panelRect = panel.getBoundingClientRect()
    const screenRect = screen.getBoundingClientRect()
    if (screenRect.width === 0 || screenRect.height === 0) return

    const panelLeft = panelRect.left + panel.clientLeft
    const panelTop = panelRect.top + panel.clientTop
    const panelRight = panelLeft + panel.clientWidth
    const panelBottom = panelTop + panel.clientHeight

    const gaps = {
      left: Math.max(0, screenRect.left - panelLeft),
      right: Math.max(0, panelRight - screenRect.right),
      top: Math.max(0, screenRect.top - panelTop),
      bottom: Math.max(0, panelBottom - screenRect.bottom)
    }

    const cellWidth = screenRect.width / Math.max(1, term.cols)
    const cellHeight = screenRect.height / Math.max(1, term.rows)

    for (const side of EXTENDED_SIDES) {
      const gap = gaps[side]
      let css = ''
      if (gap > 0) {
        const vertical = side === 'left' || side === 'right'
        const fill = bandGradient(
          edgeColors(term, side, fallback),
          vertical ? cellHeight : cellWidth,
          vertical ? 'to bottom' : 'to right',
          vertical ? 0 : gaps.left,
          vertical ? screenRect.height : panel.clientWidth
        )
        const bg = fill.startsWith('linear-gradient') ? `background-image:${fill};` : `background-color:${fill};`
        if (side === 'top') {
          css = `top:0;left:0;right:0;height:${gap.toFixed(2)}px;${bg}`
        } else {
          const anchor = side === 'left' ? 'left:0' : 'right:0'
          css = `${anchor};top:${gaps.top.toFixed(2)}px;height:${screenRect.height.toFixed(2)}px;width:${gap.toFixed(2)}px;${bg}`
        }
      }
      if (cachedCss.get(side) === css) continue
      bands[side].style.cssText = css
      cachedCss.set(side, css)
    }
  }

  const schedule = (): void => {
    if (frame || disposed) return
    frame = requestAnimationFrame(() => {
      frame = 0
      paint()
    })
  }

  const disposables = [term.onRender(schedule), term.onScroll(schedule), term.onResize(schedule)]
  schedule()

  return {
    paint,
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      for (const disposable of disposables) disposable.dispose()
      layer.remove()
    }
  }
}
