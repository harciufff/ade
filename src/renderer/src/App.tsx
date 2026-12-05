import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { CommandPalette } from './components/CommandPalette'
import { Sidebar } from './components/Sidebar'
import { TerminalView } from './components/TerminalView'
import { dispatchPty, dropPty } from './state/pty-bus'
import { initialSessions, sessionsReducer } from './state/sessions'

export function App() {
  const [state, dispatch] = useReducer(sessionsReducer, initialSessions)
  const [appName, setAppName] = useState('HATCH')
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

  // Il main è la fonte del nome mostrato in cima alla sidebar.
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
      const mod = event.metaKey && !event.ctrlKey && !event.altKey

      // ⌘T: apre/chiude il launcher, anche con il focus dentro xterm
      // (TerminalView restituisce false, così il tasto arriva fin qui).
      if (mod && event.code === 'KeyT') {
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
      if (!mod) return
      if (event.code === 'KeyW') {
        event.preventDefault()
        if (state.activeId) closeSession(state.activeId)
        return
      }
      if (/^Digit[1-9]$/.test(event.code)) {
        const target = state.sessions[Number(event.code.slice(5)) - 1]
        if (target) {
          event.preventDefault()
          dispatch({ type: 'activate', id: target.id })
        }
        return
      }
      if (event.shiftKey && (event.code === 'BracketLeft' || event.code === 'BracketRight')) {
        event.preventDefault()
        const count = state.sessions.length
        if (count === 0) return
        const current = state.sessions.findIndex((session) => session.id === state.activeId)
        const next = (current + (event.code === 'BracketLeft' ? -1 : 1) + count) % count
        dispatch({ type: 'activate', id: state.sessions[next].id })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [state.sessions, state.activeId, paletteOpen, closeSession])

  return (
    <div className="app">
      <Sidebar
        sessions={state.sessions}
        activeId={state.activeId}
        appName={appName}
        onSelect={(id) => {
          if (id === state.activeId) {
            document.querySelector<HTMLTextAreaElement>('.pane.active .xterm-helper-textarea')?.focus()
          } else {
            dispatch({ type: 'activate', id })
          }
        }}
        onClose={closeSession}
        onCreate={() => setPaletteOpen(true)}
      />

      <main className="main">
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
              canFocus={!paletteOpen}
              onTitle={(title) => dispatch({ type: 'osc', id: session.id, title })}
              onOrb={(info) => dispatch({ type: 'orb', id: session.id, info })}
            />
          ))}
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
