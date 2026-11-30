/**
 * Font del terminale e dimensione dei caratteri.
 *
 * Il font con le icone viaggia con l'app (vedi fonts.css): non serve averlo
 * installato nel sistema. Restano in coda i font di sistema come ripiego.
 */
const BUNDLED_FONT = '"Iosevka NF Orbade"'

/** Font di ripiego per i glifi fuori dal font monospaziato (→, ✓, ❯, ●, ↻, …). */
export const SYMBOL_FALLBACK =
  '"Apple Symbols", "Symbols Nerd Font", "Zapf Dingbats", "Segoe UI Symbol"'

export const FONT_FAMILY = `${BUNDLED_FONT}, ${SYMBOL_FALLBACK}, "Berkeley Mono", "SF Mono", "JetBrains Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`

/*
 * Scorciatoia voluta: niente comandi di zoom di Chromium sulla finestra, il
 * "⤢ caratteri" è tutto qui. Il PTY riporta sempre il proprio `fontSize` al
 * buffer condiviso a ogni resize, quindi i terminali già montati seguono.
 */
export const FONT_SIZE = { default: 13, min: 8, max: 40, step: 1 } as const

export function clampFontSize(size: number): number {
  return Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, Math.round(size)))
}

let current: number = FONT_SIZE.default

export function currentFontSize(): number {
  return current
}

export function setFontSize(size: number): void {
  current = clampFontSize(size)
}

/**
 * xterm misura la cella quando viene aperto: se il font non fosse ancora
 * caricato misurerebbe il ripiego e la griglia resterebbe sbagliata, perché
 * xterm non riosserva `document.fonts`. Per questo il terminale si monta solo a
 * font pronto; l'output del PTY nel frattempo resta bufferizzato (pty-bus).
 */
export async function waitForFont(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`400 ${current}px ${BUNDLED_FONT}`),
      document.fonts.load(`700 ${current}px ${BUNDLED_FONT}`)
    ])
  } catch {
    // Font non disponibile: si monta comunque e vale la catena di ripiego.
  }
}
