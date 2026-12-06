/**
 * Font del terminale e limiti del corpo del carattere.
 *
 * JetBrains Mono NF viaggia con l'app (assets/fonts + fonts.css): è la prima
 * famiglia, così la griglia e le icone non dipendono dal sistema. È lo stesso
 * font dell'interfaccia; Iosevka resta solo nel wordmark.
 */
const BUNDLED_FONT = '"JetBrains Mono NF Hatch"'

export const FONT_FAMILY = `${BUNDLED_FONT}, ui-monospace, "SF Mono", Menlo, Consolas, monospace`

/*
 * Lo zoom è per sessione: la dimensione vive in `term.options.fontSize` del
 * singolo terminale, non in un numero condiviso. Qui restano solo il default
 * (ogni sessione e il chooser partono da qui, niente è salvato al riavvio) e i
 * limiti. Scorciatoia voluta: nessun comando di zoom di Chromium, la finestra
 * non viene mai riscalata.
 *
 * 14px: JetBrains Mono è più larga di Iosevka (0,6em contro 0,5em per cella),
 * quindi a 16px la griglia perdeva ~25 colonne. A 14px la cella è 8,4px, cioè
 * quasi gli 8px di Iosevka a 16: si rientra nelle ~119 colonne di prima.
 */
export const FONT_SIZE = { default: 14, min: 8, max: 40 } as const

export function clampFontSize(size: number): number {
  return Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, Math.round(size)))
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
      document.fonts.load(`400 ${FONT_SIZE.default}px ${BUNDLED_FONT}`),
      document.fonts.load(`700 ${FONT_SIZE.default}px ${BUNDLED_FONT}`)
    ])
  } catch {
    // Font non disponibile: si monta comunque e vale la catena di ripiego.
  }
}
