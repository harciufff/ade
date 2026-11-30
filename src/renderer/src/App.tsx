import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { CommandPalette } from './components/CommandPalette'
import { Sidebar } from './components/Sidebar'
import { TerminalView } from './components/TerminalView'
import { dispatchPty, dropPty } from './state/pty-bus'
import { initialSessions, sessionsReducer } from './state/sessions'

export function App() {
  const [state, dispatch] = useReducer(sessionsReducer, initialSessions)
  const [appName, setAppName] = useState('')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const booted = useRef(false)

  const createSession = useCallback(async (machine?: string) => {
    const kind = machine ? 'orb' : 'local'
    const created = await window.api.pty.spawn({ cols: 80, rows: 24, kind, machine })
    dispatch({
      type: 'add',
      session: {
        id: created.id,
        title: created.title,
        fallback: created.title,
        shell: true,
        oscTitle: null,
        kind,
        machine,
        home: created.home,
        state: 'starting'
      }
    })
  }, [])

  const closeSession = useCallback((id: string) => {
    void window.api.pty.kill(id)
    dropPty(id)
    dispatch({ type: 'remove', id })
  }, [])

  // Il meme cambia a ogni avvio e quando si riparte da zero sessioni.
  const prevCount = useRef(0)
  useEffect(() => {
    const count = state.sessions.length
    if (prevCount.current === 0 && count > 0) {
      void window.api.app.info().then((info) => setAppName(info.name))
    }
    prevCount.current = count
  }, [state.sessions.length])

  useEffect(() => {
    const offData = window.api.pty.onData((id, data) => {
      dispatch({ type: 'running', id })
      dispatchPty(id, data)
    })
    const offExit = window.api.pty.onExit((id) => closeSession(id))
    const offFallback = window.api.pty.onFallback((id, title) =>
      dispatch({ type: 'fallback', id, title })
    )
    const offTitle = window.api.pty.onTitle((id, title, shell, machine) =>
      dispatch({ type: 'title', id, title, shell, machine })
    )
    return () => {
      offData()
      offExit()
      offFallback()
      offTitle()
    }
  }, [closeSession])

  useEffect(() => {
    if (booted.current) return
    booted.current = true
    void createSession()
  }, [createSession])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey && !event.ctrlKey && !event.altKey && event.key === 't') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
        return
      }
      if (paletteOpen) {
        // La palette è modale: niente scorciatoie della sessione mentre è aperta.
        if (event.key === 'Escape') {
          event.preventDefault()
          setPaletteOpen(false)
        } else if (event.key === 'Tab') {
          event.preventDefault()
        }
        return
      }
      if (!event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'w') {
        event.preventDefault()
        if (state.activeId) closeSession(state.activeId)
        return
      }
      if (/^[1-9]$/.test(event.key)) {
        const target = state.sessions[Number(event.key) - 1]
        if (target) {
          event.preventDefault()
          dispatch({ type: 'activate', id: target.id })
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [state.sessions, state.activeId, paletteOpen, closeSession])

  // Chiusa la palette, la tastiera torna al terminale attivo.
  useEffect(() => {
    if (paletteOpen) return
    document.querySelector<HTMLTextAreaElement>('.pane.active .xterm-helper-textarea')?.focus()
  }, [paletteOpen])

  return (
    <div className="app">
      <Sidebar
        sessions={state.sessions}
        activeId={state.activeId}
        appName={appName}
        onSelect={(id) => dispatch({ type: 'activate', id })}
        onClose={closeSession}
        onCreate={() => setPaletteOpen(true)}
      />

      <main className="main">
        <div className="panel">
          <div className="panes">
            {state.sessions.length === 0 && (
              <div className="empty">
                <p>No sessions open</p>
                <button className="button primary" onClick={() => setPaletteOpen(true)}>
                  New session
                </button>
              </div>
            )}

            {state.sessions.map((session) => (
              <TerminalView
                key={session.id}
                session={session}
                active={session.id === state.activeId}
                onTitle={(title) => dispatch({ type: 'osc', id: session.id, title })}
                onOrb={(info) => dispatch({ type: 'orb', id: session.id, info })}
              />
            ))}
          </div>
        </div>
      </main>

      {paletteOpen && (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onLocal={() => createSession()}
          onOrb={(machine) => createSession(machine)}
        />
      )}
    </div>
  )
}
