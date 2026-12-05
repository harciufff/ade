import { Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * Menu minimo: serve per clipboard (Edit) e devtools. Volutamente senza
 * "Close" su macOS, così ⌘W resta libero per chiudere la sessione attiva.
 *
 * Non si usa `role: 'viewMenu'`: contiene Actual Size / Zoom In / Zoom Out con
 * ⌘0, ⌘+ e ⌘−, e Electron li consumerebbe prima del renderer. Così la pagina
 * verrebbe zoomata da Chromium (tutta la UI sfocata) invece del solo carattere
 * del terminale. Le voci utili sono elencate a mano, senza acceleratori di zoom.
 *
 * Nessun acceleratore ⌘T/⌘K: li gestisce il keydown del renderer, così il
 * launcher funziona anche quando il focus è dentro xterm.
 */
export function installMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
