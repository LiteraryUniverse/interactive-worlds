export type Destination = {
    place: string;
    entry?: string;
};
export declare const publicId: RegExp;
export declare function isDestination(value: unknown): value is Destination;
export declare function checkPeer(origin: string): void;
export type Message = {
    type: 'hello' | 'pause' | 'resume' | 'close';
} | {
    type: 'ready';
    playback: boolean;
} | {
    type: 'open' | 'select' | 'requestEntry';
    destination: Destination;
};
export declare function send(peer: Window, origin: string, visit: string, message: Message): void;
export declare function receive(event: MessageEvent, peer: Window | null, origin: string): (Message & {
    visit: string;
}) | undefined;
export declare function route(destination: Destination): string;
