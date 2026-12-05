/**
 * Font del terminale e dimensione dei caratteri.
 *
 * Iosevka NF viaggia con l'app (assets/fonts + fonts.css): è la prima famiglia,
 * così la griglia non dipende da cosa è installato nel sistema.
 */
const BUNDLED_FONT = '"Iosevka NF Hatch"'

export const FONT_FAMILY = `${BUNDLED_FONT}, ui-monospace, "SF Mono", Menlo, Consolas, monospace`

/*
 * Scorciatoia voluta: niente comandi di zoom di Chromium sulla finestra, il
 * "⤢ caratteri" è tutto qui. Il PTY riporta sempre il proprio `fontSize` al
 * buffer condiviso a ogni resize, quindi i terminali già montati seguono.
 */
export const FONT_SIZE = { default: 16, min: 8, max: 40, step: 1 } as const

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
