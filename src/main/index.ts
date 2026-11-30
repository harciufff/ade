import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { installMenu } from './menu'
import { registerIpcHandlers } from './ipc-handlers'
import { PtyManager } from './pty-manager'
import { randomAppName } from './app-name'

let window: BrowserWindow | null = null

const ptys = new PtyManager({
  onData: (id, data) => send(IPC.ptyData, id, data),
  onExit: (id, code) => send(IPC.ptyExit, id, code),
  onFallback: (id, title) => send(IPC.ptyFallback, id, title),
  onTitle: (id, title, shell, machine) => send(IPC.ptyTitle, id, title, shell, machine)
})

function send(channel: string, ...args: unknown[]): void {
  if (!window || window.isDestroyed()) return
  window.webContents.send(channel, ...args)
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    show: false,
    backgroundColor: '#161619',
    // Il terminale è la finestra: la finestra è di contenuto, non la cornice.
    useContentSize: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  window.on('ready-to-show', () => window?.show())
  window.on('closed', () => {
    window = null
    ptys.killAll()
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  ipcMain.handle(IPC.appInfo, () => ({ name: randomAppName() }))
  installMenu()
  registerIpcHandlers(ptys)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => ptys.killAll())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
