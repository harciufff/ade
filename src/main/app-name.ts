/**
 * Nome "meme" mostrato una volta in cima alla finestra (non più per sessione):
 * cambia a ogni avvio dell'app. La pool si rimescola quando finisce.
 */
const NAMES = [
  'noodling',
  'shimmying',
  'pondering',
  'spelunking',
  'wibbling',
  'sashaying',
  'percolating',
  'doodling',
  'simmering',
  'moseying',
  'gallivanting',
  'lollygagging',
  'finagling',
  'bamboozling',
  'reticulating',
  'conjuring',
  'clacking',
  'crunching',
  'moonwalking',
  'zigzagging',
  'puttering',
  'smooshing',
  'tumbling',
  'whirring',
  'flibbertigibbeting',
  'skedaddling',
  'scampering',
  'twiddling',
  'honking',
  'booping'
]

let pool: string[] = []

export function randomAppName(): string {
  if (pool.length === 0) pool = [...NAMES].sort(() => Math.random() - 0.5)
  return pool.pop() ?? NAMES[0]
}
