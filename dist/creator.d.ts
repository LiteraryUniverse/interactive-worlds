import { type Destination } from './protocol.js';
export type { Destination } from './protocol.js';
/** Install before the frame loads. Standalone pages stay independent. */
export declare function connectWorld(hostOrigin: string, handlers: {
    open: (destination: Destination) => void;
    setPaused?: (paused: boolean) => void;
}): {
    select: (destination: Destination) => void;
    requestEntry: (destination: Destination) => void;
    close(): void;
    disconnect: () => void;
};
/**
 * Adapter for viewers that use #place/entry and update history themselves.
 * Install before loading scene data. Call attach when public routes are ready.
 */
export declare function connectAtlas(hostOrigin: string): {
    attach(isPublic: (destination: Destination) => boolean): void;
    readonly paused: boolean;
    /** Call on committed navigation, including Back/Forward. Ignore private routes. */
    changed(place: string, entry?: string): void;
    disconnect: () => void;
};
