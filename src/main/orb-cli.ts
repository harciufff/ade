import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { MachineDetail, OrbMachine, OrbMachines, SpawnSpec } from '../shared/types'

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

/** Cache del main: letta in modo sincrono dal preload prima del primo frame. */
let cached: OrbMachines | null = null
let inflight: Promise<OrbMachines> | null = null

export function cachedMachines(): OrbMachines | null {
  return cached
}

/** Riscalda la cache all'avvio; non blocca se una richiesta è già in corso. */
export async function prefetchMachines(): Promise<void> {
  if (cached) return
  await listMachines()
}

/** `orbctl list -f json` → array di oggetti con `name`; `-q` come ripiego. */
export async function listMachines(): Promise<OrbMachines> {
  if (inflight) return inflight
  inflight = readMachines()
    .then((result) => {
      cached = result
      return result
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

async function readMachines(): Promise<OrbMachines> {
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
        // Forma reale: image: { distro, version, arch, variant }.
        const image =
          typeof record.image === 'object' && record.image !== null
            ? (record.image as Record<string, unknown>)
            : null
        const distro = typeof image?.distro === 'string' ? image.distro : undefined
        const version = typeof image?.version === 'string' ? image.version : undefined
        const arch = typeof image?.arch === 'string' ? image.arch : undefined
        const networking =
          typeof record.networking === 'object' && record.networking !== null
            ? (record.networking as Record<string, unknown>)
            : null
        const ip = typeof networking?.ipv4 === 'string' ? networking.ipv4 : undefined
        const config =
          typeof record.config === 'object' && record.config !== null
            ? (record.config as Record<string, unknown>)
            : null
        const user =
          typeof config?.default_username === 'string' ? config.default_username : undefined
        fromJson.push({ name, state, distro, version, arch, ip, user })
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

/** Dettagli extra per il pannello preview. */
export async function machineInfo(name: unknown): Promise<MachineDetail> {
  if (typeof name !== 'string' || !MACHINE_RE.test(name)) throw new Error('Invalid machine.')
  const bin = resolveBinary('orbctl')
  if (!bin) throw new Error('OrbStack is not installed.')

  const detail: MachineDetail = { name }
  // I dati della lista coprono anche le versioni di orbctl senza `info -f json`.
  const listed = cached?.machines.find((machine) => machine.name === name)
  if (listed) {
    detail.state = listed.state ?? undefined
    detail.distro = listed.distro
    detail.version = listed.version
    detail.arch = listed.arch
    detail.ip = listed.ip
    detail.user = listed.user
  }

  try {
    const parsed: unknown = JSON.parse(await run(bin, ['info', name, '-f', 'json']))
    const record = Array.isArray(parsed) ? parsed[0] : parsed
    if (typeof record === 'object' && record !== null) applyDetail(record as Record<string, unknown>, detail)
  } catch {
    // `info` può non supportare il JSON: resta l'output testuale.
  }

  try {
    const text = textDetail(await run(bin, ['info', name]))
    for (const [key, value] of Object.entries(text)) {
      if (value && !detail[key as keyof MachineDetail]) {
        ;(detail as unknown as Record<string, string>)[key] = value
      }
    }
  } catch {
    // Solo i campi della lista: il preview mostra quel che c'è.
  }

  return detail
}

/** Campi noti del JSON di `orbctl info`/`list`; le altre versioni li omettono. */
function applyDetail(record: Record<string, unknown>, detail: MachineDetail): void {
  const set = (key: keyof MachineDetail, value: unknown): void => {
    if (typeof value === 'string' && value.trim()) detail[key] = value.trim()
    else if (typeof value === 'number') detail[key] = String(value)
  }
  set('name', record.name)
  set('state', record.state)
  const image =
    typeof record.image === 'object' && record.image !== null
      ? (record.image as Record<string, unknown>)
      : null
  set('distro', image?.distro)
  set('version', image?.version)
  set('arch', image?.arch)
  const networking =
    typeof record.networking === 'object' && record.networking !== null
      ? (record.networking as Record<string, unknown>)
      : null
  set('ip', networking?.ipv4 ?? record.ip)
  const config =
    typeof record.config === 'object' && record.config !== null
      ? (record.config as Record<string, unknown>)
      : null
  set('user', config?.default_username ?? record.user)
  set('cpus', record.cpus ?? record.cpu)
  set('memory', record.memory ?? record.ram)
  set('disk', record.disk)
}

/** `orbctl info` testuale: righe `key: value`. */
function textDetail(output: string): Partial<MachineDetail> {
  const detail: Partial<MachineDetail> = {}
  for (const line of output.split('\n')) {
    const match = /^\s*([A-Za-z][A-Za-z0-9 _-]*?)\s*:\s*(.+?)\s*$/.exec(line)
    if (!match) continue
    const key = match[1].toLowerCase()
    const value = match[2]
    if (key === 'name') detail.name = value
    else if (key === 'state' || key === 'status') detail.state = value
    else if (key === 'distro' || key === 'distribution') detail.distro = value
    else if (key === 'version') detail.version = value
    else if (key === 'arch' || key === 'architecture') detail.arch = value
    else if (key === 'ip' || key === 'ipv4' || key === 'ip address') detail.ip = value
    else if (key === 'user' || key === 'username' || key === 'default user') detail.user = value
    else if (key === 'cpus' || key === 'cpu' || key === 'cores') detail.cpus = value
    else if (key === 'memory' || key === 'ram' || key === 'memory size') detail.memory = value
    else if (key === 'disk' || key === 'disk size' || key === 'storage') detail.disk = value
  }
  return detail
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
