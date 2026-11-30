import type { Terminal } from '@xterm/xterm'

/**
 * Gutter "bleed": la cornice attorno alla griglia (il padding del terminale)
 * viene dipinta con lo *stesso* sfondo che il programma sta usando sul bordo
 * adiacente, invece che con un colore fisso.
 *
 * Il terminale dipinge solo la griglia di celle; qualunque programma che scelga
 * un proprio sfondo (neovim + colorscheme, htop, less, tmux, btop, ...) lascia
 * scoperta la cornice, che resterebbe nera. Estendere il colore del bordo in
 * fuori rende la cornice invisibile per qualsiasi programma, senza configurare
 * niente per-programma. È lo stesso approccio di `window-padding-color =
 * extend` di Ghostty.
 *
 * Le strisce sono ricostruite a ogni render dal buffer xterm: per riga sui lati
 * verticali, per colonna su quelli orizzontali, così anche statusline e righe
 * evidenziate a tutta larghezza restano coerenti.
 *
 * Il colore di una cella si risolve come lo dipinge il renderer: attributi
 * `inverse`, `bold` (che sui colori base schiarisce), selezione, cursore
 * sull'ultima riga. Un bordo senza celle (riga o colonna oltre il cursore) non
 * è "nero": riprende l'ultimo colore davvero dipinto, così il fondo di neovim
 * non si incrina in una L nera in fondo alla griglia.
 */

export interface GutterTheme {
  /** Sfondo di default: usato per le celle senza colore esplicito. */
  background: string
  /** Foreground: è il colore di sfondo effettivo delle celle in reverse video. */
  foreground: string
  /** Tavolozza a 256 colori, indicizzata come il protocollo SGR. */
  palette: readonly string[]
}

export interface Gutter {
  paint(): void
  dispose(): void
}

type BandSide = 'left' | 'right' | 'top' | 'bottom'
const BAND_SIDES: readonly BandSide[] = ['left', 'right', 'top', 'bottom']

export interface GutterCell {
  isInverse(): boolean
  isBold(): boolean
  isFgRGB(): boolean
  isFgPalette(): boolean
  isBgRGB(): boolean
  isBgPalette(): boolean
  getFgColor(): number
  getBgColor(): number
}

