import { z } from 'zod';
import { type Destination } from './protocol.js';
export declare const worldManifestV1: z.ZodObject<{
    version: z.ZodLiteral<1>;
    universe: z.ZodString;
    title: z.ZodString;
    languages: z.ZodOptional<z.ZodArray<z.ZodString>>;
    places: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        name: z.ZodString;
        in: z.ZodOptional<z.ZodString>;
        entries: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type WorldManifest = z.infer<typeof worldManifestV1>;
/** Parse an author-supplied atlas.json snapshot. Never fetch the host during review. */
export declare function readManifest(json: string, universeId: string): WorldManifest;
/** Project a reviewed snapshot down to public routes. Never send the directory to a reader. */
export declare function reviewDestinations(manifest: WorldManifest, approved: readonly Destination[]): Destination[];
export type WorldTarget = {
    universeId: string;
} & ({
    kind: 'place';
    mapId: string;
    placeId: string;
} | {
    kind: 'entry';
    entryId: string;
});
export type WorldLink = {
    experienceId: string;
    destination: Destination;
    target: WorldTarget;
};
/**
 * Server only. Join published links to the current reader's authorized targets.
 * Rebuild after an access change and on each request to open an LU entry.
 */
export declare function readerLinks(experienceId: string, manifest: WorldManifest, published: readonly WorldLink[], visible: readonly WorldTarget[]): {
    routes: Destination[];
    destinationsFor(target: WorldTarget): Destination[];
    targetsFor(destination: Destination): WorldTarget[];
};
