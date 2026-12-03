import type { DocumentSession } from './document-session.ts';

export type DocumentSynchronizationPorts<T> = {
  snapshot: () => Promise<T | null>;
  publishSnapshot: (snapshot: T) => void;
  readText: (path: string) => Promise<{ source: string; hash: string } | null>;
  saveAll: () => Promise<void>;
  onError: (error: unknown) => void;
  onExternalChange: (listener: () => void) => () => void;
  onBlur: (listener: () => void) => () => void;
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (timer: number) => void;
};

/** Owns autosave timers and external reads for exactly one mounted session. */
export class DocumentSynchronization<T> {
  #session: DocumentSession;
  #ports: DocumentSynchronizationPorts<T>;
  #closed = false;
  #refreshing = false;
  #refreshAgain = false;
  #saveTimer: number | undefined;
  #pollTimer: number | undefined;
  #unsubscribe: (() => void)[] = [];

  constructor(
    session: DocumentSession,
    mode: 'off' | 'focus' | 'delay',
    ports: DocumentSynchronizationPorts<T>,
  ) {
    this.#session = session;
    this.#ports = ports;
    let buffers = session.getSnapshot().buffers;
    const scheduleSave = () => {
      if (this.#saveTimer !== undefined) ports.clearTimer(this.#saveTimer);
      this.#saveTimer = undefined;
      if (
        mode !== 'delay' ||
        !Object.values(buffers).some(
          (buffer) => buffer.source !== buffer.savedSource,
        )
      )
        return;
      this.#saveTimer = ports.setTimer(() => {
        this.#saveTimer = undefined;
        this.#save();
      }, 1000);
    };
    this.#unsubscribe.push(
      session.subscribe(() => {
        const next = session.getSnapshot().buffers;
        if (buffers === next) return;
        buffers = next;
        scheduleSave();
      }),
    );
    if (mode === 'focus')
      this.#unsubscribe.push(ports.onBlur(() => this.#save()));
    this.#unsubscribe.push(
      ports.onExternalChange(() => {
        void this.refresh();
      }),
    );
    scheduleSave();
    const poll = () => {
      this.#pollTimer = ports.setTimer(() => {
        this.#pollTimer = undefined;
        void this.refresh().finally(() => {
          if (!this.#closed) poll();
        });
      }, 10000);
    };
    poll();
  }

  #save(): void {
    if (this.#closed) return;
    void this.#ports.saveAll().catch((error) => {
      if (!this.#closed) this.#ports.onError(error);
    });
  }

  async refresh(): Promise<void> {
    if (this.#closed) return;
    if (this.#refreshing) {
      this.#refreshAgain = true;
      return;
    }
    this.#refreshing = true;
    try {
      do {
        this.#refreshAgain = false;
        // Capture before the first await: close/reopen cannot adopt an older read.
        const observed = Object.entries(
          this.#session.getSnapshot().buffers,
        ).map(([path, buffer]) => ({
          path,
          buffer,
          generation: this.#session.generation(path),
        }));
        const snapshot = await this.#ports.snapshot();
        if (this.#closed) return;
        if (snapshot === null) continue;
        this.#ports.publishSnapshot(snapshot);
        for (const { path, buffer, generation } of observed) {
          if (this.#closed) return;
          const disk = await this.#ports.readText(path);
          if (this.#closed) return;
          if (disk) this.#session.reconcileRead(path, generation, buffer, disk);
        }
      } while (this.#refreshAgain && !this.#closed);
    } catch (error) {
      if (!this.#closed) this.#ports.onError(error);
    } finally {
      this.#refreshing = false;
    }
  }

  dispose(): void {
    this.#closed = true;
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    if (this.#saveTimer !== undefined) this.#ports.clearTimer(this.#saveTimer);
    if (this.#pollTimer !== undefined) this.#ports.clearTimer(this.#pollTimer);
  }
}
