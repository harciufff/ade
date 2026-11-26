import { randomUUID } from 'node:crypto'
import { statSync } from 'node:fs'
import { basename } from 'node:path'
import * as pty from 'node-pty'
import type { IPty } from 'node-pty'
import type { SessionId, SpawnSpec } from '../shared/types'
import { sessionTitle } from './session-title'

// Coalescing: un IPC ogni ~12 ms invece di uno per chunk.
const FLUSH_MS = 12
const FLUSH_BYTES = 64 * 1024
// Titolo sessione (programma + cwd): `ps`/`lsof` non sono gratis, 1.5 s basta.
const TITLE_MS = 1500

interface Entry {
  pty: IPty
  chunks: string[]
  bytes: number
  timer: NodeJS.Timeout | null
  titleTimer: NodeJS.Timeout | null
  title: string
  shellProgram: string
  readingTitle: boolean
  machine?: string
  specMachine?: string
  cols: number
  rows: number
  /** Cosa lanciare quando il programma esce (orb → shell locale), come farebbe una shell. */
  fallback?: SpawnSpec
  /** Ultima cwd vista nella VM (OSC 3008): il fallback riparte lì se esiste su macOS. */
  cwd?: string
  /** Chiusura richiesta dall'utente: niente fallback. */
  killed: boolean
}

export interface PtyHandlers {
  onData(id: SessionId, data: string): void
  onExit(id: SessionId, code: number): void
  onTitle(id: SessionId, title: string, shell: boolean, machine?: string): void
  onFallback(id: SessionId, title: string): void
}

/** Possiede i PTY. Non conosce OrbStack né la UI. */
export class PtyManager {
  private readonly entries = new Map<SessionId, Entry>()

  constructor(private readonly handlers: PtyHandlers) {}

  spawn(spec: SpawnSpec, cols: number, rows: number, fallback?: SpawnSpec): SessionId {
    const id = randomUUID()
    const entry: Entry = {
      pty: spawnPty(spec, cols, rows),
      chunks: [],
      bytes: 0,
      timer: null,
      titleTimer: null,
      title: spec.title,
      shellProgram: basename(spec.program),
      readingTitle: false,
      machine: spec.machine,
      specMachine: spec.machine,
      cols,
      rows,
      fallback,
      killed: false
    }
    this.entries.set(id, entry)
    this.attach(id, entry)

    entry.titleTimer = setInterval(() => void this.refreshTitle(id), TITLE_MS)
    return id
  }

  write(id: SessionId, data: string): void {
    this.entries.get(id)?.pty.write(data)
  }

  resize(id: SessionId, cols: number, rows: number): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.cols = cols
    entry.rows = rows
    entry.pty.resize(cols, rows)
  }

  setCwd(id: SessionId, cwd: string): void {
    const entry = this.entries.get(id)
    if (entry) entry.cwd = cwd
  }

  kill(id: SessionId): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.killed = true
    entry.pty.kill()
  }

  killAll(): void {
    for (const entry of this.entries.values()) {
      entry.killed = true
      if (entry.titleTimer) clearInterval(entry.titleTimer)
      entry.pty.kill()
    }
    this.entries.clear()
  }

  private attach(id: SessionId, entry: Entry): void {
    entry.pty.onData((data) => this.enqueue(id, data))
    entry.pty.onExit(({ exitCode }) => this.handleExit(id, entry, exitCode))
  }

  private handleExit(id: SessionId, entry: Entry, exitCode: number): void {
    this.flush(id)
    const next = entry.fallback
    if (entry.killed || !next) {
      if (entry.titleTimer) clearInterval(entry.titleTimer)
      this.entries.delete(id)
      this.handlers.onExit(id, exitCode)
      return
    }
    // `exit` nella VM: orb termina, la sessione resta e riparte come shell locale.
    entry.fallback = undefined
    // La cwd della VM è un path macOS (OrbStack monta il filesystem): usala se esiste.
    const cwd = entry.cwd && isDirectory(entry.cwd) ? entry.cwd : next.cwd
    try {
      entry.pty = spawnPty({ ...next, cwd }, entry.cols, entry.rows)
    } catch {
      // Se anche la shell locale non parte, meglio chiudere che restare appesi a un PTY morto.
      if (entry.titleTimer) clearInterval(entry.titleTimer)
      this.entries.delete(id)
      this.handlers.onExit(id, exitCode)
      return
    }
    entry.title = next.title
    entry.shellProgram = basename(next.program)
    entry.machine = next.machine
    entry.specMachine = next.machine
    entry.cwd = cwd
    this.attach(id, entry)
    this.handlers.onFallback(id, next.title)
  }

  private async refreshTitle(id: SessionId): Promise<void> {
    const entry = this.entries.get(id)
    if (!entry || entry.readingTitle) return
    entry.readingTitle = true
    const pid = entry.pty.pid
    try {
      const info = await sessionTitle(pid)
      const machine = info.machine ?? entry.specMachine
      if (
        this.entries.get(id) !== entry ||
        // Il fallback ha già sostituito il processo: questo titolo è vecchio.
        entry.pty.pid !== pid ||
        (info.title === entry.title && machine === entry.machine)
      ) {
        return
      }
      entry.title = info.title
      entry.machine = machine
      this.handlers.onTitle(id, info.title, info.program === entry.shellProgram, machine)
    } finally {
      entry.readingTitle = false
    }
  }

  private enqueue(id: SessionId, data: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.chunks.push(data)
    entry.bytes += data.length
    if (entry.bytes >= FLUSH_BYTES) this.flush(id)
    else if (!entry.timer) entry.timer = setTimeout(() => this.flush(id), FLUSH_MS)
  }

  private flush(id: SessionId): void {
    const entry = this.entries.get(id)
    if (!entry) return
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    if (entry.chunks.length === 0) return
    const data = entry.chunks.join('')
    entry.chunks = []
    entry.bytes = 0
    this.handlers.onData(id, data)
  }
}

function spawnPty(spec: SpawnSpec, cols: number, rows: number): IPty {
  return pty.spawn(spec.program, spec.args, {
    name: 'xterm-256color',
    cols,
    rows,
    cwd: spec.cwd,
    env: { ...stringEnv(process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor', ...spec.env }
  })
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) out[key] = value
  }
  return out
}
