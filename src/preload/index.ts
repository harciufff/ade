import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '../shared/ipc'
import type { OrbadeApi } from '../shared/api'
import type {
  AppInfo,
  CreatedSession,
  CreateSessionRequest,
  OrbMachines,
  SessionId
} from '../shared/types'

const api: OrbadeApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo) as Promise<AppInfo>
  },
  orb: {
    machines: () => ipcRenderer.invoke(IPC.orbMachines) as Promise<OrbMachines>
  },
  pty: {
    spawn: (request: CreateSessionRequest) => ipcRenderer.invoke(IPC.ptySpawn, request) as Promise<CreatedSession>,
    write: (id: SessionId, data: string) => ipcRenderer.send(IPC.ptyWrite, id, data),
    resize: (id: SessionId, cols: number, rows: number) => ipcRenderer.send(IPC.ptyResize, id, cols, rows),
    kill: (id: SessionId) => ipcRenderer.invoke(IPC.ptyKill, id) as Promise<void>,
    setCwd: (id: SessionId, cwd: string) => ipcRenderer.send(IPC.ptyCwd, id, cwd),
    onData: (callback) => {
      const listener = (_event: IpcRendererEvent, id: SessionId, data: string) => callback(id, data)
      ipcRenderer.on(IPC.ptyData, listener)
      return () => ipcRenderer.removeListener(IPC.ptyData, listener)
    },
    onExit: (callback) => {
      const listener = (_event: IpcRendererEvent, id: SessionId, code: number) => callback(id, code)
      ipcRenderer.on(IPC.ptyExit, listener)
      return () => ipcRenderer.removeListener(IPC.ptyExit, listener)
    },
    onFallback: (callback) => {
      const listener = (_event: IpcRendererEvent, id: SessionId, title: string) =>
        callback(id, title)
      ipcRenderer.on(IPC.ptyFallback, listener)
      return () => ipcRenderer.removeListener(IPC.ptyFallback, listener)
    },
    onTitle: (callback) => {
      const listener = (
        _event: IpcRendererEvent,
        id: SessionId,
        title: string,
        shell: boolean,
        machine?: string
      ) => callback(id, title, shell, machine)
      ipcRenderer.on(IPC.ptyTitle, listener)
      return () => ipcRenderer.removeListener(IPC.ptyTitle, listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
