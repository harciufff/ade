import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { basename } from 'node:path'

/**
 * Titolo di fallback: programma in foreground + path breve. Il titolo vero lo
 * manda il programma via OSC 0/2 (come ogni terminale); questo serve quando
 * nessuno lo imposta, es. zsh fermo al prompt.
 */

export interface ForegroundInfo {
  title: string
  program: string
  machine?: string
}

export async function sessionTitle(shellPid: number): Promise<ForegroundInfo> {
  const pid = await foregroundPid(shellPid)
  const [program, cwd, args] = await Promise.all([
    programName(pid),
    workingDir(pid),
    commandLine(pid)
  ])
  return { program, title: `${program} ${shortPath(cwd)}`, machine: orbMachine(args) }
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 1500, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })
}

async function foregroundPid(shellPid: number): Promise<number> {
  try {
    const out = await run('ps', ['-o', 'tpgid=', '-p', String(shellPid)])
    const tpgid = Number.parseInt(out.trim(), 10)
    return Number.isFinite(tpgid) && tpgid > 0 ? tpgid : shellPid
  } catch {
    return shellPid
  }
}

async function programName(pid: number): Promise<string> {
  try {
    const out = await run('ps', ['-o', 'comm=', '-p', String(pid)])
    return basename(out.trim()).replace(/^-/, '') || 'shell' // login shell: "-zsh"
  } catch {
    return 'shell'
  }
}

async function workingDir(pid: number): Promise<string> {
  try {
    const out = await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])
    const line = out.split('\n').find((row) => row.startsWith('n'))
    return line ? line.slice(1) : homedir()
  } catch {
    return homedir()
  }
}

async function commandLine(pid: number): Promise<string> {
  try {
    return (await run('ps', ['-ww', '-o', 'args=', '-p', String(pid)])).trim()
  } catch {
    return ''
  }
}

/** `orb -m ubuntu` → `ubuntu` (anche quando l'utente lo lancia da una shell locale). */
export function orbMachine(args: string): string | undefined {
  const parts = args.trim().split(/\s+/)
  if (parts.length < 3 || basename(parts[0]) !== 'orb') return undefined
  const at = parts.indexOf('-m')
  const machine = at > 0 ? parts[at + 1] : undefined
  return machine && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(machine) ? machine : undefined
}

/** `~/work/ade` resta; più profondo diventa `~/…/ade/src`; fuori da ~ `…/foo/bar`. */
export function shortPath(cwd: string): string {
  const home = homedir()
  if (cwd === home) return '~'
  if (cwd === '/') return '/'

  const underHome = cwd.startsWith(home + '/')
  let parts = (underHome ? cwd.slice(home.length + 1) : cwd).split('/').filter(Boolean)
  let prefix = underHome ? '~' : ''
  if (parts.length > 2) {
    parts = parts.slice(-2)
    prefix = prefix ? '~/…' : '…'
  }
  if (parts.length === 0) return '/'
  return prefix ? `${prefix}/${parts.join('/')}` : `/${parts.join('/')}`
}
