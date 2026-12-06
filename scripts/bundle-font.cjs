/**
 * Genera i webfont dell'app in woff2, spediti dentro il pacchetto.
 *
 * Perché: interfaccia e terminale usano JetBrains Mono NF (anche per le icone
 * Nerd Font), il wordmark HATCH usa Iosevka NF. Nessuno dei due deve essere
 * installato dall'utente; il font viaggia col pacchetto e viene caricato via
 * `@font-face`. Qui però serve rimpicciolirlo: i TTF completi sono di diversi
 * MB, il sottoinsieme scende a poche centinaia di KB.
 *
 * Uso:
 *   node scripts/bundle-font.cjs [cartella-dei-ttf]
 * Default: ~/Library/Fonts (macOS) e /usr/share/fonts (Linux).
 *
 * Licenza: entrambe le famiglie sono SIL OFL 1.1, la ridistribuzione dentro
 * un'app è permessa tenendo la licenza accanto al font (vedi iosevka-OFL.txt e
 * jetbrains-mono-OFL.txt nella cartella di output).
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const subsetFont = require('subset-font')

const OUT_DIR = path.join(__dirname, '..', 'src', 'renderer', 'src', 'assets', 'fonts')

/** Codepoint da tenere: testo, simboli da TUI e tutte le aree PUA delle icone. */
const RANGES = [
  [0x20, 0x7e], // ASCII
  [0xa0, 0x24f], // Latin-1, Latin Ext-A/B, IPA
  [0x2b0, 0x36f], // modificatori, diacritici
  [0x370, 0x3ff], // Greco
  [0x400, 0x52f], // Cirillico
  [0x1e00, 0x1eff], // Latin Extended Additional
  [0x2000, 0x20ff], // punteggiatura, valute, segni combinanti
  [0x2100, 0x218f], // letterlike, numerali
  [0x2190, 0x23ff], // frecce, operatori matematici, tecnici
  [0x2400, 0x27ef], // control pictures, box drawing, blocchi, geometrici, simboli
  [0x27f0, 0x2bff], // frecce varie, braille, frecce supplementari
  [0x2e00, 0x2e7f], // punteggiatura supplementare
  [0x3000, 0x30ff], // punteggiatura CJK, kana
  [0xe000, 0xf8ff], // PUA: powerline, devicons, font-awesome, codicons, NFv3
  [0xf0000, 0xf1aff], // PUA-A: Material Design Icons
  [0x1fb00, 0x1fbff] // simboli per informatica storica
]

const CHARSET = RANGES.map(([from, to]) => {
  let out = ''
  for (let cp = from; cp <= to; cp++) out += String.fromCodePoint(cp)
  return out
}).join('')

const FACES = [
  { source: 'JetBrainsMonoNerdFontMono-Regular.ttf', target: 'jetbrains-mono-nf-regular.woff2' },
  { source: 'JetBrainsMonoNerdFontMono-Bold.ttf', target: 'jetbrains-mono-nf-bold.woff2' },
  // Iosevka serve solo al wordmark, che è bold: il peso 400 non viene spedito.
  { source: 'IosevkaNerdFontMono-Bold.ttf', target: 'iosevka-nf-bold.woff2' }
]

function sourceDirs() {
  const given = process.argv[2]
  if (given) return [given]
  return [
    path.join(os.homedir(), 'Library', 'Fonts'),
    '/Library/Fonts',
    '/usr/share/fonts/truetype/iosevka',
    '/usr/share/fonts/iosevka'
  ]
}

const dir = sourceDirs().find((candidate) =>
  FACES.every((face) => fs.existsSync(path.join(candidate, face.source)))
)
if (!dir) {
  console.error(
    `JetBrains Mono NF e Iosevka NF (variante Mono) non trovate. Passa la cartella che le contiene.\n` +
      `Cercata in: ${sourceDirs().join(', ')}`
  )
  process.exit(1)
}

fs.mkdirSync(OUT_DIR, { recursive: true })

void (async () => {
  for (const face of FACES) {
    const source = fs.readFileSync(path.join(dir, face.source))
    const subset = await subsetFont(source, CHARSET, { targetFormat: 'woff2' })
    const target = path.join(OUT_DIR, face.target)
    fs.writeFileSync(target, subset)
    console.log(
      `${face.target}: ${(source.length / 1024 / 1024).toFixed(1)} MB -> ${(subset.length / 1024).toFixed(0)} KB`
    )
  }

  // Le licenze sono già versionate: qui ricordiamo solo di tenerle aggiornate
  // se cambia il font di partenza.
  for (const license of ['iosevka-OFL.txt', 'jetbrains-mono-OFL.txt']) {
    if (!fs.existsSync(path.join(OUT_DIR, license))) {
      console.warn(`attenzione: manca ${license} accanto ai font`)
    }
  }
  console.log('fatto')
})()
