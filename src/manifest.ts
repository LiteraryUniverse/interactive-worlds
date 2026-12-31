import { z } from 'zod'

import { type Destination, isDestination, publicId, route } from './protocol.js'

const label = z.string().trim().min(1).max(160)
const id = z.string().regex(publicId)
export const worldManifestV1 = z.strictObject({
  version: z.literal(1),
  universe: z
    .string()
    .regex(/^[23456789ABCDEFGHJKLMNPQRSTWXYZabcdefghijkmnopqrstuvwxyz]{17}$/),
  title: label,
  languages: z
    .array(z.string().regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/))
    .max(64)
    .optional(),
  places: z
    .array(
      z.strictObject({
        id,
        name: label,
        in: id.optional(),
        // Legacy atlas.json files mix identifiers with display names.
        entries: z.array(label).max(128).optional(),
      }),
    )
    .min(1)
    .max(2000),
})

export type WorldManifest = z.infer<typeof worldManifestV1>

/** Parse an author-supplied atlas.json snapshot. Never fetch the host during review. */
export function readManifest(json: string, universeId: string): WorldManifest {
  if (
    typeof json !== 'string' ||
    json.length > 262144 ||
    new TextEncoder().encode(json).length > 262144
  ) {
    throw new Error('Manifest exceeds 256 KiB')
  }
  const manifest = worldManifestV1.parse(JSON.parse(json))
  if (manifest.universe !== universeId) throw new Error('Wrong universe')
  const parents = new Map(manifest.places.map((place) => [place.id, place.in]))
  if (parents.size !== manifest.places.length)
    throw new Error('Duplicate place')
  for (const { id } of manifest.places) {
    let parent = parents.get(id)
    for (let depth = 1; parent; depth++) {
      if (!parents.has(parent) || depth >= 32)
        throw new Error('Missing, cyclic or too deeply nested parent')
      parent = parents.get(parent)
    }
  }
  return manifest
}

/** Project a reviewed snapshot down to public routes. Never send the directory to a reader. */
export function reviewDestinations(
  manifest: WorldManifest,
  approved: readonly Destination[],
): Destination[] {
  const places = new Map(
    manifest.places.map((place) => [place.id, place.entries ?? []]),
  )
  return approved.map((destination) => {
    if (!isDestination(destination))
      throw new Error('Invalid public destination')
    const { place, entry } = destination
    const entries = places.get(place)
    if (!entries || (entry && !entries.includes(entry))) {
      throw new Error('Unknown world destination')
    }
    return entry ? { place, entry } : { place }
  })
}

export type WorldTarget = { universeId: string } & (
  | { kind: 'place'; mapId: string; placeId: string }
  | { kind: 'entry'; entryId: string }
)
export type WorldLink = {
  experienceId: string
  destination: Destination
  target: WorldTarget
}

function targetKey(target: WorldTarget) {
  return JSON.stringify(
    target.kind === 'place'
      ? [target.universeId, 'place', target.mapId, target.placeId]
      : [target.universeId, 'entry', target.entryId],
  )
}

/**
 * Server only. Join published links to the current reader's authorized targets.
 * Rebuild after an access change and on each request to open an LU entry.
 */
export function readerLinks(
  experienceId: string,
  manifest: WorldManifest,
  published: readonly WorldLink[],
  visible: readonly WorldTarget[],
) {
  const permitted = new Set(
    visible
      .filter((target) => target.universeId === manifest.universe)
      .map(targetKey),
  )
  const links = published.filter(
    (link) =>
      link.experienceId === experienceId &&
      permitted.has(targetKey(link.target)),
  )
  const routes = reviewDestinations(
    manifest,
    links.map((link) => link.destination),
  )
  const uniqueRoutes = new Map(
    routes.map((destination) => [route(destination), destination]),
  )
  return {
    routes: [...uniqueRoutes.values()],
    destinationsFor(target: WorldTarget) {
      const key = targetKey(target)
      const matches = links.filter((link) => targetKey(link.target) === key)
      const addresses = new Set(matches.map((link) => route(link.destination)))
      return Array.from(uniqueRoutes.values()).filter((destination) =>
        addresses.has(route(destination)),
      )
    },
    targetsFor(destination: Destination) {
      if (!isDestination(destination)) return []
      const address = route(destination)
      const matches = links.filter(
        (link) => route(link.destination) === address,
      )
      return [
        ...new Map(
          matches.map(({ target }) => [targetKey(target), target]),
        ).values(),
      ]
    },
  }
}
