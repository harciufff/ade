import type { Session } from '../state/sessions'

interface SidebarProps {
  sessions: Session[]
  activeId: string | null
  appName: string
  /** Chooser aperto: nessuna riga è attiva, il "+" resta premuto. */
  chooserOpen: boolean
  onSelect(id: string): void
  onClose(id: string): void
  onCreate(): void
}

export function Sidebar({
  sessions,
  activeId,
  appName,
  chooserOpen,
  onSelect,
  onClose,
  onCreate
}: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="sidebar-brand">{appName}</span>
        <button
          className="icon-button"
          aria-pressed={chooserOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onCreate}
          title="New session (⌘T)"
          aria-label="New session"
        >
          <PlusIcon />
        </button>
      </div>

      <div className="sidebar-label">
        <span>Sessions</span>
      </div>

      <nav className="session-list" aria-label="Sessions">
        {sessions.length === 0 && <div className="session-empty">no sessions</div>}

        {sessions.map((session) => (
          <div
            key={session.id}
            className={`session ${!chooserOpen && session.id === activeId ? 'selected' : ''}`}
          >
            <button
              className="session-main"
              onClick={() => onSelect(session.id)}
              title={session.title}
            >
              <span className="session-title">{titleLabel(session.title)}</span>
              <span className="machine">
                {session.machine ? `orb:${session.machine}` : 'local'}
              </span>
            </button>
            <button
              className="icon-button close"
              onClick={() => onClose(session.id)}
              title="Close session (⌘W)"
              aria-label={`Close ${session.title}`}
            >
              <CloseIcon />
            </button>
          </div>
        ))}

      </nav>
    </aside>
  )
}

/** Spazio del titolo in sidebar (~14 caratteri di coda): il troncamento
 *  mangia l'inizio, così l'ultimo segmento del path resta sempre leggibile. */
const TITLE_TAIL = 14

function titleLabel(title: string): string {
  const parts = title.split('/').filter(Boolean)
  if (parts.length <= 2) return title
  const pair = parts.slice(-2).join('/')
  const tail = pair.length > TITLE_TAIL ? parts[parts.length - 1] : pair
  // "zsh ~/…/ade/src" → il programma resta davanti al path.
  const space = parts[0].indexOf(' ')
  return space > 0 ? `${parts[0].slice(0, space + 1)}…/${tail}` : `…/${tail}`
}

function PlusIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M6 2.25v7.5M2.25 6h7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}
