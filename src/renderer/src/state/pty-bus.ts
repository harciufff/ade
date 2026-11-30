type Handler = (data: string) => void

const handlers = new Map<string, Handler>()
// shortcut: buffer illimitato per l'output arrivato prima che la vista monti; la vista monta subito, quindi in pratica è piccolo.
const pending = new Map<string, string[]>()

/** La vista si registra e riceve subito l'output arrivato prima del mount. */
export function subscribePty(id: string, handler: Handler): () => void {
  handlers.set(id, handler)
  const buffered = pending.get(id)
  if (buffered) {
    pending.delete(id)
    for (const chunk of buffered) handler(chunk)
  }
  return () => {
    if (handlers.get(id) === handler) handlers.delete(id)
  }
}

export function dispatchPty(id: string, data: string): void {
  const handler = handlers.get(id)
  if (handler) {
    handler(data)
    return
  }
  const buffered = pending.get(id)
  if (buffered) buffered.push(data)
  else pending.set(id, [data])
}

export function dropPty(id: string): void {
  handlers.delete(id)
  pending.delete(id)
}
