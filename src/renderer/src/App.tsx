import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { AppInfo } from '../../shared/types'
import { SessionChooser } from './components/SessionChooser'
import { Sidebar } from './components/Sidebar'
import { TerminalView } from './components/TerminalView'
import { dispatchPty, dropPty } from './state/pty-bus'
import { initialSessions, sessionsReducer } from './state/sessions'
import { applyZoom, isZoomChord, zoomStep } from './terminal-zoom'

export function App() {
  const [state, dispatch] = useReducer(sessionsReducer, initialSessions)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  // All'avvio non si apre una shell: il chooser è l'unica schermata.
  const [draft, setDraft] = useState(true)

  const createSession = useCallback(async (machine?: string): Promise<string> => {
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
    return created.id
  }, [])

  const createSessions = useCallback(
    async (machines: Array<string | undefined>) => {
      const ids: string[] = []
      for (const machine of machines) ids.push(await createSession(machine))
      // Con più voci segnate il focus va sulla prima, non sull'ultima creata.
      if (ids.length > 0) dispatch({ type: 'activate', id: ids[0] })
    },
    [createSession]
  )

  const closeSession = useCallback((id: string) => {
    void window.api.pty.kill(id)
    dropPty(id)
    dispatch({ type: 'remove', id })
  }, [])

  const openDraft = useCallback(() => {
    if (draft) {
      document.querySelector<HTMLInputElement>('.chooser-input')?.focus()
      return
    }
    // Il terminale sotto deve smettere di ricevere tasti mentre il chooser è aperto.
    ;(document.activeElement as HTMLElement | null)?.blur()
    setDraft(true)
  }, [draft])

  const cancelDraft = useCallback(() => {
    // Senza sessioni non c'è dove tornare: il chooser resta l'unico pannello.
    if (state.sessions.length === 0) return
    setDraft(false)
  }, [state.sessions.length])

  // Chiusa l'ultima sessione si torna al chooser, non a un pannello vuoto.
  const hadSessions = useRef(false)
  useEffect(() => {
    if (state.sessions.length > 0) hadSessions.current = true
    else if (hadSessions.current) setDraft(true)
  }, [state.sessions.length])

  // Il main è la fonte di nome, shell e utente: una volta sola all'avvio.
  useEffect(() => {
    void window.api.app.info().then(setAppInfo)
  }, [])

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
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.metaKey && !event.ctrlKey && !event.altKey

      // Zoom del terminale: qui, in cattura (vedi sotto), così vale con il focus
      // in xterm, in sidebar o nel chooser. Consumato prima del textarea di
      // xterm, non arriva né al PTY né allo zoom di pagina di Chromium.
      if (isZoomChord(event)) {
        event.preventDefault()
        event.stopPropagation()
        applyZoom(zoomStep(event))
        return
      }

      // ⌘T apre la bozza, anche con il focus dentro xterm
      // (TerminalView restituisce false, così il tasto arriva fin qui).
      if (mod && event.code === 'KeyT') {
        event.preventDefault()
        if (!draft) openDraft()
        return
      }
      if (draft) {
        if (mod && event.code === 'KeyW') {
          event.preventDefault()
          // Col solo chooser aperto ⌘W chiude la finestra, non lascia un vuoto.
          if (state.sessions.length === 0) window.api.app.closeWindow()
          else cancelDraft()
          return
        }
        if (mod && /^Digit[1-9]$/.test(event.code)) {
          const target = state.sessions[Number(event.code.slice(5)) - 1]
          if (target) {
            event.preventDefault()
            dispatch({ type: 'activate', id: target.id })
            setDraft(false)
          }
          return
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
    // Cattura: lo zoom va preso prima del textarea di xterm, che altrimenti
    // vedrebbe i tasti con ⌘ e li manderebbe al PTY.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [
    state.sessions,
    state.activeId,
    draft,
    closeSession,
    openDraft,
    cancelDraft
  ])

  return (
    <div className="app">
      <Sidebar
        sessions={state.sessions}
        activeId={state.activeId}
        appName={appInfo?.name ?? 'HATCH'}
        chooserOpen={draft}
        onSelect={(id) => {
          if (draft) {
            dispatch({ type: 'activate', id })
            setDraft(false)
            return
          }
          if (id === state.activeId) {
            document.querySelector<HTMLTextAreaElement>('.pane.active .xterm-helper-textarea')?.focus()
          } else {
            dispatch({ type: 'activate', id })
          }
        }}
        onClose={closeSession}
        onCreate={openDraft}
      />

      <main className="main">
        <div className="panes">
          {state.sessions.map((session) => (
            <TerminalView
              key={session.id}
              session={session}
              active={session.id === state.activeId && !draft}
              canFocus={!draft}
              onTitle={(title) => dispatch({ type: 'osc', id: session.id, title })}
              onOrb={(info) => dispatch({ type: 'orb', id: session.id, info })}
            />
          ))}

          {draft && (
            <SessionChooser
              appInfo={appInfo}
              onCreate={createSessions}
              onDone={() => setDraft(false)}
              onCancel={cancelDraft}
            />
          )}
        </div>
      </main>
    </div>
  )
}
