import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { installMenu } from './menu'
import { registerIpcHandlers } from './ipc-handlers'
import { PtyManager } from './pty-manager'

// Nome dell'app nel menu macOS e nei percorsi utente: senza questo, in dev
// Electron usa "Electron".
app.setName('Hatch')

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
    // Unica eccezione agli hex: stesso valore di --sidebar (tokens.css), così
    // il primo frame non lampeggia bianco. Tenere allineato a mano.
    backgroundColor: '#0f0f0f',
    // Il terminale è la finestra: la finestra è di contenuto, non la cornice.
    useContentSize: true,
    titleBarStyle: 'hiddenInset',
    // Centro dei semafori a 26px dall'alto, come la testata della sidebar.
    trafficLightPosition: { x: 16, y: 20 },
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
  ipcMain.handle(IPC.appInfo, () => ({ name: 'HATCH' }))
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