/** Costruisce la tavolozza a 256 colori: 16 di tema + cubo 6×6×6 + scala di grigi. */
export function buildPalette(theme: Record<string, string | undefined>): string[] {
  const base = [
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
  ].map((key) => theme[key] ?? theme.foreground ?? '#d6d6db')

  const palette = [...base]
  const levels = [0, 95, 135, 175, 215, 255]
  for (const r of levels) {
    for (const g of levels) {
      for (const b of levels) palette.push(toHex(r, g, b))
    }
  }
  for (let i = 0; i < 24; i++) {
    const v = 8 + i * 10
    palette.push(toHex(v, v, v))
  }
  return palette
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function fromRgb(value: number): string {
  return toHex((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff)
}

/**
 * Colore di sfondo effettivo della cella, o `null` se la griglia finisce prima
 * (la posizione esiste in memoria ma non è dipinta). Con `bold` i colori base
 * salgono alla metà brillante, con `inverse` foreground e sfondo si scambiano.
 */
export function resolvedBackground(cell: GutterCell, theme: GutterTheme): string | null {
  if (cell.isInverse()) {
    const fg = cell.isFgRGB() ? fromRgb(cell.getFgColor()) : paletteAt(cell, theme)
    return fg ?? theme.foreground
  }
  if (cell.isBgRGB()) return fromRgb(cell.getBgColor())
  return paletteAt(cell, theme) ?? theme.background
}

function paletteAt(cell: GutterCell, theme: GutterTheme): string | null {
  if (!cell.isBgPalette()) return null
  const index = cell.getBgColor()
  return theme.palette[cell.isBold() && index < 8 ? index + 8 : index] ?? null
}

export function attachGutter(term: Terminal, host: HTMLElement, theme: GutterTheme): Gutter {
  const layer = document.createElement('div')
  layer.className = 'gutter'
  layer.setAttribute('aria-hidden', 'true')

  const bands = {} as Record<BandSide, HTMLElement>
  for (const side of BAND_SIDES) {
    const band = document.createElement('span')
    band.className = `gutter-${side}`
    layer.append(band)
    bands[side] = band
  }
  host.append(layer)

  const painted = new Map<BandSide, string>()
  const lastEdge: Partial<Record<BandSide, string>> = {}
  let frame = 0
  let disposed = false

  const backgroundAt = (line: number, col: number): string | null => {
    const row = term.buffer.active.getLine(line)
    if (!row || row.length <= col) return null
    const cell = row.getCell(col) as unknown as GutterCell | undefined
    return cell ? resolvedBackground(cell, theme) : null
  }

  const edgeColors = (side: BandSide): string[] => {
    const buffer = term.buffer.active
    const colors: string[] = []
    const fixed = buffer.viewportY
    const push = (line: number, col: number): void => {
      const color = backgroundAt(line, col)
      if (color) colors.push(color)
    }

    if (side === 'left' || side === 'right') {
      const col = side === 'left' ? 0 : term.cols - 1
      for (let row = 0; row < term.rows; row++) {
        const at = lastEdge[side]
        push(fixed + row, col)
        const next = colors[colors.length - 1]
        if (next !== undefined && next !== at) lastEdge[side] = next
      }
    } else {
      // Riga piena: o si riempie (segnaposto), o resta vuota e torna il ricordo.
      const line = fixed + (side === 'top' ? 0 : term.rows - 1)
      const startsWithCells = (term.buffer.active.getLine(line)?.length ?? 0) > 0
      const mark = colors.length
      for (let col = 0; col < term.cols; col++) push(line, col)
      for (let i = mark; i < colors.length; i++) lastEdge[side] = colors[i]
      if (!startsWithCells && !lastEdge[side] && colors.length === 0) {
        // Nessun bordo noto: ricade sul fondo del tema, come le altre celle vuote.
        colors.push(theme.background)
      }
    }

    // Una banda incompleta (fine buffer) riprende l'ultimo colore noto di quel lato.
    const last = colors[colors.length - 1] ?? lastEdge[side] ?? theme.background
    while (colors.length < (side === 'left' || side === 'right' ? term.rows : term.cols)) {
      colors.push(last)
    }
    return colors
  }

  /** Un `linear-gradient` a bande, una per cella, con le righe uguali accorpate. */
  const gradient = (colors: string[], cell: number, axis: 'to bottom' | 'to right'): string => {
    const runs: Array<{ color: string; count: number }> = []
    for (const color of colors) {
      const last = runs[runs.length - 1]
      if (last && last.color === color) last.count += 1
      else runs.push({ color, count: 1 })
    }
    let pos = 0
    const stops = runs.map(({ color, count }) => {
      const end = pos + count * cell
      // Il +0,5 evita cuciture da arrotondamento fra una banda e la successiva.
      const stop = `${color} ${pos.toFixed(2)}px ${(end + 0.5).toFixed(2)}px`
      pos = end
      return stop
    })
    return `linear-gradient(${axis}, ${stops.join(', ')})`
  }

  const paint = (): void => {
    if (disposed || !term.element) return
    const screen = term.element.querySelector<HTMLElement>('.xterm-screen')
    if (!screen || host.clientWidth === 0 || host.clientHeight === 0) return

    const hostRect = host.getBoundingClientRect()
    const screenRect = screen.getBoundingClientRect()
    const gaps = {
      left: Math.max(0, screenRect.left - hostRect.left),
      right: Math.max(0, hostRect.right - screenRect.right),
      top: Math.max(0, screenRect.top - hostRect.top),
      bottom: Math.max(0, hostRect.bottom - screenRect.bottom)
    }

    // Celle reali: la griglia può essere frazionaria per effetto dell'arrotondamento.
    const cellWidth = screenRect.width / Math.max(1, term.cols)
    const cellHeight = screenRect.height / Math.max(1, term.rows)

    for (const side of BAND_SIDES) {
      const gap = gaps[side]
      const vertical = side === 'left' || side === 'right'
      const size = Math.ceil(gap)

      let geometry: string
      if (side === 'top') geometry = `top:0;left:0;right:0;height:${size}px;`
      else if (side === 'bottom') geometry = `bottom:0;left:0;right:0;height:${size}px;`
      else {
        const anchor = side === 'left' ? 'left:0' : 'right:0'
        geometry = `${anchor};top:${gaps.top}px;bottom:${gaps.bottom}px;width:${size}px;`
      }

      const image =
        gap > 0
          ? `background-image:${gradient(
              edgeColors(side),
              vertical ? cellHeight : cellWidth,
              vertical ? 'to bottom' : 'to right'
            )};`
          : ''
      const css = geometry + image

      // Una sola scrittura, e solo quando cambia davvero qualcosa.
      if (painted.get(side) === css) continue
      bands[side].style.cssText = css
      painted.set(side, css)
    }
  }

  const schedule = (): void => {
    if (frame !== 0 || disposed) return
    frame = requestAnimationFrame(() => {
      frame = 0
      paint()
    })
  }

  const subscriptions = [
    term.onRender(() => schedule()),
    term.onResize(() => {
      for (const side of BAND_SIDES) delete lastEdge[side]
      schedule()
    })
  ]

  return {
    paint,
    dispose(): void {
      disposed = true
      if (frame !== 0) cancelAnimationFrame(frame)
      for (const subscription of subscriptions) subscription.dispose()
      layer.remove()
    }
  }
}
