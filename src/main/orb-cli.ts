import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrbMachines, SpawnSpec } from '../shared/types'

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
    '/Applications/OrbStack.app/Contents/MacOS/bin'
  ]
  for (const dir of dirs) {
    if (!dir) continue
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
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

/** `orbctl list -f json` → array di oggetti con `name`. */
export async function listMachines(): Promise<OrbMachines> {
  const bin = resolveBinary('orbctl')
  if (!bin) return { machines: [], error: 'OrbStack is not installed.' }

  try {
    const parsed: unknown = JSON.parse(await run(bin, ['list', '-f', 'json']))
    if (!Array.isArray(parsed)) return { machines: [], error: 'Unexpected orbctl output.' }
    const machines: string[] = []
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue
      const name = (item as Record<string, unknown>).name
      if (typeof name === 'string' && MACHINE_RE.test(name)) machines.push(name)
    }
    return { machines, error: null }
  } catch (error) {
    return { machines: [], error: describe(error) }
  }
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
