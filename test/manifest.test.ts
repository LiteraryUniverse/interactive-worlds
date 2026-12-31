import { describe, expect, it } from 'vitest'
import { prepareWorld } from '../src/host.js'
import {
  readerLinks,
  readManifest,
  reviewDestinations,
} from '../src/manifest.js'

const universe = 'aaaaaaaaaaaaaaaaa'
const base = 'https://world.example/projects/city/'
const atlas = {
  version: 1,
  universe,
  title: 'The harbour',
  places: [
    { id: 'city', name: 'Port' },
    {
      id: 'dock',
      name: 'Dock',
      in: 'city',
      entries: ['A display name', 'ship', 'crew'],
    },
  ],
}
const json = JSON.stringify(atlas)
const dock = { place: 'dock' }
const ship = { ...dock, entry: 'ship' }

describe('atlas.json v1', () => {
  it('preserves public names and stable IDs without inferring any approvals', () => {
    const manifest = readManifest(json, universe)
    expect(manifest).toEqual(atlas)
    const world = prepareWorld(base, reviewDestinations(manifest, [dock, ship]))
    expect(world.link(dock)).toBe(`${base}#dock`)
    expect(world.link(ship, true)).toBe(`${base}?embed=1#dock/ship`)
    expect(world.allows({ place: 'city' })).toBe(false)
    expect(world.allows({ ...dock, entry: 'crew' })).toBe(false)
    expect(world.allows({ ...dock, entry: 'A display name' })).toBe(false)
    expect(world.allows({ place: 'dock/ship' })).toBe(false)
    expect(prepareWorld(base, []).allows(ship)).toBe(false)
    expect(() => world.link({ place: 'other' })).toThrow()
  })

  it('keeps unapproved hints and LU metadata off the wire', () => {
    const manifest = readManifest(json, universe)
    expect(reviewDestinations(manifest, [ship])).toEqual([ship])
    const privateTarget = { ...ship, entryId: 'private' }
    expect(() => reviewDestinations(manifest, [privateTarget])).toThrow()
    expect(() => prepareWorld(base, [privateTarget])).toThrow()
    expect(() =>
      reviewDestinations(manifest, [{ place: 'city', entry: 'ship' }]),
    ).toThrow()
  })

  it('rejects stale approvals when reviewing a replacement manifest', () => {
    const updated = readManifest(
      JSON.stringify({ ...atlas, places: [{ id: 'dock', name: 'New name' }] }),
      universe,
    )
    expect(
      prepareWorld(base, reviewDestinations(updated, [dock])).allows(dock),
    ).toBe(true)
    expect(() => reviewDestinations(updated, [ship])).toThrow()
  })

  it('checks size in bytes, version, universe, structure and hierarchy', () => {
    expect(() => readManifest(json, 'bbbbbbbbbbbbbbbbb')).toThrow()
    expect(() => readManifest('界'.repeat(90000), universe)).toThrow(/256/)
    const city = atlas.places[0]
    for (const invalid of [
      { version: 2 },
      { script: 'ignored?' },
      { places: [] },
      { places: [city, city] },
      { places: [atlas.places[1]] },
      { places: [{ ...city, in: 'dock' }, atlas.places[1]] },
      { places: [{ ...city, id: '../city' }] },
      { places: [{ ...city, entries: Array(129).fill('a') }] },
      {
        places: Array.from({ length: 33 }, (_, i) => ({
          ...city,
          id: String(i),
          in: i ? String(i - 1) : undefined,
        })),
      },
    ])
      expect(() =>
        readManifest(JSON.stringify({ ...atlas, ...invalid }), universe),
      ).toThrow()
  })

  it.each([
    'http://world.example/',
    'https://user@world.example/',
    'https://*.example/',
    `${base}?test`,
    `${base}#other`,
    `${base}../`,
    `${base}%2f/`,
    `${base}\\host/`,
    'https://world.example//',
  ])('rejects %s', (url) => {
    expect(() => prepareWorld(url, [dock])).toThrow()
  })
})

it('scopes both directions to a published experience and currently visible targets', () => {
  const manifest = readManifest(json, universe)
  const pin = {
    kind: 'place',
    universeId: universe,
    mapId: 'city',
    placeId: 'pin',
  } as const
  const otherMap = { ...pin, mapId: 'world' }
  const entry = {
    kind: 'entry',
    universeId: universe,
    entryId: 'vessel',
  } as const
  const foreign = { ...entry, universeId: 'other' }
  const published = [
    { experienceId: 'tour', destination: dock, target: pin },
    { experienceId: 'tour', destination: ship, target: pin },
    { experienceId: 'tour', destination: ship, target: entry },
    { experienceId: 'tour', destination: ship, target: entry },
    { experienceId: 'tour', destination: ship, target: foreign },
    { experienceId: 'other', destination: dock, target: entry },
  ]
  const view = readerLinks('tour', manifest, published, [
    pin,
    otherMap,
    entry,
    foreign,
  ])
  expect(view.routes).toEqual([dock, ship])
  expect(view.destinationsFor(pin)).toEqual([dock, ship])
  expect(view.destinationsFor(otherMap)).toEqual([])
  expect(view.destinationsFor(entry)).toEqual([ship])
  expect(view.targetsFor({ entry: 'ship', place: 'dock' })).toEqual([
    pin,
    entry,
  ])
  expect(view.targetsFor({ place: 'dock/ship' })).toEqual([])
  expect(view.targetsFor({ place: 'city' })).toEqual([])
  const restricted = readerLinks('tour', manifest, published, [entry])
  expect(restricted.routes).toEqual([ship])
  expect(restricted.destinationsFor(pin)).toEqual([])
  expect(restricted.targetsFor(ship)).toEqual([entry])
  expect(readerLinks('tour', manifest, published, []).routes).toEqual([])
})

it('resolves the package from Node servers that load modules with require', async () => {
  const { createRequire } = await import('node:module')
  const load = createRequire(import.meta.url)
  const { readManifest } = load('@literary-universe/interactive-worlds/manifest')
  const { prepareWorld } = load('@literary-universe/interactive-worlds/host')
  const directory = readManifest(json, universe)
  expect(directory.places[1].id).toBe(dock.place)
  expect(prepareWorld(base, [ship]).link(ship)).toBe(`${base}#dock/ship`)
})
