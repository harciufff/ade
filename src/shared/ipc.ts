/** Nomi dei canali IPC: unica fonte di verità per main e preload. */
export const IPC = {
  appInfo: 'app:info',
  appClose: 'app:close',
  orbMachines: 'orb:machines',
  orbMachinesCache: 'orb:machines-cache',
  orbMachineInfo: 'orb:machine-info',
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyCwd: 'pty:cwd',
  ptyData: 'pty:data',
  ptyExit: 'pty:exit',
  ptyFallback: 'pty:fallback',
  ptyTitle: 'pty:title'
} as const
