import { type Destination } from './protocol.js';
/** Use the dedicated deployment URL from registration, never a URL from a selection. */
export declare function prepareWorld(base: string, approved: readonly Destination[]): {
    origin: string;
    allows: (destination: Destination) => boolean;
    link(destination: Destination, embedded?: boolean): string;
};
type World = ReturnType<typeof prepareWorld>;
type VisitHandlers = {
    onSelect: (destination: Destination) => void;
    onRequestEntry: (destination: Destination) => void;
    onClose: () => void;
    onUnavailable: () => void;
};
/** Call after explicit user activation, with a fresh detached iframe. */
export declare function startVisit(frame: HTMLIFrameElement, world: World, approvedOrigins: ReadonlySet<string>, initial: Destination, handlers: VisitHandlers): {
    open: (destination: Destination) => boolean;
    setPaused: (paused: boolean) => void;
    dispose: () => void;
};
export {};
