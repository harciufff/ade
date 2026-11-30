/**
 * Smoke test ABI: verifica che node-pty carichi e produca output.
 * Va lanciato con il binario Electron (ABI diversa da Node):
 *   ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/pty-smoke.cjs
 */
const os = require('node:os')
const pty = require('node-pty')

const child = pty.spawn('/bin/echo', ['pty-ok'], {
  name: 'xterm-256color',
  cols: 80,
  rows: 24,
  cwd: os.homedir(),
  env: process.env
})

let output = ''
child.onData((data) => {
  output += data
})
child.onExit(({ exitCode }) => {
  if (output.includes('pty-ok') && exitCode === 0) {
    console.log('PTY OK')
    process.exit(0)
  }
  console.error('PTY FAIL', JSON.stringify(output), 'exit', exitCode)
  process.exit(1)
})

setTimeout(() => {
  console.error('PTY FAIL: timeout')
  process.exit(1)
}, 5000).unref()
