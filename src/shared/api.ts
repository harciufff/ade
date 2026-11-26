import type {
  AppInfo,
  CreatedSession,
  CreateSessionRequest,
  OrbMachines,
  SessionId
} from './types'

/** Superficie esposta al renderer da `window.api` (vedi src/preload/index.ts). */
export interface OrbadeApi {
  app: {
    info(): Promise<AppInfo>
  }
  orb: {
    machines(): Promise<OrbMachines>
  }
  pty: {
    spawn(request: CreateSessionRequest): Promise<CreatedSession>
    write(id: SessionId, data: string): void
    resize(id: SessionId, cols: number, rows: number): void
    kill(id: SessionId): Promise<void>
    setCwd(id: SessionId, cwd: string): void
    onData(callback: (id: SessionId, data: string) => void): () => void
    onExit(callback: (id: SessionId, code: number) => void): () => void
    onFallback(callback: (id: SessionId, title: string) => void): () => void
    onTitle(callback: (id: SessionId, title: string, shell: boolean, machine?: string) => void): () => void
  }
}
