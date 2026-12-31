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

// src/host.ts
function prepareWorld(base, approved) {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.hostname.includes("*") || base !== url.origin + url.pathname || !/^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*$/.test(url.pathname)) {
    throw new Error("Expected a canonical HTTPS project directory");
  }
  const routes = /* @__PURE__ */ new Set();
  for (const destination of approved) {
    if (!isDestination(destination))
      throw new Error("Invalid public destination");
    routes.add(route(destination));
  }
  function allows(destination) {
    return isDestination(destination) && routes.has(route(destination));
  }
  return {
    origin: url.origin,
    allows,
    link(destination, embedded = false) {
      if (!allows(destination)) throw new Error("Unapproved destination");
      return `${base}${embedded ? "?embed=1" : ""}#${route(destination)}`;
    }
  };
}
function startVisit(frame, world, approvedOrigins, initial, handlers) {
  const { origin } = world;
  checkPeer(origin);
  if (!approvedOrigins.has(origin) || frame.isConnected || frame.hasAttribute("srcdoc") || frame.hasAttribute("src")) {
    throw new Error("Expected an approved host and a fresh frame");
  }
  const src = world.link(initial, true);
  const first = { ...initial };
  const visit = crypto.randomUUID();
  let state = "loading";
  let playback = false;
  let requestedPause = false;
  function dispose() {
    if (state === "closed") return;
    state = "closed";
    clearTimeout(timeout);
    window.removeEventListener("message", listen);
    frame.removeEventListener("load", loaded);
    frame.remove();
  }
  function unavailable() {
    dispose();
    handlers.onUnavailable();
  }
  function loaded() {
    if (state !== "loading" || !frame.contentWindow) return unavailable();
    state = "waiting";
    send(frame.contentWindow, origin, visit, { type: "hello" });
  }
  function open(destination) {
    if (state !== "ready" || !world.allows(destination) || !frame.contentWindow)
      return false;
    send(frame.contentWindow, origin, visit, { type: "open", destination });
    return true;
  }
  function listen(event) {
    const message = receive(event, frame.contentWindow, origin);
    if (!message || message.visit !== visit) return;
    if (state === "waiting" && message.type === "ready") {
      clearTimeout(timeout);
      state = "ready";
      playback = message.playback;
      if (requestedPause) setPaused(true);
      open(first);
    } else if (state === "ready") {
      if (message.type === "close") {
        dispose();
        handlers.onClose();
      } else if ((message.type === "select" || message.type === "requestEntry") && world.allows(message.destination)) {
        if (message.type === "select") handlers.onSelect(message.destination);
        else handlers.onRequestEntry(message.destination);
      }
    }
  }
  function setPaused(paused) {
    requestedPause = paused;
    if (state === "ready" && playback && frame.contentWindow) {
      send(frame.contentWindow, origin, visit, {
        type: paused ? "pause" : "resume"
      });
    }
  }
  frame.referrerPolicy = "no-referrer";
  frame.sandbox.value = "allow-scripts allow-same-origin";
  frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'";
  const timeout = setTimeout(unavailable, 1e4);
  frame.addEventListener("load", loaded);
  window.addEventListener("message", listen);
  frame.src = src;
  return {
    open,
    setPaused,
    dispose
  };
}
export {
  prepareWorld,
  startVisit
};
