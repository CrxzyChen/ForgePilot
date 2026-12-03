import { EventEmitter } from 'node:events';
import type { Readable } from 'node:stream';
import { CHANGESET_ADMISSION_BUDGET } from '../workspace/changesets/proposal-admission.ts';

// Preserve canonical admitted proposals, including wrappers and request metadata.
// Whitespace/escape expansion consumes wire capacity independently of tool budgets.
export const MCP_INPUT_FRAME_BYTES = CHANGESET_ADMISSION_BUDGET.operations *
  CHANGESET_ADMISSION_BUDGET.inputBytes + CHANGESET_ADMISSION_BUDGET.metadataBytes + 8192;
const SLAB_BYTES = 64 * 1024;

/** Own raw frame storage before decoding. A rejected frame never emits a line.
 * Slabs bound metadata even for one-byte chunks; no input chunk is retained.
 * This does not bound parsed objects or requests already executing. */
export class McpInput extends EventEmitter {
  private slabs: Buffer[] = [];
  private bytes = 0;
  private capacity = 0;
  private discarding = false;
  private afterCr = false;
  private closed = false;
  private readonly input: Readable;
  readonly maxFrameBytes: number;

  constructor(input: Readable, maxFrameBytes = MCP_INPUT_FRAME_BYTES) {
    super();
    if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes < 1)
      throw new RangeError('MCP input frame budget must be a positive safe integer.');
    this.input = input;
    this.maxFrameBytes = maxFrameBytes;
    input.on('data', this.onData);
    input.once('end', this.onEnd);
    input.once('close', this.close);
    input.on('error', this.onError);
  }

  get bufferedBytes(): number { return this.bytes; }
  get allocatedBytes(): number { return this.capacity; }
  get bufferedSlabs(): number { return this.slabs.length; }

  private clear(): void {
    this.slabs = [];
    this.bytes = 0;
    this.capacity = 0;
  }

  private append(chunk: Buffer, start: number, end: number): void {
    if (this.discarding || start === end) return;
    if (end - start > this.maxFrameBytes - this.bytes) {
      this.clear();
      this.discarding = true;
      this.emit('limit');
      return;
    }
    while (start < end) {
      if (this.bytes === this.capacity) {
        const slab = Buffer.allocUnsafe(Math.min(SLAB_BYTES, this.maxFrameBytes - this.capacity));
        this.slabs.push(slab);
        this.capacity += slab.length;
      }
      const slab = this.slabs[this.slabs.length - 1]!;
      const offset = this.bytes - (this.capacity - slab.length);
      const count = Math.min(end - start, slab.length - offset);
      chunk.copy(slab, offset, start, start + count);
      this.bytes += count;
      start += count;
    }
  }

  private finishFrame(): void {
    if (this.discarding) { this.discarding = false; return; }
    if (!this.bytes) return;
    const line = Buffer.concat(this.slabs, this.bytes).toString('utf8');
    this.clear();
    this.emit('line', line);
  }

  private readonly onData = (chunk: Buffer): void => {
    let start = 0;
    for (let i = 0; i < chunk.length && !this.closed; i++) {
      const byte = chunk[i];
      if (this.afterCr) {
        this.afterCr = false;
        if (byte === 10) { start = i + 1; continue; }
      }
      if (byte !== 10 && byte !== 13) continue;
      this.append(chunk, start, i);
      if (this.closed) return;
      this.finishFrame();
      this.afterCr = byte === 13;
      start = i + 1;
    }
    if (!this.closed) this.append(chunk, start, chunk.length);
  };

  private readonly onEnd = (): void => {
    if (!this.closed) this.finishFrame();
    this.close();
  };

  private readonly onError = (error: Error): void => {
    this.close();
    this.emit('error', error);
  };

  readonly close = (): void => {
    if (this.closed) return;
    this.closed = true;
    this.clear();
    this.input.removeListener('data', this.onData);
    this.input.removeListener('end', this.onEnd);
    this.input.removeListener('close', this.close);
    this.input.removeListener('error', this.onError);
    this.input.pause();
    this.emit('close');
  };
}
