import { ipcMain } from 'electron'
import { homedir } from 'node:os'
import { IPC } from '../shared/ipc'
import type { CreatedSession, CreateSessionRequest, SessionId } from '../shared/types'
import { localShellSpec } from './env'
import { listMachines, machineInfo, orbShellSpec } from './orb-cli'
import type { PtyManager } from './pty-manager'

const MAX_DIMENSION = 1000

/** I payload arrivano dal renderer: qui è il confine di fiducia. */
function clampDimension(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(MAX_DIMENSION, Math.max(1, Math.floor(value)))
}

export function registerIpcHandlers(ptys: PtyManager): void {
  ipcMain.handle(IPC.orbMachines, () => listMachines())
  ipcMain.handle(IPC.orbMachineInfo, (_event, name: string) => machineInfo(name))

  ipcMain.handle(IPC.ptySpawn, (_event, request: CreateSessionRequest): CreatedSession => {
    const spec = request?.kind === 'orb' ? orbShellSpec(request.machine) : localShellSpec()
    const cols = clampDimension(request?.cols, 80)
    const rows = clampDimension(request?.rows, 24)
    // Uscire dalla VM deve lasciare la sessione viva, come `orb -m` lanciato da una shell.
    const fallback = spec.kind === 'orb' ? localShellSpec() : undefined
    return { id: ptys.spawn(spec, cols, rows, fallback), title: spec.title, home: homedir() }
  })

  ipcMain.on(IPC.ptyWrite, (_event, id: SessionId, data: string) => {
    if (typeof id === 'string' && typeof data === 'string') ptys.write(id, data)
  })

  ipcMain.on(IPC.ptyResize, (_event, id: SessionId, cols: number, rows: number) => {
    if (typeof id === 'string') ptys.resize(id, clampDimension(cols, 80), clampDimension(rows, 24))
  })

  ipcMain.on(IPC.ptyCwd, (_event, id: SessionId, cwd: string) => {
    // Path assoluto e ragionevole: la cwd serve solo a far ripartire la shell locale.
    if (typeof id === 'string' && typeof cwd === 'string' && cwd.startsWith('/') && cwd.length <= 4096) {
      ptys.setCwd(id, cwd)
    }
  })

  ipcMain.handle(IPC.ptyKill, (_event, id: SessionId) => {
    if (typeof id === 'string') ptys.kill(id)
  })
}
