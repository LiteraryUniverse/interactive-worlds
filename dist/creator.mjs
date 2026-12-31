// src/protocol.ts
var publicId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
function isDestination(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return "place" in value && typeof value.place === "string" && publicId.test(value.place) && (!("entry" in value) || typeof value.entry === "string" && publicId.test(value.entry)) && Object.keys(value).every((key) => key === "place" || key === "entry");
}
function checkPeer(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin || origin === window.location.origin || url.hostname.includes("*")) {
    throw new Error("Expected a separate HTTPS origin");
  }
}
function send(peer, origin, visit, message) {
  const body = "destination" in message ? {
    type: message.type,
    destination: {
      place: message.destination.place,
      entry: message.destination.entry
    }
  } : message;
  peer.postMessage(JSON.stringify({ luWorld: 1, visit, ...body }), origin);
}
function receive(event, peer, origin) {
  if (!peer || event.source !== peer || event.origin !== origin || typeof event.data !== "string" || event.data.length > 512)
    return;
  const data = decode(event.data);
  if (data?.luWorld !== 1 || typeof data.visit !== "string" || !/^[0-9a-f-]{36}$/.test(data.visit))
    return;
  const keys = Object.keys(data).length;
  switch (data.type) {
    case "hello":
    case "pause":
    case "resume":
    case "close":
      return keys === 3 ? data : void 0;
    case "ready":
      return keys === 4 && typeof data.playback === "boolean" ? data : void 0;
    case "open":
    case "select":
    case "requestEntry":
      return keys === 4 && isDestination(data.destination) ? data : void 0;
  }
}
function decode(value) {
  try {
    return JSON.parse(value);
  } catch {
    return void 0;
  }
}
function route(destination) {
  return destination.entry ? `${destination.place}/${destination.entry}` : destination.place;
}

// src/creator.ts
function connectWorld(hostOrigin, handlers) {
  checkPeer(hostOrigin);
  const host = window.parent;
  let visit;
  function listen(event) {
    const message = receive(event, host, hostOrigin);
    if (!message) return;
    if (message.type === "hello" && !visit) {
      visit = message.visit;
      send(host, hostOrigin, visit, {
        type: "ready",
        playback: !!handlers.setPaused
      });
    } else if (message.visit === visit) {
      if (message.type === "open") handlers.open(message.destination);
      if (message.type === "pause" || message.type === "resume")
        handlers.setPaused?.(message.type === "pause");
    }
  }
  if (host !== window) window.addEventListener("message", listen);
  function notify(type, destination) {
    if (visit && isDestination(destination))
      send(host, hostOrigin, visit, { type, destination });
  }
  function disconnect() {
    window.removeEventListener("message", listen);
    visit = void 0;
  }
  return {
    select: (destination) => notify("select", destination),
    requestEntry: (destination) => notify("requestEntry", destination),
    close() {
      if (visit) send(host, hostOrigin, visit, { type: "close" });
      disconnect();
    },
    disconnect
  };
}
function connectAtlas(hostOrigin) {
  let allowed;
  let pending;
  let paused = false;
  let last;
  function navigate(destination) {
    if (!allowed) {
      pending = destination;
      return;
    }
    if (!allowed(destination)) return;
    last = route(destination);
    if (location.hash !== `#${last}`) location.hash = last;
  }
  const bridge = connectWorld(hostOrigin, {
    open: navigate,
    setPaused(value) {
      paused = value;
    }
  });
  return {
    attach(isPublic) {
      allowed = isPublic;
      if (pending) navigate(pending);
      pending = void 0;
    },
    get paused() {
      return paused;
    },
    /** Call on committed navigation, including Back/Forward. Ignore private routes. */
    changed(place, entry) {
      const destination = entry ? { place, entry } : { place };
      if (!isDestination(destination) || !allowed?.(destination)) {
        last = void 0;
        return;
      }
      if (last === route(destination)) return;
      last = route(destination);
      bridge.select(destination);
      if (entry) bridge.requestEntry(destination);
    },
    disconnect: bridge.disconnect
  };
}
export {
  connectAtlas,
  connectWorld
};
