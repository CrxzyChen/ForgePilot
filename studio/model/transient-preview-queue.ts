/** Bounded disposable preview work. Never writes authoring state or history. */
export class TransientPreviewQueue<Input, Output> {
  private revision = 0;
  private active: { revision: number; controller: AbortController } | null =
    null;
  private pending: { revision: number; input: Input } | null = null;
  private disposed = false;
  private generation = 0;

  private readonly run: (input: Input, signal: AbortSignal) => Promise<Output>;
  private readonly accept: (output: Output) => void;
  private readonly fail: (error: unknown) => void;
  private readonly intermediate: boolean;
  constructor(
    run: (input: Input, signal: AbortSignal) => Promise<Output>,
    accept: (output: Output) => void,
    fail: (error: unknown) => void,
    intermediate = false,
  ) {
    this.run = run;
    this.accept = accept;
    this.fail = fail;
    this.intermediate = intermediate;
  }

  request(input: Input): void {
    if (this.disposed) return;
    // One running computation plus the newest pending pointer sample only.
    this.pending = { revision: ++this.revision, input };
    this.pump();
  }

  cancel(): void {
    ++this.generation;
    ++this.revision;
    this.pending = null;
    this.active?.controller.abort();
    // Keep the slot until settlement, including runners that ignore abort.
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
  }

  private pump(): void {
    if (this.disposed || this.active || !this.pending) return;
    const request = this.pending;
    const generation = this.generation;
    this.pending = null;
    const controller = new AbortController();
    this.active = { revision: request.revision, controller };
    void Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) throw new Error('Preview cancelled');
        return this.run(request.input, controller.signal);
      })
      .then(
        (output) => {
          if (
            !this.disposed &&
            generation === this.generation &&
            (this.intermediate || request.revision === this.revision)
          )
            this.accept(output);
        },
        (error: unknown) => {
          if (!this.disposed && request.revision === this.revision)
            this.fail(error);
        },
      )
      .finally(() => {
        this.active = null;
        this.pump();
      });
  }
}
