import { Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * Menu minimo: serve per clipboard (Edit) e devtools. Volutamente senza
 * "Close" su macOS, così ⌘W resta libero per chiudere la sessione attiva.
 */
export function installMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
