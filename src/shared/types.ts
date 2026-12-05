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

/** Nome dell'app, mostrato in cima alla sidebar. */
export interface AppInfo {
  name: string
}

/** Macchina Linux di OrbStack, letta da `orbctl list -f json`. */
export interface OrbMachine {
  name: string
  /** Stato riportato da orbctl (`running`, `stopped`, …), se presente. */
  state: string | null
}

/** Macchine Linux di OrbStack. */
export interface OrbMachines {
  machines: OrbMachine[]
  error: string | null
}
