import {
  checkPeer,
  type Destination,
  isDestination,
  receive,
  route,
  send,
} from './protocol.js'

export type { Destination } from './protocol.js'

/** Install before the frame loads. Standalone pages stay independent. */
export function connectWorld(
  hostOrigin: string,
  handlers: {
    open: (destination: Destination) => void
    setPaused?: (paused: boolean) => void
  },
) {
  checkPeer(hostOrigin)
  const host = window.parent
  let visit: string | undefined
  function listen(event: MessageEvent) {
    const message = receive(event, host, hostOrigin)
    if (!message) return
    if (message.type === 'hello' && !visit) {
      visit = message.visit
      send(host, hostOrigin, visit, {
        type: 'ready',
        playback: !!handlers.setPaused,
      })
    } else if (message.visit === visit) {
      if (message.type === 'open') handlers.open(message.destination)
      if (message.type === 'pause' || message.type === 'resume')
        handlers.setPaused?.(message.type === 'pause')
    }
  }
  if (host !== window) window.addEventListener('message', listen)

  function notify(type: 'select' | 'requestEntry', destination: Destination) {
    if (visit && isDestination(destination))
      send(host, hostOrigin, visit, { type, destination })
  }
  function disconnect() {
    window.removeEventListener('message', listen)
    visit = undefined
  }
  return {
    select: (destination: Destination) => notify('select', destination),
    requestEntry: (destination: Destination) =>
      notify('requestEntry', destination),
    close() {
      if (visit) send(host, hostOrigin, visit, { type: 'close' })
      disconnect()
    },
    disconnect,
  }
}

/**
 * Adapter for viewers that use #place/entry and update history themselves.
 * Install before loading scene data. Call attach when public routes are ready.
 */
export function connectAtlas(hostOrigin: string) {
  let allowed: ((destination: Destination) => boolean) | undefined
  let pending: Destination | undefined
  let paused = false
  let last: string | undefined
  function navigate(destination: Destination) {
    if (!allowed) {
      pending = destination
      return
    }
    if (!allowed(destination)) return
    last = route(destination)
    if (location.hash !== `#${last}`) location.hash = last
  }
  const bridge = connectWorld(hostOrigin, {
    open: navigate,
    setPaused(value) {
      paused = value
    },
  })
  return {
    attach(isPublic: (destination: Destination) => boolean) {
      allowed = isPublic
      if (pending) navigate(pending)
      pending = undefined
    },
    get paused() {
      return paused
    },
    /** Call on committed navigation, including Back/Forward. Ignore private routes. */
    changed(place: string, entry?: string) {
      const destination = entry ? { place, entry } : { place }
      if (!isDestination(destination) || !allowed?.(destination)) {
        last = undefined
        return
      }
      if (last === route(destination)) return
      last = route(destination)
      bridge.select(destination)
      if (entry) bridge.requestEntry(destination)
    },
    disconnect: bridge.disconnect,
  }
}
