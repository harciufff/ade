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

/** Nome "meme" dell'app: uno per avvio, mostrato in cima alla finestra. */
export interface AppInfo {
  name: string
}

/** Macchine Linux di OrbStack, lette da `orbctl list -f json`. */
export interface OrbMachines {
  machines: string[]
  error: string | null
}
