import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrbMachine, OrbMachines, SpawnSpec } from '../shared/types'

const TIMEOUT_MS = 5000

// Nomi macchina ammessi da OrbStack: niente flag (`-m`), niente spazi.
const MACHINE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** OrbStack non è nel PATH di un'app lanciata da Finder: cerca nei posti noti. */
function resolveBinary(name: 'orb' | 'orbctl'): string | null {
  const dirs = [
    ...(process.env.PATH ?? '').split(':'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(homedir(), '.orbstack/bin'),
    '/Applications/OrbStack.app/Contents/MacOS/bin',
    join(homedir(), 'Applications/OrbStack.app/Contents/MacOS/bin')
  ]
  for (const dir of dirs) {
    if (!dir) continue
    const candidate = join(dir, name)
    try {
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // Non esiste o non è accessibile.
    }
  }
  return null
}

function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        // Su alcune versioni di Node l'errore non porta `stderr`: lo agganciamo noi.
        reject(Object.assign(error, { stderr }))
      } else {
        resolve(stdout)
      }
    })
  })
}

function describe(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const e = error as { killed?: boolean; stderr?: unknown; message?: string }
    if (e.killed) return 'OrbStack did not respond (timeout).'
    const stderr = Buffer.isBuffer(e.stderr) ? e.stderr.toString() : e.stderr
    if (typeof stderr === 'string' && stderr.trim()) return stderr.trim().split('\n')[0]
    if (e.message) return e.message
  }
  return 'OrbStack error.'
}

/** `orbctl list -f json` → array di oggetti con `name`; `-q` come ripiego. */
export async function listMachines(): Promise<OrbMachines> {
  const bin = resolveBinary('orbctl')
  if (!bin) return { machines: [], error: 'OrbStack is not installed.' }

  let jsonError = ''
  let fromJson: OrbMachine[] | null = null
  try {
    const parsed: unknown = JSON.parse(await run(bin, ['list', '-f', 'json']))
    if (parsed === null) {
      fromJson = []
    } else if (Array.isArray(parsed)) {
      fromJson = []
      for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue
        const record = item as Record<string, unknown>
        const name = record.name
        if (typeof name !== 'string' || !MACHINE_RE.test(name)) continue
        // Lo stato c'è nelle versioni recenti di orbctl; se manca, niente puntino.
        const state = typeof record.state === 'string' ? record.state : null
        fromJson.push({ name, state })
      }
    }
  } catch (error) {
    jsonError = describe(error)
  }

  if (fromJson && fromJson.length > 0) return { machines: fromJson, error: null }

  // JSON assente, vuoto o con una forma inattesa: prova l'output "quiet".
  try {
    const quiet = (await run(bin, ['list', '-q']))
      .split('\n')
      .map((line) => line.trim())
      .filter((name) => MACHINE_RE.test(name))
    if (quiet.length > 0) {
      return { machines: quiet.map((name) => ({ name, state: null })), error: null }
    }
  } catch {
    // Se anche `-q` fallisce, vale l'errore del JSON (più esplicito).
  }

  return fromJson
    ? { machines: fromJson, error: null }
    : { machines: [], error: jsonError || 'Unexpected orbctl output.' }
}

export function orbShellSpec(machine: unknown): SpawnSpec {
  if (typeof machine !== 'string' || !MACHINE_RE.test(machine)) {
    throw new Error('Invalid machine.')
  }
  const program = resolveBinary('orb')
  if (!program) throw new Error('OrbStack is not installed.')
  return {
    program,
    args: ['-m', machine],
    cwd: homedir(),
    title: 'orb',
    kind: 'orb',
    machine
  }
}
