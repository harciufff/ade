import { orbPath, type OrbInfo } from './orb'

export type SessionState = 'starting' | 'running'

export interface Session {
  id: string
  title: string
  /** Titolo calcolato dal main (programma + cwd), usato quando nessun OSC lo sovrascrive. */
  fallback: string
  /** Il programma in foreground è la shell della sessione. */
  shell: boolean
  /** Titolo impostato dal programma via OSC 0/2, se presente. */
  oscTitle: string | null
  kind: 'local' | 'orb'
  machine?: string
  /** Home dell'host: serve a mostrare `~/…` anche per i path visti dalla VM. */
  home: string
  /** Ultimo OSC 3008 di OrbStack (cwd/hostname), se la sessione è in una VM. */
  orb?: OrbInfo
  state: SessionState
}

export interface SessionsState {
  sessions: Session[]
  activeId: string | null
}

export type SessionsAction =
  | { type: 'add'; session: Session }
  | { type: 'activate'; id: string }
  | { type: 'running'; id: string }
  | { type: 'title'; id: string; title: string; shell: boolean; machine?: string }
  | { type: 'osc'; id: string; title: string }
  | { type: 'orb'; id: string; info: OrbInfo }
  | { type: 'fallback'; id: string; title: string }
  | { type: 'remove'; id: string }

export const initialSessions: SessionsState = { sessions: [], activeId: null }

export function sessionsReducer(state: SessionsState, action: SessionsAction): SessionsState {
  switch (action.type) {
    case 'add':
      return { sessions: [...state.sessions, action.session], activeId: action.session.id }

    case 'activate':
      return state.activeId === action.id ? state : { ...state, activeId: action.id }

    case 'running':
      return update(state, action.id, (session) =>
        session.state === 'running' ? session : { ...session, state: 'running' }
      )

    case 'title':
      return update(state, action.id, (session) => {
        // Una sessione nata OrbStack tiene la macchina anche se `ps` non la vede.
        const inOrb =
          session.kind === 'orb' || action.machine !== undefined || action.title.startsWith('orb ')
        const machine = action.machine ?? (inOrb ? session.machine : undefined)
        const orb = inOrb ? session.orb : undefined
        // Tornando alla shell si butta il titolo lasciato dall'app precedente.
        const oscTitle = action.shell && !session.shell ? null : session.oscTitle
        const title =
          oscTitle ?? (orb ? orbPath(orb.cwd, orb.user, session.home) : action.title)
        if (
          session.fallback === action.title &&
          session.shell === action.shell &&
          session.oscTitle === oscTitle &&
          session.machine === machine &&
          session.orb === orb &&
          session.title === title
        ) {
          return session
        }
        return { ...session, fallback: action.title, shell: action.shell, oscTitle, machine, orb, title }
      })

    case 'osc':
      return update(state, action.id, (session) => {
        const raw = action.title.trim() || null
        // La shell di OrbStack manda "user@host: cwd": meglio il path breve.
        const shellTitle =
          raw !== null &&
          session.orb !== undefined &&
          raw === `${session.orb.user}@${session.orb.hostname}: ${session.orb.cwd}`
        const oscTitle = shellTitle ? null : raw
        const title =
          oscTitle ??
          (session.orb
            ? orbPath(session.orb.cwd, session.orb.user, session.home)
            : session.fallback)
        return session.oscTitle === oscTitle && session.title === title
          ? session
          : { ...session, oscTitle, title }
      })

    case 'orb':
      return update(state, action.id, (session) => {
        const info = action.info
        const machine = session.machine ?? (info.hostname || undefined)
        // Al prompt il titolo dell'app precedente non vale più.
        const oscTitle = info.shell ? null : session.oscTitle
        const title = oscTitle ?? orbPath(info.cwd, info.user, session.home)
        if (
          session.orb?.cwd === info.cwd &&
          session.orb?.user === info.user &&
          session.orb?.hostname === info.hostname &&
          session.orb?.shell === info.shell &&
          session.machine === machine &&
          session.oscTitle === oscTitle &&
          session.title === title
        ) {
          return session
        }
        return { ...session, orb: info, machine, oscTitle, title }
      })

    case 'fallback':
      // Uscita dalla VM: la sessione resta, ma ora è la shell locale.
      return update(state, action.id, (session) => ({
        ...session,
        kind: 'local',
        machine: undefined,
        orb: undefined,
        oscTitle: null,
        shell: true,
        fallback: action.title,
        title: action.title
      }))

    case 'remove': {
      if (!state.sessions.some((session) => session.id === action.id)) return state
      const sessions = state.sessions.filter((session) => session.id !== action.id)
      const activeId =
        state.activeId === action.id ? (sessions[sessions.length - 1]?.id ?? null) : state.activeId
      return { sessions, activeId }
    }
  }
}

function update(state: SessionsState, id: string, fn: (session: Session) => Session): SessionsState {
  let changed = false
  const sessions = state.sessions.map((session) => {
    if (session.id !== id) return session
    const next = fn(session)
    if (next !== session) changed = true
    return next
  })
  return changed ? { ...state, sessions } : state
}
