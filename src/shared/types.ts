export type SessionId = string

export type SessionKind = 'local' | 'orb'

/** L'unico punto di contatto fra "cosa lanciare" e "come gestire il PTY". */
export interface SpawnSpec {
  program: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
  title: string
  kind: SessionKind
  machine?: string
}

export interface CreateSessionRequest {
  cols: number
  rows: number
  kind?: SessionKind
  machine?: string
}

export interface CreatedSession {
  id: SessionId
  title: string
  home: string
}

/** Nome dell'app, mostrato in cima alla sidebar, e dati della shell locale. */
export interface AppInfo {
  name: string
  shell: string
  cwd: string
  user: string
  host: string
}

/** Macchina Linux di OrbStack, letta da `orbctl list -f json`. */
export interface OrbMachine {
  name: string
  /** Stato riportato da orbctl (`running`, `stopped`, …), se presente. */
  state: string | null
  /** `image.distro` del JSON, se presente. */
  distro?: string
  /** `image.version` del JSON, se presente. */
  version?: string
  /** `image.arch` del JSON, se presente. */
  arch?: string
  /** `networking.ipv4` del JSON (OrbStack 1.11.3+), se presente. */
  ip?: string
  /** `config.default_username` del JSON, se presente. */
  user?: string
}

/** Dettagli di una macchina, da `orbctl info <vm>` (JSON o testo). */
export interface MachineDetail {
  name: string
  state?: string
  distro?: string
  version?: string
  arch?: string
  ip?: string
  user?: string
  cpus?: string
  memory?: string
  disk?: string
}

/** Macchine Linux di OrbStack. */
export interface OrbMachines {
  machines: OrbMachine[]
  error: string | null
}
