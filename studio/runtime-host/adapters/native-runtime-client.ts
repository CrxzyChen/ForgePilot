import { spawn } from 'node:child_process';
import type { EventEmitter } from 'node:events';
import { ProjectError } from '../../contracts/project.ts';
import { preserveNativeJsonNumber } from '../native-json-number.ts';
import { isSuccessfulNativeReplyFrame } from './native-reply-scan.ts';
import {NativeBinaryPoseFrame, attachNativePoseBody} from './native-binary-pose-frame.ts';
import { readPreparedNativeRequest, type NativePreparedRequest } from '../../compiler/native-prepared-request.ts';
import { readPreparedNativeUiOpenV2, type NativeUiPreparedOpenV2 } from '../../compiler/native-ui-prepared-source-v2.ts';

export interface NativeProcessTransport extends EventEmitter {
  pid?: number;
  /** Deferred worker transports have no child before their first request. */
  readonly started?: boolean;
  stdin: EventEmitter & { write(frame: string): boolean };
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill(): boolean;
}

type Pending = {
  frame: string;
  bytes: number;
  captureReplyFrame: boolean;
  frameOnly: boolean;
  binaryPose: boolean;
  decode?: (value: unknown) => unknown;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};
export type NativeClientOptions = {
  /** Explicit diagnostic process; ordinary client deadlines remain unchanged. */
  scriptDebug?: 'native-script-debug/1';
  executable: string;
  /** Trusted host selection; never selected by game input. */
  protocol?: 'native-session/6' | 'native-ui-session/1' | 'native-ui-session/2';
  /** Trusted composition only; never supplied by a tool/game request. */
  transport?: NativeProcessTransport;
  /** Deferred trusted composition, after protocol and budget admission. */
  transportFactory?: () => NativeProcessTransport;
  projectRoot: string;
  args?: string[];
  timeoutMs?: number;
  maxFrameBytes?: number;
  maxQueuedRequests?: number;
};

/** Session-facing transport surface; backend selection stays in trusted composition. */
export type NativeSessionClient = Pick<NativeRuntimeClient,
  'request' | 'requestDecoded' | 'requestPrepared' | 'requestFrame' | 'takeReplyFrame'
  | 'pid' | 'work' | 'residency' | 'dispose' | 'closed'>;

/** Composition supplies executable/arguments; tool requests only supply protocol data. */
export class NativeRuntimeClient {
  readonly #protocol: 'native-session/6' | 'native-ui-session/1' | 'native-ui-session/2';
  readonly #child: NativeProcessTransport;
  readonly #directChild: boolean;
  readonly #timeout: number;
  readonly #limit: number;
  readonly #capacity: number;
  readonly closed: Promise<void>;
  #processClosed = false;
  #work = { dispatchedRequests: 0, dispatchedBytes: 0, receivedBytes: 0 };
  #queue: Pending[] = [];
  #active: Pending | undefined;
  #bytes = 0;
  #parts: Buffer[] = [];
  #outputBytes = 0;
  #binaryReader: NativeBinaryPoseFrame | undefined;
  #stderrBytes = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failure: ProjectError | undefined;
  #replyFrames = new WeakMap<object, string>();

