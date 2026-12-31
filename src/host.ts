import {
  checkPeer,
  type Destination,
  isDestination,
  receive,
  route,
  send,
} from './protocol.js'

/** Use the dedicated deployment URL from registration, never a URL from a selection. */
export function prepareWorld(base: string, approved: readonly Destination[]) {
  const url = new URL(base)
  if (
    url.protocol !== 'https:' ||
    url.hostname.includes('*') ||
    base !== url.origin + url.pathname ||
    !/^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*$/.test(url.pathname)
  ) {
    throw new Error('Expected a canonical HTTPS project directory')
  }
  const routes = new Set<string>()
  for (const destination of approved) {
    if (!isDestination(destination))
      throw new Error('Invalid public destination')
    routes.add(route(destination))
  }
  function allows(destination: Destination) {
    return isDestination(destination) && routes.has(route(destination))
  }
  return {
    origin: url.origin,
    allows,
    link(destination: Destination, embedded = false) {
      if (!allows(destination)) throw new Error('Unapproved destination')
      return `${base}${embedded ? '?embed=1' : ''}#${route(destination)}`
    },
  }
}

type World = ReturnType<typeof prepareWorld>
type VisitHandlers = {
  onSelect: (destination: Destination) => void
  onRequestEntry: (destination: Destination) => void
  onClose: () => void
  onUnavailable: () => void
}

/** Call after explicit user activation, with a fresh detached iframe. */
export function startVisit(
  frame: HTMLIFrameElement,
  world: World,
  approvedOrigins: ReadonlySet<string>,
  initial: Destination,
  handlers: VisitHandlers,
) {
  const { origin } = world
  checkPeer(origin)
  if (
    !approvedOrigins.has(origin) ||
    frame.isConnected ||
    frame.hasAttribute('srcdoc') ||
    frame.hasAttribute('src')
  ) {
    throw new Error('Expected an approved host and a fresh frame')
  }
  const src = world.link(initial, true)
  const first = { ...initial }
  const visit = crypto.randomUUID()
  let state: 'loading' | 'waiting' | 'ready' | 'closed' = 'loading'
  let playback = false
  let requestedPause = false

  function dispose() {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(timeout)
    window.removeEventListener('message', listen)
    frame.removeEventListener('load', loaded)
    frame.remove()
  }
  function unavailable() {
    dispose()
    handlers.onUnavailable()
  }
  function loaded() {
    // A cross-document navigation invalidates the previous handshake.
    if (state !== 'loading' || !frame.contentWindow) return unavailable()
    state = 'waiting'
    send(frame.contentWindow, origin, visit, { type: 'hello' })
  }
  function open(destination: Destination) {
    if (state !== 'ready' || !world.allows(destination) || !frame.contentWindow)
      return false
    send(frame.contentWindow, origin, visit, { type: 'open', destination })
    return true
  }
  function listen(event: MessageEvent) {
    const message = receive(event, frame.contentWindow, origin)
    if (!message || message.visit !== visit) return
    if (state === 'waiting' && message.type === 'ready') {
      clearTimeout(timeout)
      state = 'ready'
      playback = message.playback
      if (requestedPause) setPaused(true)
      open(first)
    } else if (state === 'ready') {
      if (message.type === 'close') {
        dispose()
        handlers.onClose()
      } else if (
        (message.type === 'select' || message.type === 'requestEntry') &&
        world.allows(message.destination)
      ) {
        if (message.type === 'select') handlers.onSelect(message.destination)
        else handlers.onRequestEntry(message.destination)
      }
    }
  }

  function setPaused(paused: boolean) {
    requestedPause = paused
    if (state === 'ready' && playback && frame.contentWindow) {
      send(frame.contentWindow, origin, visit, {
        type: paused ? 'pause' : 'resume',
      })
    }
  }

  frame.referrerPolicy = 'no-referrer'
  frame.sandbox.value = 'allow-scripts allow-same-origin'
  frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'"
  const timeout = setTimeout(unavailable, 10000)
  frame.addEventListener('load', loaded)
  window.addEventListener('message', listen)
  frame.src = src
  return {
    open,
    setPaused,
    dispose,
  }
}
