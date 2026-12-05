import type { Session } from '../state/sessions'

interface SidebarProps {
  sessions: Session[]
  activeId: string | null
  appName: string
  draft: boolean
  onSelect(id: string): void
  onClose(id: string): void
  onCreate(): void
}

export function Sidebar({ sessions, activeId, appName, draft, onSelect, onClose, onCreate }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="sidebar-brand">{appName}</span>
        <button
          className="icon-button"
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
        {sessions.map((session) => (
          <div key={session.id} className={`session ${session.id === activeId ? 'selected' : ''}`}>
            <button
              className="session-main"
              onClick={() => onSelect(session.id)}
              title={session.title}
            >
              <span className="session-title">{session.title}</span>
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

        {draft && (
          <div className="session selected" aria-current="true">
            <span className="session-main">
              <span className="session-title">new session</span>
            </span>
          </div>
        )}
      </nav>
    </aside>
  )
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
