// src/manifest.ts
import { z } from "zod";

// src/protocol.ts
var publicId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
function isDestination(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return "place" in value && typeof value.place === "string" && publicId.test(value.place) && (!("entry" in value) || typeof value.entry === "string" && publicId.test(value.entry)) && Object.keys(value).every((key) => key === "place" || key === "entry");
}
function route(destination) {
  return destination.entry ? `${destination.place}/${destination.entry}` : destination.place;
}

// src/manifest.ts
var label = z.string().trim().min(1).max(160);
var id = z.string().regex(publicId);
var worldManifestV1 = z.strictObject({
  version: z.literal(1),
  universe: z.string().regex(/^[23456789ABCDEFGHJKLMNPQRSTWXYZabcdefghijkmnopqrstuvwxyz]{17}$/),
  title: label,
  languages: z.array(z.string().regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/)).max(64).optional(),
  places: z.array(
    z.strictObject({
      id,
      name: label,
      in: id.optional(),
      // Legacy atlas.json files mix identifiers with display names.
      entries: z.array(label).max(128).optional()
    })
  ).min(1).max(2e3)
});
function readManifest(json, universeId) {
  if (typeof json !== "string" || json.length > 262144 || new TextEncoder().encode(json).length > 262144) {
    throw new Error("Manifest exceeds 256 KiB");
  }
  const manifest = worldManifestV1.parse(JSON.parse(json));
  if (manifest.universe !== universeId) throw new Error("Wrong universe");
  const parents = new Map(manifest.places.map((place) => [place.id, place.in]));
  if (parents.size !== manifest.places.length)
    throw new Error("Duplicate place");
  for (const { id: id2 } of manifest.places) {
    let parent = parents.get(id2);
    for (let depth = 1; parent; depth++) {
      if (!parents.has(parent) || depth >= 32)
        throw new Error("Missing, cyclic or too deeply nested parent");
      parent = parents.get(parent);
    }
  }
  return manifest;
}
function reviewDestinations(manifest, approved) {
  const places = new Map(
    manifest.places.map((place) => [place.id, place.entries ?? []])
  );
  return approved.map((destination) => {
    if (!isDestination(destination))
      throw new Error("Invalid public destination");
    const { place, entry } = destination;
    const entries = places.get(place);
    if (!entries || entry && !entries.includes(entry)) {
      throw new Error("Unknown world destination");
    }
    return entry ? { place, entry } : { place };
  });
}
function targetKey(target) {
  return JSON.stringify(
    target.kind === "place" ? [target.universeId, "place", target.mapId, target.placeId] : [target.universeId, "entry", target.entryId]
  );
}
function readerLinks(experienceId, manifest, published, visible) {
  const permitted = new Set(
    visible.filter((target) => target.universeId === manifest.universe).map(targetKey)
  );
  const links = published.filter(
    (link) => link.experienceId === experienceId && permitted.has(targetKey(link.target))
  );
  const routes = reviewDestinations(
    manifest,
    links.map((link) => link.destination)
  );
  const uniqueRoutes = new Map(
    routes.map((destination) => [route(destination), destination])
  );
  return {
    routes: [...uniqueRoutes.values()],
    destinationsFor(target) {
      const key = targetKey(target);
      const matches = links.filter((link) => targetKey(link.target) === key);
      const addresses = new Set(matches.map((link) => route(link.destination)));
      return Array.from(uniqueRoutes.values()).filter(
        (destination) => addresses.has(route(destination))
      );
    },
    targetsFor(destination) {
      if (!isDestination(destination)) return [];
      const address = route(destination);
      const matches = links.filter(
        (link) => route(link.destination) === address
      );
      return [
        ...new Map(
          matches.map(({ target }) => [targetKey(target), target])
        ).values()
      ];
    }
  };
}
export {
  readManifest,
  readerLinks,
  reviewDestinations,
  worldManifestV1
};
