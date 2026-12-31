// The creator bundle has no Meteor, UI or schema dependencies.
export type Destination = { place: string; entry?: string }

export const publicId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/

export function isDestination(value: unknown): value is Destination {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return (
    'place' in value &&
    typeof value.place === 'string' &&
    publicId.test(value.place) &&
    (!('entry' in value) ||
      (typeof value.entry === 'string' && publicId.test(value.entry))) &&
    Object.keys(value).every((key) => key === 'place' || key === 'entry')
  )
}

export function checkPeer(origin: string) {
  const url = new URL(origin)
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    origin === window.location.origin ||
    url.hostname.includes('*')
  ) {
    throw new Error('Expected a separate HTTPS origin')
  }
}

export type Message =
  | { type: 'hello' | 'pause' | 'resume' | 'close' }
  | { type: 'ready'; playback: boolean }
  | { type: 'open' | 'select' | 'requestEntry'; destination: Destination }

// A bounded string envelope avoids accepting structured-clone objects as data.
export function send(
  peer: Window,
  origin: string,
  visit: string,
  message: Message,
) {
  // Serialize only public fields, even if a caller passes a model with a custom toJSON.
  const body =
    'destination' in message
      ? {
          type: message.type,
          destination: {
            place: message.destination.place,
            entry: message.destination.entry,
          },
        }
      : message
  peer.postMessage(JSON.stringify({ luWorld: 1, visit, ...body }), origin)
}

export function receive(
  event: MessageEvent,
  peer: Window | null,
  origin: string,
): (Message & { visit: string }) | undefined {
  if (
    !peer ||
    event.source !== peer ||
    event.origin !== origin ||
    typeof event.data !== 'string' ||
    event.data.length > 512
  )
    return
  const data = decode(event.data)
  if (
    data?.luWorld !== 1 ||
    typeof data.visit !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(data.visit)
  )
    return
  const keys = Object.keys(data).length
  switch (data.type) {
    case 'hello':
    case 'pause':
    case 'resume':
    case 'close':
      return keys === 3 ? data : undefined
    case 'ready':
      return keys === 4 && typeof data.playback === 'boolean' ? data : undefined
    case 'open':
    case 'select':
    case 'requestEntry':
      return keys === 4 && isDestination(data.destination) ? data : undefined
  }
}

function decode(value: string) {
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

export function route(destination: Destination) {
  return destination.entry
    ? `${destination.place}/${destination.entry}`
    : destination.place
}
