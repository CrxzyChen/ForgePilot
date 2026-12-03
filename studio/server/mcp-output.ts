type WriteCallback = (error?: Error | null) => void;
type FailureCode = 'MCP_OUTPUT_BACKPRESSURE' | 'MCP_OUTPUT_WRITE_FAILED';
const maxPendingFrames = 16, maxPendingBytes = 16 * 1024 * 1024;
type PendingWrite = { start: () => boolean; cancel: (error: Error) => void };

/** Owns outstanding submissions, not tool results. A larger single media frame
 * keeps its existing capacity, but may not be queued alongside another frame. */
export class McpOutput {
  #frames = 0;
  #bytes = 0;
  #failure: Error | undefined;
  #holdingFrame = false;
  #flushing = false;
  #deferred: PendingWrite[] = [];
  readonly #output: Pick<NodeJS.WritableStream, 'write'>;
  readonly #terminal: (code: FailureCode) => void;
  constructor(
    output: Pick<NodeJS.WritableStream, 'write'>,
    terminal: (code: FailureCode) => void,
  ) { this.#output = output; this.#terminal = terminal; }
  get failed(): boolean { return this.#failure !== undefined; }
  get pendingFrames(): number { return this.#frames; }
  get pendingBytes(): number { return this.#bytes; }

  fail(code: FailureCode): void {
    if (this.#failure) return;
    this.#failure = new Error(code);
    this.#terminal(code);
    for (const job of this.#deferred.splice(0)) job.cancel(this.#failure);
  }

  write(buffer: Uint8Array | string, callback?: WriteCallback): boolean;
  write(text: string, encoding?: BufferEncoding, callback?: WriteCallback): boolean;
  write(buffer: Uint8Array | string, encodingOrCallback?: BufferEncoding | WriteCallback, callback?: WriteCallback): boolean {
    const encoding = typeof encodingOrCallback === 'string' ? encodingOrCallback : 'utf8';
    const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
    const bytes = typeof buffer === 'string' ? Buffer.byteLength(buffer, encoding) : buffer.byteLength;
    const finish = this.#reserve(bytes, done);
    if (!finish) return false;
    return this.#dispatch({
      cancel: finish,
      start: () => {
        if (this.#failure) { finish(this.#failure); return false; }
        try {
          return typeof buffer === 'string' ? this.#output.write(buffer, encoding, finish) : this.#output.write(buffer, finish);
        } catch (error) {
          finish(error instanceof Error ? error : new Error('MCP output write failed'));
          return false;
        }
      },
    });
  }

  /** One atomic logical frame. Reserve all bytes until the final callback, but
   * submit at most one 64 KiB chunk at a time. Other frames wait behind it. */
  writeFrame(chunks: Iterable<Uint8Array>, bytes: number, done?: WriteCallback): boolean {
    if (!Number.isSafeInteger(bytes) || bytes < 1) {
      this.fail('MCP_OUTPUT_WRITE_FAILED'); done?.(this.#failure); return false;
    }
    const finish = this.#reserve(bytes, done);
    if (!finish) return false;
    let iterator: Iterator<Uint8Array>;
    try { iterator = chunks[Symbol.iterator](); }
    catch (error) { finish(error instanceof Error ? error : Error('Invalid frame iterator')); return false; }
    let ended = false, used = 0;
    const complete: WriteCallback = error => {
      if (ended) return;
      ended = true;
      try { iterator.return?.(); } catch (reason) { error ??= reason instanceof Error ? reason : Error('Frame cleanup failed'); }
      finish(error);
      this.#holdingFrame = false;
      this.#flush();
    };
    const pump = () => {
      if (ended) return;
      if (this.#failure) { complete(this.#failure); return; }
      try {
        const item = iterator.next();
        if (item.done) {
          complete(used === bytes ? undefined : Error('MCP frame byte count mismatch'));
          return;
        }
        const chunk = item.value;
        if (!(chunk instanceof Uint8Array) || !chunk.byteLength || chunk.byteLength > 65536 || used + chunk.byteLength > bytes)
          throw Error('Invalid MCP frame chunk or byte count');
        used += chunk.byteLength;
        let called = false;
        const written: WriteCallback = error => {
          if (called) return;
          called = true;
          if (error) complete(error);
          else queueMicrotask(pump); // Also supports synchronous writer callbacks.
        };
        try { this.#output.write(chunk, written); }
        catch (error) { written(error instanceof Error ? error : Error('MCP chunk write failed')); }
      } catch (error) { complete(error instanceof Error ? error : Error('MCP frame iteration failed')); }
    };
    return this.#dispatch({
      cancel: error => {
        // A queued frame does not own the active frame's ordering barrier.
        if (ended) return;
        ended = true;
        try { iterator.return?.(); } catch { /* Preserve the terminal failure. */ }
        finish(error);
      },
      start: () => { this.#holdingFrame = true; pump(); return false; },
    });
  }

  #dispatch(job: PendingWrite): boolean {
    if (this.#failure) { job.cancel(this.#failure); return false; }
    if (this.#holdingFrame || this.#flushing) { this.#deferred.push(job); return false; }
    return job.start();
  }

  #flush(): void {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      while (!this.#holdingFrame && !this.#failure && this.#deferred.length)
        this.#deferred.shift()!.start();
    } finally { this.#flushing = false; }
  }

  #reserve(bytes: number, done?: WriteCallback): WriteCallback | undefined {
    if (this.#failure) { done?.(this.#failure); return undefined; }
    if (this.#frames >= maxPendingFrames || (this.#frames > 0 && this.#bytes + bytes > maxPendingBytes)) {
      this.fail('MCP_OUTPUT_BACKPRESSURE'); done?.(this.#failure); return undefined;
    }
    this.#frames++; this.#bytes += bytes;
    let settled = false;
    const finish: WriteCallback = error => {
      if (settled) return;
      settled = true; this.#frames--; this.#bytes -= bytes;
      if (error) this.fail('MCP_OUTPUT_WRITE_FAILED');
      done?.(error);
    };
    return finish;
  }
}
