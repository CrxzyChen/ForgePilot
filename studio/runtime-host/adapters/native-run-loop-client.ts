import {spawn} from 'node:child_process';
import {ProjectError} from '../../contracts/project.ts';
import {attachNativePoseBody} from './native-binary-pose-frame.ts';
import type {NativeProcessTransport} from './native-runtime-client.ts';
import {preserveNativeJsonNumber} from '../native-json-number.ts';

export const NATIVE_RUN_LOOP = 'native-run-loop/1' as const;
const FRAME_LIMIT = 4 * 1024 * 1024;
const REQUEST_LIMIT = 256 * 1024 * 1024;
export type NativeRunLoopEvent = {
  version: typeof NATIVE_RUN_LOOP;
  event: 'commit' | 'paused';
  id: 0;
  serial: number;
  ok: boolean;
  result?: unknown;
  error?: {code: string; detail: string};
  inputs: Array<{token: number; tick: number}>;
};
type Pending = {
  captureFrame: boolean;
  command: string; bytes: number; id: number; kind: 'ordinary' | 'release' | 'close';
  resolve(value: unknown): void; reject(error: unknown): void;
};

/** Private explicit transport. The consumer admits each committed receipt before
 * returning cumulative credit; transport parsing is not world/pose admission. */
export class NativeRunLoopClient {
  readonly #child: NativeProcessTransport;
  readonly #directChild: boolean;
  readonly #event: (event: NativeRunLoopEvent, bytes: number) => void;
  #replyFrames = new WeakMap<object, string>();
  readonly #work = {dispatchedRequests: 0, dispatchedBytes: 0, receivedBytes: 0};
  readonly #queue: Pending[] = [];
  readonly #counts = {ordinary: 0, release: 0, close: 0};
  readonly #decoder = new TextDecoder('utf-8', {fatal: true});
  readonly #prefix = Buffer.alloc(12);
  #prefixBytes = 0;
  #frame: Buffer | undefined;
  #frameBytes = 0;
  #jsonBytes = 0;
  #active: Pending | undefined;
  #requestBytes = 0;
  #next = 0;
  #serial = 0;
  #acknowledged = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failure: ProjectError | undefined;
  #retired = false;
  #stderr = '';
  readonly closed: Promise<{code: number | null; signal: NodeJS.Signals | null}>;
  get pid() {return this.#child.pid;}
  get stderr() {return this.#stderr;}
  get failure() {return this.#failure;}
  get receivedCommitSerial() {return this.#serial;}
  get work() {return {...this.#work};}
  get sessionResidency() {return {
    childProcesses: this.#retired || this.#child.started === false ? 0 : 1,
    activeRequests: this.#active ? 1 : 0, queuedRequests: this.#queue.length,
    queuedBytes: this.#requestBytes, responseBufferBytes: this.#frameBytes + this.#prefixBytes,
    timeoutHandles: this.#timer ? 1 : 0,
  };}
  takeReplyFrame(value: unknown): string | undefined {
    if (!value || typeof value !== 'object') return;
    const frame = this.#replyFrames.get(value); this.#replyFrames.delete(value); return frame;
  }
  get residency() {return {queuedRequests: this.#queue.length + (this.#active ? 1 : 0),
    requestBytes: this.#requestBytes, frameBytes: this.#frame?.length ?? 0, partialPrefix: this.#prefixBytes};}
  constructor(options: {projectRoot: string; executable: string; event: (event: NativeRunLoopEvent, bytes: number) => void;
    /** Trusted composition with a parent-owned process, never game input. */
    transportFactory?: () => NativeProcessTransport}) {
    this.#event = options.event;
    this.#directChild = options.transportFactory === undefined;
    this.#child = options.transportFactory ? options.transportFactory() : spawn(options.executable, ['--run-loop'], {
      cwd: options.projectRoot, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: {SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, NODE_ENV: 'production'},
    });
    this.closed = new Promise(resolve => this.#child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
      this.#retired = true;
      const partial = this.#frame !== undefined || this.#prefixBytes > 0;
      this.#stop(new ProjectError(partial ? 'RUN_CLIENT_TRUNCATED' : 'RUN_CLIENT_CLOSED',
        `Native run loop exited ${code}; ${partial ? 'truncated frame; ' : ''}outstanding outcomes are unconfirmed.`));
      resolve({code, signal});
    }));
    this.#child.once('error', error => this.#stop(new ProjectError('RUN_CLIENT_PROCESS', error.message)));
    this.#child.stdin.on('error', error => this.#stop(new ProjectError('RUN_CLIENT_PIPE', error.message)));
    this.#child.stdout.on('data', (chunk: Buffer) => {
      if (this.#failure) return;
      this.#work.receivedBytes += chunk.length;
      try {this.#receive(chunk);}
      catch (error) {this.#stop(new ProjectError('RUN_CLIENT_FRAME', String(error)));}
    });
    this.#child.stderr.on('data', (chunk: Buffer) => {this.#stderr = (this.#stderr + chunk.toString('utf8')).slice(-65536);});
  }
  request<T = unknown>(command: Record<string, unknown>, options?: {captureFrame?: boolean; preserveSignedZero?: boolean}): Promise<T> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (command.op === 'ack') return Promise.reject(new ProjectError('RUN_CLIENT_ACK', 'Use admitted receipt credit.'));
    const kind = command.op === 'release' ? 'release' : command.op === 'close' ? 'close' : 'ordinary';
    const limit = kind === 'release' ? 256 : kind === 'close' ? 1 : 16;
    if (this.#counts[kind] >= limit) {
      const failure = new ProjectError('RUN_CLIENT_QUEUE', `${kind} request capacity exceeded.`);
      if (kind === 'release') this.#stop(failure);
      return Promise.reject(failure);
    }
    let encoded: string;
    try {encoded = options?.preserveSignedZero ? JSON.stringify(command, preserveNativeJsonNumber) : JSON.stringify(command);}
    catch (error) {return Promise.reject(new ProjectError('RUN_CLIENT_REQUEST', String(error)));}
    // Include an upper bound for version, command id and envelope delimiters.
    const bytes = Buffer.byteLength(encoded) + 128;
    if (this.#requestBytes + bytes > REQUEST_LIMIT) {
      const failure = new ProjectError('RUN_CLIENT_BYTES', 'Native command byte budget exceeded.');
      if (kind === 'release') this.#stop(failure);
      return Promise.reject(failure);
    }
    return new Promise<T>((resolve, reject) => {
      this.#counts[kind]++; this.#requestBytes += bytes;
      this.#queue.push({command: encoded, bytes, id: 0, kind, captureFrame: options?.captureFrame === true, resolve: value => resolve(value as T), reject});
      this.#dispatch();
    });
  }
  ack(through: number): void {
    if (this.#failure) throw this.#failure;
    if (!Number.isSafeInteger(through) || through <= this.#acknowledged || through > this.#serial)
      throw new ProjectError('RUN_CLIENT_ACK', 'Credit must describe already admitted consecutive receipts.');
    this.#write(JSON.stringify({op: 'ack', through}));
    this.#acknowledged = through;
  }
  #write(command: string): number {
    if (this.#next === Number.MAX_SAFE_INTEGER) {
      const error = new ProjectError('RUN_CLIENT_ID', 'Native command identities exhausted.');
      this.#stop(error); throw error;
    }
    const id = ++this.#next;
    this.#work.dispatchedRequests++;
    const frame = `{"version":"${NATIVE_RUN_LOOP}","id":${id},"command":${command}}\n`;
    this.#work.dispatchedBytes += Buffer.byteLength(frame);
    this.#child.stdin.write(frame);
    return id;
  }
  #dispatch() {
    if (this.#failure || this.#active) return;
    const next = this.#queue.shift(); if (!next) return;
    this.#active = next;
    try {next.id = this.#write(next.command);}
    catch (error) {this.#stop(new ProjectError('RUN_CLIENT_WRITE', String(error))); return;}
    this.#timer = setTimeout(() => this.#stop(new ProjectError('RUN_CLIENT_TIMEOUT', 'Native command outcome is unconfirmed.')), 30000);
  }
  #receive(chunk: Buffer) {
    let offset = 0;
    while (offset < chunk.length && !this.#failure) {
      if (!this.#frame) {
        const used = chunk.copy(this.#prefix, this.#prefixBytes, offset, offset + 12 - this.#prefixBytes);
        offset += used; this.#prefixBytes += used;
        if (this.#prefixBytes !== 12) continue;
        this.#jsonBytes = this.#prefix.readUInt32LE(4);
        const body = this.#prefix.readUInt32LE(8);
        if (this.#prefix.toString('ascii', 0, 4) !== 'NBF1' || !this.#jsonBytes
          || body > 963072 || body % 8 !== 0 || 12 + this.#jsonBytes + body > FRAME_LIMIT)
          throw new Error('Invalid bounded run-loop prefix.');
        this.#frame = Buffer.allocUnsafe(this.#jsonBytes + body); this.#frameBytes = 0;
      }
      const used = chunk.copy(this.#frame, this.#frameBytes, offset, offset + this.#frame.length - this.#frameBytes);
      offset += used; this.#frameBytes += used;
      if (this.#frameBytes !== this.#frame.length) continue;
      const frame = this.#frame, jsonBytes = this.#jsonBytes;
      this.#frame = undefined; this.#prefixBytes = 0; this.#frameBytes = 0;
      const text = this.#decoder.decode(frame.subarray(0, jsonBytes));
      this.#deliver(JSON.parse(text), frame.subarray(jsonBytes), text, frame.length + 12);
    }
  }
  #deliver(value: unknown, body: Buffer, raw: string, bytes: number) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid envelope.');
    const m = value as Record<string, unknown>;
    const keys = ['version', 'event', 'id', 'serial', 'ok', m.ok === true ? 'result' : 'error', 'inputs'];
    if (Object.keys(m).length !== keys.length || keys.some(key => !Object.hasOwn(m, key))
      || m.version !== NATIVE_RUN_LOOP || typeof m.ok !== 'boolean'
      || !Number.isSafeInteger(m.id) || !Number.isSafeInteger(m.serial) || !Array.isArray(m.inputs)
      || m.inputs.length > 256) throw new Error('Invalid run-loop envelope.');
    for (const input of m.inputs) {
      if (!input || Object.keys(input).length !== 2 || !Number.isSafeInteger(input.token) || input.token <= 0
        || !Number.isSafeInteger(input.tick) || input.tick < 0) throw new Error('Invalid input receipt.');
    }
    if (!m.ok) {
      const error = m.error as Record<string, unknown> | undefined;
      if (!error || typeof error.code !== 'string' || typeof error.detail !== 'string') throw new Error('Invalid failure receipt.');
    }
    const result = m.result as {version?: string} | undefined;
    if (m.ok && result?.version === 'native-advance-controller/1') attachNativePoseBody({ok: true, result}, body);
    else if (body.length) throw new Error('Unexpected numeric body.');
    if (m.event === 'reply') {
      if (!this.#active || m.id !== this.#active.id || m.serial !== 0 || m.inputs.length) throw new Error('Unsolicited control reply.');
      if (this.#active.captureFrame && m.ok) {
        // Native Envelope serializes these fixed fields in this exact order.
        // Slice the already validated original value bytes, including -0 and
        // decimal spelling; never stringify the parsed result for forwarding.
        const prefix = '{"version":"' + NATIVE_RUN_LOOP + '","event":"reply","id":' + m.id + ',"serial":0,"ok":true,"result":';
        const suffix = ',"inputs":[]}';
        if (body.length || !raw.startsWith(prefix) || !raw.endsWith(suffix)
          || !m.result || typeof m.result !== 'object') throw new Error('Uncapturable native source frame.');
        this.#replyFrames.set(m.result, '{"ok":true,"result":' + raw.slice(prefix.length, -suffix.length) + '}\n');
      }
      const active = this.#active; this.#active = undefined;
      clearTimeout(this.#timer); this.#timer = undefined;
      this.#counts[active.kind]--; this.#requestBytes -= active.bytes;
      if (m.ok) active.resolve(m.result);
      else {const e = m.error as {code: string; detail: string}; active.reject(new ProjectError(e.code, e.detail, e));}
      this.#dispatch();
      return;
    }
    if (m.id !== 0 || (m.event !== 'commit' && m.event !== 'paused')) throw new Error('Unknown run-loop event.');
    if (m.event === 'commit') {
      if (m.serial !== this.#serial + 1) throw new Error('Nonconsecutive native commit receipt.');
      this.#serial++;
    } else if (m.serial !== 0 || m.inputs.length || !m.ok) throw new Error('Invalid paused boundary.');
    const returned: unknown = this.#event(m as NativeRunLoopEvent, bytes);
    if (returned && typeof (returned as {then?: unknown}).then === 'function') {
      if (returned instanceof Promise) void returned.catch(() => {});
      throw new Error('Receipt admission must be synchronous; return credit after explicit admission.');
    }
  }
  #stop(error: ProjectError) {
    if (this.#failure) return;
    this.#failure = error; clearTimeout(this.#timer); this.#timer = undefined;
    this.#active?.reject(error); this.#active = undefined;
    for (const pending of this.#queue) pending.reject(error);
    this.#queue.length = 0; this.#requestBytes = 0;
    this.#counts.ordinary = 0; this.#counts.release = 0; this.#counts.close = 0;
    this.#frame = undefined; this.#prefixBytes = 0; this.#frameBytes = 0;
    this.#replyFrames = new WeakMap();
    if (!this.#retired && (!this.#directChild || this.#child.pid !== undefined)) this.#child.kill();
  }
  dispose() {
    this.#stop(new ProjectError('RUN_CLIENT_DISPOSED', 'Native run-loop client disposed.'));
    return this.closed;
  }
}
