export interface OrbInfo {
  cwd: string
  user: string
  hostname: string
  /** true al prompt della shell, false quando parte un comando. */
  shell: boolean
}

/** OSC 3008 di OrbStack: `start=…;type=shell;user=…;hostname=…;cwd=…`. */
export function parseOrbOsc(data: string): OrbInfo | null {
  const fields: Record<string, string> = {}
  for (const part of data.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) fields[part.slice(0, eq)] = part.slice(eq + 1)
  }
  const type = fields.type
  if ((type !== 'shell' && type !== 'command') || !fields.cwd) return null
  return {
    cwd: fields.cwd,
    user: fields.user ?? '',
    hostname: fields.hostname ?? '',
    shell: type === 'shell'
  }
}

/** `/Users/me/work/ade` → `~/work/ade`; più profondo → `~/…/ade/src`. */
export function orbPath(cwd: string, user: string, home: string): string {
  if (cwd === '/') return '/'
  // OrbStack monta il filesystem del Mac in /mnt/mac: la home è anche lì.
  const homes = [home, `/mnt/mac${home}`, `/home/${user}`, `/Users/${user}`].filter(Boolean)
  const base = homes.find((candidate) => cwd === candidate || cwd.startsWith(candidate + '/'))
  const parts = (base ? cwd.slice(base.length + 1) : cwd).split('/').filter(Boolean)
  const short = parts.length > 2 ? parts.slice(-2) : parts
  if (short.length === 0) return base ? '~' : '/'
  const prefix = base ? (parts.length > 2 ? '~/…' : '~') : parts.length > 2 ? '…' : ''
  return prefix ? `${prefix}/${short.join('/')}` : `/${short.join('/')}`
}
