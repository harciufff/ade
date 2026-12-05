import type { Terminal } from '@xterm/xterm'

/**
 * Scrollbar overlay stile Ghostty: 6px, non occupa layout, appare allo scroll
 * o al passaggio del puntatore e sfuma dopo l'inattività. La scrollbar nativa
 * di xterm è nascosta in styles.css. Il DOM (track + thumb) è in TerminalView.
 */

const FADE_AFTER = 900
const MIN_THUMB = 24

export function attachScrollbar(
  panel: HTMLElement,
  track: HTMLElement,
  term: Terminal
): { dispose(): void } {
  const thumb = track.firstElementChild as HTMLElement | null
  if (!thumb) return { dispose: () => {} }

  let hideTimer = 0
  let frame = 0
  let dragging = false
  let dragStartY = 0
  let dragStartLine = 0

  const show = (): void => {
    if (term.buffer.active.length <= term.rows) return
    track.classList.add('visible')
    window.clearTimeout(hideTimer)
    hideTimer = window.setTimeout(() => {
      if (!dragging) track.classList.remove('visible')
    }, FADE_AFTER)
  }

  const paint = (): void => {
    frame = 0
    const buffer = term.buffer.active
    const total = buffer.length
    if (total <= term.rows) {
      track.classList.remove('visible')
      return
    }
    const span = track.clientHeight
    const height = Math.max(MIN_THUMB, (term.rows / total) * span)
    const top = Math.max(0, Math.min((buffer.viewportY / total) * span, span - height))
    thumb.style.height = `${height}px`
    thumb.style.transform = `translateY(${top}px)`
  }

  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(paint)
  }

  const onScroll = (): void => {
    schedule()
    show()
  }
  const onPointer = (event: PointerEvent): void => {
    // "Ti avvicini" = bordo destro del pannello, non tutta l'area del terminale.
    if (panel.getBoundingClientRect().right - event.clientX <= 24) show()
  }

  const disposables = [term.onScroll(onScroll), term.onRender(schedule), term.onResize(schedule)]
  panel.addEventListener('pointerenter', onPointer)
  panel.addEventListener('pointermove', onPointer)

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0) return
    dragging = true
    dragStartY = event.clientY
    dragStartLine = term.buffer.active.viewportY
    thumb.setPointerCapture(event.pointerId)
    track.classList.add('dragging')
    window.clearTimeout(hideTimer)
    event.preventDefault()
  }

  const onMove = (event: PointerEvent): void => {
    if (!dragging) return
    const span = track.clientHeight
    if (span <= 0) return
    const lines = ((event.clientY - dragStartY) / span) * term.buffer.active.length
    term.scrollToLine(Math.round(dragStartLine + lines))
  }

  const onUp = (event: PointerEvent): void => {
    if (!dragging) return
    dragging = false
    track.classList.remove('dragging')
    thumb.releasePointerCapture(event.pointerId)
    show()
  }

  thumb.addEventListener('pointerdown', onDown)
  thumb.addEventListener('pointermove', onMove)
  thumb.addEventListener('pointerup', onUp)
  thumb.addEventListener('pointercancel', onUp)
  schedule()

  return {
    dispose() {
      cancelAnimationFrame(frame)
      window.clearTimeout(hideTimer)
      for (const disposable of disposables) disposable.dispose()
      panel.removeEventListener('pointerenter', onPointer)
      panel.removeEventListener('pointermove', onPointer)
      thumb.removeEventListener('pointerdown', onDown)
      thumb.removeEventListener('pointermove', onMove)
      thumb.removeEventListener('pointerup', onUp)
      thumb.removeEventListener('pointercancel', onUp)
    }
  }
}
