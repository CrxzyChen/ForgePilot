import { Worker } from 'node:worker_threads';
import type { CompletionRun } from '../workspace/completion-run-service.ts';

export type CompletionRefreshInput = {
  projectRoot: string;
  kernelCliPath: string;
  runId: string;
  presentationKey: string;
};

/** One in-flight refresh and one latest replacement; never queue stream tokens. */
export class CompletionRefresh {
  #worker: Worker | null = null;
  #active: CompletionRefreshInput | null = null;
  #pending: CompletionRefreshInput | null = null;
  #disposed = false;
  private readonly publish: (
    input: CompletionRefreshInput,
    result: CompletionRun,
  ) => void;
  private readonly failed: (error: unknown) => void;
  private readonly entry: URL;
  constructor(
    publish: (input: CompletionRefreshInput, result: CompletionRun) => void,
    failed: (error: unknown) => void,
    entry = import.meta.url.endsWith('.ts')
      ? new URL('./completion-refresh-worker.ts', import.meta.url)
      : new URL('../completion-refresh-worker/worker.js', import.meta.url),
  ) {
    this.publish = publish;
    this.failed = failed;
    this.entry = entry;
  }

  request(input: CompletionRefreshInput): void {
    if (this.#disposed) return;
    if (this.#active) {
      this.#pending = input;
      return;
    }
    if (!this.#worker) {
      const worker = new Worker(this.entry, { execArgv: [] });
      this.#worker = worker;
      worker.on(
        'message',
        (message: { result?: CompletionRun; error?: unknown }) => {
          const active = this.#active;
          this.#active = null;
          if (!this.#disposed && active) {
            if (message.error) this.failed(message.error);
            else if (message.result) this.publish(active, message.result);
          }
          const next = this.#pending;
          this.#pending = null;
          if (this.#disposed) void worker.terminate();
          else if (next) this.request(next);
        },
      );
      worker.on('error', (error) => {
        if (!this.#disposed) this.failed(error);
      });
      worker.on('exit', () => {
        if (this.#worker !== worker) return;
        this.#worker = null;
        this.#active = null;
        this.#pending = null;
      });
      worker.unref();
    }
    this.#active = input;
    this.#worker.postMessage(input);
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending = null;
    // Let an active transaction finish before shutting down its worker.
    if (!this.#active) void this.#worker?.terminate();
  }
}
