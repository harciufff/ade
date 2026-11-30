/**
 * node-pty 1.1.0 pubblica il prebuild macOS con `spawn-helper` non eseguibile
 * (mode 644 nel tarball, e nessuno script lo corregge). Senza il bit +x
 * `pty.spawn` fallisce con "posix_spawnp failed".
 */
const { chmodSync, existsSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

const ptyDir = join(__dirname, '..', 'node_modules', 'node-pty')
const prebuilds = join(ptyDir, 'prebuilds')

const candidates = [join(ptyDir, 'build', 'Release', 'spawn-helper')]
if (existsSync(prebuilds)) {
  for (const dir of readdirSync(prebuilds)) candidates.push(join(prebuilds, dir, 'spawn-helper'))
}

let fixed = 0
for (const file of candidates) {
  if (!existsSync(file)) continue
  chmodSync(file, 0o755)
  fixed++
}

console.log(`fix-pty-helper: ${fixed} helper resi eseguibili`)
