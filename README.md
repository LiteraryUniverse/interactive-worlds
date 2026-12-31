# Interactive worlds v1

An atlas, diagram or simulation can open a destination and tell Literary Universe
(LU) when a visitor selects an object or asks to read about it. A site can run
on its own with the same URLs. This library supplies the transport. Registration,
publication, reader permissions and the LU panel belong to the host application.

## Try it locally

This is a developer preview. You can connect two sites you control today.
Literary Universe does not yet accept self-service registrations.

For a static site, copy [creator.mjs](dist/creator.mjs) beside your scripts
and serve it as JavaScript. Keep asset paths relative for project subdirectories.
For TypeScript or a bundler, install the GitHub version and import
`@literary-universe/interactive-worlds/creator`. Only the server-side
`/manifest` module needs the optional peer dependency `zod@^4.6.7`.

```sh
npm install github:LiteraryUniverse/interactive-worlds#v0.1.2
```

To build from source, use Node 22.23 or later in a clone of this repository.
The [browser tests](test/interactive-worlds.spec.ts) run a host and viewer
on two intercepted HTTPS origins. They need no account or live website.

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

The build writes ES modules, TypeScript declarations and
[JSON Schema](dist/atlas.schema.json) into `dist/`.
Start with the [example directory](examples/atlas.json).

## Describe the public destinations

Supply a snapshot of `atlas.json` for review. A place can represent a scene,
a diagram or a room. Its optional `in` field names the parent. Use stable
local IDs even when translating labels. Include only public assets and IDs
that the creator has permission to share. A visitor can download any file
deployed to a public site, including files hidden by a story filter.

```json
{
  "version": 1,
  "universe": "aaaaaaaaaaaaaaaaa",
  "title": "The harbour",
  "languages": ["en", "cs"],
  "places": [
    { "id": "city", "name": "Port" },
    { "id": "dock", "name": "Dock", "in": "city", "entries": ["ship"] }
  ]
}
```

Use `atlas.schema.json` to check the shape. Run `readManifest(json, universeId)`
from `manifest.mjs` at review time with the intended LU universe ID. It also
checks the 256 KiB UTF-8 limit, unique place IDs, parent references, cycles
and a maximum of 32 levels. Render labels as plain text. Some atlas files
include names in `entries`. Treat those as suggestions and explicitly approve
each public ID pair. Never resolve a name to an LU entry automatically.

## Connect a site

Install the helper before the frame load event, even when the scene still
needs to download. Queue the initial destination in your viewer if necessary.
Replace the example origin with the exact trusted parent from site configuration.
Do not take it from a message or query parameter.

```js
import { connectWorld } from './creator.mjs'

const bridge = connectWorld('https://reader.example', {
  open: ({ place, entry }) => viewer.show(place, entry),
  setPaused: (paused) => viewer.setPaused(paused),
})
viewer.onSelect(() => bridge.select({ place: 'dock' }))
viewer.onRead(() => bridge.requestEntry({ place: 'dock', entry: 'ship' }))
viewer.onExit(() => bridge.close())
```

Handle standalone links such as `#dock/ship` in the viewer. Embedded links
add `?embed=1` before the fragment. Existing atlas viewers can use these
links directly. The old one-way atlas notification cannot start a v1 visit.
Call `disconnect()` when unmounting without requesting that LU close the visit.

### Adapt an atlas with hash navigation

If your viewer already handles `hashchange`, install `connectAtlas` before
awaiting any scene data. Call `attach` once the list of public routes is ready.
Keep the normal visit handler for direct links and browser history.

```js
import { connectAtlas } from './creator.mjs'

const atlas = connectAtlas('https://reader.example')
atlas.attach(({ place, entry }) =>
  place === 'dock' && (!entry || entry === 'ship')
)
viewer.onNavigation(({ place, entry }) => atlas.changed(place, entry))
```

Check `atlas.paused` before each animation step. A visitor opening a public
entry sends both a selection and an entry request. Navigation requested by the
host does not echo back. Call `atlas.disconnect()` when removing the viewer.

## Host a visit

Use an approved deployment on a separate HTTPS origin. A project path such as
`/harbour/` preserves routing but cannot isolate two sites on the same origin.
Keep unreviewed sites link-only. The host frame policy and the site's parent
policy must both permit the visit. This library changes neither policy.

1. In LU, call `readerLinks(experienceId, manifest, published, visible)`
   from `manifest.mjs` with that experience's published links and the
   targets the server has authorized for this reader. Build `visible` from
   current reader checks, including release and spoiler rules. Never trust
   a client-supplied list. The helper filters by universe and experience
   and deduplicates results. It has no database access.
2. Pass only the resulting `routes` to the browser. Call
   `prepareWorld('https://atlas.example/harbour/', routes)` from `host.mjs`.
   Keep `world.link(destination)` as the accessible fallback. After a reader
   chooses to visit, create a fresh detached iframe with a localized title.
   Call `startVisit(frame, world, approvedOrigins, destination, handlers)`
   from `host.mjs` before attaching it. Supply the set of exact origins from
   trusted configuration. Never derive that set from user input.
3. Use `onSelect` for selection changes and `onRequestEntry` to open an
   authorized LU panel. Keep reader history, credentials, private IDs and
   entry text entirely in LU. The visitor can request only public destinations.
4. Use the returned handle's `open` after the handshake. Call `setPaused`
   when visibility changes. The viewer can omit playback support. Call
   `dispose` on unmount or revocation. Restore focus and the previous view
   in `onClose`. Offer the fallback in `onUnavailable` after a navigation
   or a ten-second handshake timeout.

For example, one public scene can link to a pin and a non-Location entry.
An author moving the pin keeps its ID. Build a fresh lookup for each reader
request so revocation applies even when the frame stays open.

```js
const pin = { kind: 'place', universeId, mapId, placeId }
const vessel = { kind: 'entry', universeId, entryId }
const published = [
  { experienceId, target: pin, destination: { place: 'dock' } },
  {
    experienceId,
    target: vessel,
    destination: { place: 'dock', entry: 'ship' },
  },
]
const links = readerLinks(experienceId, manifest, published, visible)
const launches = links.destinationsFor(pin)
const targets = links.targetsFor({ place: 'dock', entry: 'ship' })
```

## Message format

The wire format is a JSON string of up to 512 characters with `luWorld: 1`,
a per-visit UUID in `visit` and a `type`. The host sends `hello` on load.
The viewer echoes the UUID in `ready` with a boolean `playback`. The host
sends `open` and can send `pause` or `resume`. The viewer can send `select`,
`requestEntry` or `close`. Only `open`, `select` and `requestEntry` carry a
`destination` with a required `place` and optional `entry`. Both ends check
the peer window, exact origin and message shape. The visit ID correlates
messages and grants no LU permissions.

## License

[MIT](LICENSE). The license covers this library and its examples. Creators retain rights to their own worlds.
