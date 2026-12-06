import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { hostname, homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { installMenu } from './menu'
import { registerIpcHandlers } from './ipc-handlers'
import { cachedMachines, prefetchMachines } from './orb-cli'
import { PtyManager } from './pty-manager'

// Nome dell'app nel menu macOS e nei percorsi utente: senza questo, in dev
// Electron usa "Electron".
app.setName('Hatch')

let window: BrowserWindow | null = null

// Vero finché `whenReady` non ha creato la prima finestra: `activate` può
// arrivare durante l'avvio (prima del primo createWindow) e non deve creare una
// seconda finestra prima che esista la prima.
let starting = true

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
  // Una finestra sola: una seconda chiamata non deve sostituire quella viva
  // (la prima resterebbe orfana e le due si sovrapporrebbero).
  if (window && !window.isDestroyed()) return

  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    show: false,
    // Unica eccezione agli hex: stesso valore di --terminal-bg (tokens.css),
    // così il primo frame non lampeggia bianco. Tenere allineato a mano.
    backgroundColor: '#161616',
    // Il terminale è la finestra: la finestra è di contenuto, non la cornice.
    useContentSize: true,
    titleBarStyle: 'hiddenInset',
    // Centro dei semafori sull'asse della prima riga: y + metà del frame (14px)
    // = 34px, cioè --first-line-center (tokens.css). Tenere allineato a mano.
    trafficLightPosition: { x: 16, y: 27 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  window = win

  win.on('ready-to-show', () => win.show())
  win.on('closed', () => {
    if (window === win) window = null
    ptys.killAll()
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // Il pinch del trackpad non deve riscalare la UI (né il terminale): il corpo
  // del carattere si cambia solo con ⌘+/⌘−/⌘0 nel renderer, che agisce sul
  // singolo terminale. La chiamata lavora sul frame, che prima del caricamento
  // non esiste: lì la promise rifiuta con "Render frame was disposed before
  // WebFrameMain could be accessed" e, non gestita, diventa un
  // UnhandledPromiseRejection. Si applica quindi a pagina pronta, con catch.
  win.webContents.on('did-finish-load', () => {
    void win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {})
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(async () => {
  const info = {
    name: 'HATCH',
    shell: process.env.SHELL || '/bin/zsh',
    cwd: homedir(),
    user: userInfo().username,
    host: hostname()
  }
  ipcMain.handle(IPC.appInfo, () => info)
  // Sync: il preload legge la cache già pronta prima del primo frame.
  ipcMain.on(IPC.orbMachinesCache, (event) => {
    event.returnValue = cachedMachines()
  })
  ipcMain.on(IPC.appClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
  installMenu()
  registerIpcHandlers(ptys)
  // La lista è pronta al primo frame: niente stato di caricamento all'avvio.
  await prefetchMachines()
  createWindow()
  starting = false
})

// Riapertura dal Dock dopo aver chiuso la finestra: solo con zero finestre.
// Durante l'avvio non fa niente, la prima finestra arriva da whenReady.
app.on('activate', () => {
  if (starting || BrowserWindow.getAllWindows().length > 0) return
  createWindow()
})

app.on('before-quit', () => ptys.killAll())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
