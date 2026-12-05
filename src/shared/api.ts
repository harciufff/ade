import type {
  AppInfo,
  CreatedSession,
  CreateSessionRequest,
  MachineDetail,
  OrbMachines,
  SessionId
} from './types'

/** Superficie esposta al renderer da `window.api` (vedi src/preload/index.ts). */
export interface HatchApi {
  app: {
    info(): Promise<AppInfo>
    closeWindow(): void
  }
  orb: {
    machines(): Promise<OrbMachines>
    /** Cache letta dal main prima del primo frame (sync, può essere null). */
    machinesInitial(): OrbMachines | null
    machineInfo(name: string): Promise<MachineDetail>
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