  constructor(options: NativeClientOptions) {
    this.#protocol = options.protocol ?? 'native-session/6';
    if (!['native-session/6', 'native-ui-session/1', 'native-ui-session/2'].includes(this.#protocol))
      throw new ProjectError(
        'NATIVE_CLIENT_PROTOCOL',
        'Unsupported native protocol.',
      );
    if(options.scriptDebug!==undefined&&(options.scriptDebug!=='native-script-debug/1'||this.#protocol!=='native-session/6'||!options.transport))throw new ProjectError('SCRIPT_DEBUG_SELECTION','Debug requires its admitted native transport.');
    this.#timeout = options.timeoutMs ?? (options.scriptDebug?330_000:30_000);
    const frameLimit = this.#protocol === 'native-ui-session/2' ? 8 * 1024 * 1024 : 256 * 1024 * 1024;
    const queueLimit = this.#protocol === 'native-ui-session/2' ? 16 : 64;
    this.#limit = options.maxFrameBytes ?? frameLimit;
    this.#capacity = options.maxQueuedRequests ?? 16;
    for (const [value, max] of [
      [this.#timeout, options.scriptDebug?330_000:30_000],
      [this.#limit, frameLimit],
      [this.#capacity, queueLimit],
    ]) {
      if (!Number.isSafeInteger(value) || value! < 1 || value! > max!)
        throw new ProjectError(
          'NATIVE_CLIENT_BUDGET',
          'Invalid client budget.',
        );
    }
    this.#directChild = options.transport === undefined && options.transportFactory === undefined;
    this.#child =
      options.transport ??
      options.transportFactory?.() ??
      spawn(options.executable, options.args ?? [], {
        cwd: options.projectRoot,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          ELECTRON_RUN_AS_NODE: '1',
          NODE_ENV: 'production',
        },
      });
    this.closed = new Promise((resolve) => {
      this.#child.once('close', (code, signal) => {
        this.#processClosed = true;
        this.#stop(
          new ProjectError('NATIVE_CLIENT_EXIT', 'Native process closed.', {
            code,
            signal,
          }),
        );
        resolve();
      });
    });
    this.#child.on('error', (error) =>
      this.#stop(new ProjectError('NATIVE_CLIENT_START', error.message)),
    );
    this.#child.stdin.on('error', (error) =>
      this.#stop(new ProjectError('NATIVE_CLIENT_WRITE', error.message)),
    );
    this.#child.stdout.on('data', (chunk: Buffer) => this.#receive(chunk));
    this.#child.stderr.on('data', (chunk: Buffer) => {
      this.#stderrBytes += chunk.length;
      if (this.#stderrBytes > 65_536)
        this.#stop(
          new ProjectError(
            'NATIVE_CLIENT_STDERR_LIMIT',
            'Native diagnostics exceeded budget.',
          ),
        );
    });
  }

  /** Process-local wire work, including failed responses; independent snapshot. */
  get work() {
    return { ...this.#work };
  }

  /** Live resources only, separate from cumulative work and independent of callers. */
  get residency() {
    return {
      childProcesses: this.#processClosed || this.#child.started === false ? 0 : 1,
      activeRequests: this.#active ? 1 : 0,
      queuedRequests: this.#queue.length,
      queuedBytes: this.#bytes,
      responseBufferBytes: (this.#binaryReader?.bytes ?? 0) + this.#parts.reduce(
        (sum, part) => sum + part.length,
        0,
      ),
      timeoutHandles: this.#timer ? 1 : 0,
    };
  }

  get pid(): number | undefined {
    return this.#child.pid;
  }

  /** Internal transport optimization; frames are captured only on explicit demand. */
  takeReplyFrame(value: unknown): string | undefined {
    if (value === null || typeof value !== 'object') return undefined;
    const frame = this.#replyFrames.get(value);
    this.#replyFrames.delete(value);
    return frame;
  }

  request<T = unknown>(
    command: unknown,
    captureReplyFrame = false,
    options?: { preserveSignedZero?: boolean; binaryPose?: boolean },
  ): Promise<T> {
    return this.#request<T>(
      command,
      captureReplyFrame,
      false,
      undefined,
      options?.preserveSignedZero === true,
      undefined,
      options?.binaryPose === true,
    );
  }

  /** Trusted owner admission of a fresh JSON.parse graph. No caller/captured
   * graph is transferred here; decoding must finish before any result escapes. */
  requestDecoded<T>(command: unknown, decode: (value: unknown) => T,
    installed?: { command: unknown; decode: (value: unknown) => T }): Promise<T> {
    if (typeof decode !== 'function' || (installed && typeof installed.decode !== 'function'))
      return Promise.reject(new ProjectError('NATIVE_CLIENT_DECODE', 'Expected synchronous owner admission.'));
    // A supplied request override may return a caller-owned graph or inject a
    // malformed response. Honor that port and detach it before owner admission.
    if (this.request !== NativeRuntimeClient.prototype.request)
      return this.request(command).then(value => {
        try { return this.#decodeOwnerResult(structuredClone(value), decode) as T; }
        catch (error) {
          this.#stop(new ProjectError('NATIVE_CLIENT_DECODE', 'Native owner admission failed.'));
          throw error;
        }
      });
    return this.#request<T>(installed?.command ?? command, false, false, undefined, false, installed?.decode ?? decode);
  }

  #decodeOwnerResult(value: unknown, decode: (value: unknown) => unknown): unknown {
    const result = decode(value);
    if (result && typeof (result as {then?: unknown}).then === 'function') {
      if (result instanceof Promise) void result.catch(() => {});
      throw new ProjectError('NATIVE_CLIENT_DECODE', 'Owner admission must be synchronous.');
    }
    return result;
  }

  /** Internal forwarding only: validates the complete frame without retaining
   * its result graph. The final owner parses the immutable frame. */
  requestFrame(command: unknown): Promise<string> {
    return this.#request<string>(command, false, true);
  }

  /** Trusted composition: enqueue an immutable wire snapshot with ordinary budgets. */
  requestPrepared<T = unknown>(packet: NativePreparedRequest): Promise<T> {
    if (this.#protocol !== 'native-session/6')
      return Promise.reject(
        new ProjectError(
          'NATIVE_CLIENT_PROTOCOL',
          'Prepared simulation frames cannot enter a UI connection.',
        ),
      );
    try {
      return this.#request<T>(
        undefined,
        false,
        false,
        readPreparedNativeRequest(packet),
      );
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** Exact source bytes may only enter the explicitly selected UI2 port. */
  requestPreparedUiOpenV2<T = unknown>(packet: NativeUiPreparedOpenV2): Promise<T> {
    if(this.#protocol!=='native-ui-session/2')return Promise.reject(new ProjectError('NATIVE_CLIENT_PROTOCOL','Prepared UI2 frames require a UI2 connection.'));
    try{return this.#request<T>(undefined,false,false,readPreparedNativeUiOpenV2(packet));}
    catch(error){return Promise.reject(error);}
  }

  #request<T>(
    command: unknown,
    captureReplyFrame: boolean,
    frameOnly: boolean,
    prepared?: NativePreparedRequest,
    preserveSignedZero = false,
    decode?: (value: unknown) => unknown,
    binaryPose = false,
  ): Promise<T> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (binaryPose && (this.#protocol !== 'native-session/6' || captureReplyFrame || frameOnly
      || (command as {op?: unknown})?.op !== 'advance_controller'
      || (command as {delivery?: unknown})?.delivery !== 'native-animation-pose-binary-f64/1'))
      return Promise.reject(new ProjectError('NATIVE_CLIENT_PROTOCOL', 'Binary pose reply requires explicit combined delivery.'));
    if (this.#queue.length + (this.#active ? 1 : 0) >= this.#capacity)
      return Promise.reject(
        new ProjectError(
          'NATIVE_CLIENT_QUEUE_LIMIT',
          'Native request queue is full.',
        ),
      );
    let frame: string;
    let bytes: number;
    try {
      if (prepared !== undefined) {
        // Each public entry validated its own private packet identity before
        // reaching this shared byte-accounting path.
        const packet = prepared;
        frame = packet.frame;
        bytes = packet.bytes;
      } else {
        // Only explicit checkpoint restoration uses the numeric replacer.
        const envelope = { protocol: this.#protocol, command };
        frame = `${
          preserveSignedZero
            ? JSON.stringify(envelope, preserveNativeJsonNumber)
            : JSON.stringify(envelope)
        }\n`;
        bytes = Buffer.byteLength(frame);
      }
    } catch (error) {
      return Promise.reject(
        new ProjectError('NATIVE_CLIENT_REQUEST', String(error)),
      );
    }
    if (this.#bytes + bytes > this.#limit)
      return Promise.reject(
        new ProjectError(
          'NATIVE_CLIENT_QUEUE_LIMIT',
          'Queued request bytes exceeded budget.',
        ),
      );
    return new Promise<unknown>((resolve, reject) => {
      this.#bytes += bytes;
      this.#queue.push({
        frame,
        bytes,
        captureReplyFrame,
        frameOnly,
        binaryPose,
        decode,
        resolve,
        reject,
      });
      this.#dispatch();
    }) as Promise<T>;
  }

  dispose(): Promise<void> {
    this.#stop(
      new ProjectError('NATIVE_CLIENT_DISPOSED', 'Native client disposed.'),
    );
    return this.closed;
  }

  #dispatch(): void {
    if (this.#active || this.#failure) return;
    const next = this.#queue.shift();
    if (!next) return;
    this.#active = next;
    this.#binaryReader = next.binaryPose ? new NativeBinaryPoseFrame(this.#limit) : undefined;
    this.#timer = setTimeout(
      () =>
        this.#stop(
          new ProjectError(
            'NATIVE_CLIENT_TIMEOUT',
            'Native request timed out; execution outcome may be unknown.',
          ),
        ),
      this.#timeout,
    );
    this.#work.dispatchedRequests++;
    this.#work.dispatchedBytes += next.bytes;
    this.#child.stdin.write(next.frame);
  }

  #receive(chunk: Buffer): void {
    if (this.#failure) return;
    this.#work.receivedBytes += chunk.length;
    const newline = chunk.indexOf(10);
    this.#outputBytes += chunk.length;
    if (
      !this.#active ||
      this.#outputBytes > this.#limit ||
      (!this.#binaryReader && newline >= 0 && newline !== chunk.length - 1)
    ) {
      this.#stop(
        new ProjectError(
          'NATIVE_CLIENT_OUTPUT',
          'Oversized or unsolicited native response.',
        ),
      );
      return;
    }
    let binaryFrame: {json: string; body: Buffer} | undefined;
    if (this.#binaryReader) {
      try { binaryFrame = this.#binaryReader.push(chunk); }
      catch (error) {this.#stop(new ProjectError('NATIVE_CLIENT_RESPONSE', String(error))); return;}
      if (!binaryFrame) return;
    } else {
      this.#parts.push(chunk);
      if (newline < 0) return;
    }
    let rawFrame: string;
    let scanned = false;
    let reply: {
      ok?: unknown;
      result?: unknown;
      error?: { code?: unknown; detail?: unknown };
    };
    try {
      // Decode synchronously before releasing transport buffers; fragmented UTF8
      // still needs assembly, but a complete chunk needs no intermediate copy.
      rawFrame = binaryFrame?.json ?? (this.#parts.length === 1
        ? this.#parts[0]!
        : Buffer.concat(this.#parts)).toString('utf8');
      scanned =
        this.#protocol === 'native-session/6' &&
        this.#active.frameOnly &&
        isSuccessfulNativeReplyFrame(rawFrame);
      reply = scanned ? { ok: true } : JSON.parse(rawFrame);
      if (binaryFrame) attachNativePoseBody(reply, binaryFrame.body);
      if (this.#protocol === 'native-ui-session/1' || this.#protocol === 'native-ui-session/2') {
        const ui = reply as { ok?: unknown; value?: unknown; error?: unknown };
        if (ui?.ok === true && 'value' in ui)
          reply = { ok: true, result: ui.value };
        else if (ui?.ok === false && typeof ui.error === 'string')
          reply = {
            ok: false,
            error: { code: ui.error.split(':', 1)[0], detail: ui.error },
          };
        else throw new Error('Invalid UI response envelope.');
      }
      if (
        !reply ||
        typeof reply.ok !== 'boolean' ||
        (reply.ok
          ? !scanned && !('result' in reply)
          : typeof reply.error?.code !== 'string')
      )
        throw new Error('Invalid response envelope.');
    } catch (error) {
      this.#stop(new ProjectError('NATIVE_CLIENT_RESPONSE', String(error)));
      return;
    }
    const active = this.#active;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#active = undefined;
    this.#parts = [];
    this.#binaryReader = undefined;
    this.#outputBytes = 0;
    this.#bytes -= active.bytes;
    if (reply.ok) {
      let result = reply.result;
      if (active.decode) {
        try {
          result = this.#decodeOwnerResult(result, active.decode);
        } catch (error) {
          active.reject(error);
          this.#stop(new ProjectError('NATIVE_CLIENT_DECODE', 'Native owner admission failed.'));
          return;
        }
      }
      if (
        active.captureReplyFrame &&
        reply.result !== null &&
        typeof reply.result === 'object'
      )
        this.#replyFrames.set(reply.result, rawFrame);
      active.resolve(active.frameOnly ? rawFrame : result);
    } else
      active.reject(
        new ProjectError(
          String(reply.error!.code),
          String(reply.error!.detail ?? reply.error!.code),
          reply.error,
        ),
      );
    this.#dispatch();
  }

  #stop(error: ProjectError): void {
    if (this.#failure) return;
    this.#failure = error;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#active?.reject(error);
    for (const pending of this.#queue) pending.reject(error);
    this.#active = undefined;
    this.#queue = [];
    this.#parts = [];
    this.#binaryReader = undefined;
    this.#outputBytes = 0;
    this.#bytes = 0;
    this.#replyFrames = new WeakMap();
    // A failed direct spawn has no OS process to signal. Its error/close events
    // still complete retirement; injected transports own their own kill port.
    if (!this.#processClosed && (!this.#directChild || this.#child.pid !== undefined))
      this.#child.kill();
  }
}
