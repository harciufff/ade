/**
 * Genera i webfont del terminale: sottoinsieme di Iosevka Nerd Font (variante
 * Mono) in woff2, spedito dentro l'app.
 *
 * Perché: le icone Nerd Font devono vedersi appena si avvia orbade, senza che
 * l'utente installi niente nel sistema. Il font quindi viaggia col pacchetto e
 * viene caricato via `@font-face`; qui però serve rimpicciolirlo, perché il TTF
 * originale è di ~14 MB e il sottoinsieme scende a poche centinaia di KB.
 *
 * Uso:
 *   node scripts/bundle-font.cjs [cartella-dei-ttf]
 * Default: ~/Library/Fonts (macOS) e /usr/share/fonts (Linux).
 *
 * Licenza: Iosevka è SIL OFL 1.1, la ridistribuzione dentro un'app è permessa
 * tenendo la licenza accanto al font (vedi OFL.txt nella cartella di output).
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
  { source: 'IosevkaNerdFontMono-Regular.ttf', target: 'iosevka-nf-regular.woff2' },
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
    `Iosevka Nerd Font (variante Mono) non trovata. Passa la cartella che la contiene.\n` +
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

  // La licenza OFL.txt della cartella è già versionata: qui ricordiamo solo di
  // tenerla aggiornata se cambia il font di partenza.
  if (!fs.existsSync(path.join(OUT_DIR, 'OFL.txt'))) {
    console.warn('attenzione: manca OFL.txt accanto ai font')
  }
  console.log('fatto')
})()
