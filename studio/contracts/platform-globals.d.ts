/** Portable platform value cloning, provided by both supported JavaScript hosts.
 * This declaration installs no implementation and grants no window or Node I/O. */
declare function structuredClone<T>(value: T): T;

/** ES-only declaration of the cancellation surface used by shared ports.
 * Node/DOM declarations merge the complete host AbortSignal. This declares no
 * constructor or runtime implementation; hosts must supply a real signal. */
interface AbortSignal {
  readonly aborted: boolean;
  throwIfAborted(): void;
  addEventListener(type: 'abort', listener: () => void,
    options?: boolean | { capture?: boolean; once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void,
    options?: boolean | { capture?: boolean }): void;
}
