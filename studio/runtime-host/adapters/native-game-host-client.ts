import type { MediaRequest } from '../../contracts/media-control.ts';
import type { AudioInputRequest } from '../../contracts/audio-input-control.ts';
import type { WindowRequest } from '../../contracts/window-control.ts';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { ProjectError } from '../../contracts/project.ts';
import {
  NATIVE_GAME_HOST,
  decodeNativeGameReply,
  type NativeGameOperation,
  type NativeGameState,
  type NativeGameTerminal,
  type NativeGameReply,
} from '../../contracts/native-game-host.ts';

const error = (code: string) =>
  new ProjectError(code, 'Native game session control failed.');
type Pending = {
  sequence: number;
  operation: NativeGameOperation;
  resolve: (reply: NativeGameReply) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/** One ordered command in flight; no frame subscription or editor ACK in the game loop. */
export class NativeGameHostClient {
  readonly ready: Promise<NativeGameState>;
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #owner: string;
  #buffer = Buffer.alloc(0);
  #sequence = 0;
  #idle: Promise<void> = Promise.resolve();
  #pending?: Pending;
  #readyResolve!: (state: NativeGameState) => void;
  #readyReject!: (reason: Error) => void;
  #readyTimer: ReturnType<typeof setTimeout>;
  #attached = false;
  #failure?: Error;
  #closed = false;
  lastState: NativeGameState | null = null;
  terminal: NativeGameTerminal | null = null;
  terminalError: string | null = null;
  constructor(child: ChildProcessWithoutNullStreams, owner: string) {
    this.#child = child;
    this.#owner = owner;
    this.ready = new Promise((resolve, reject) => {
      this.#readyResolve = resolve;
      this.#readyReject = reject;
    });
    this.#readyTimer = setTimeout(
      () => this.#fail(error('NATIVE_GAME_HOST_READY_TIMEOUT')),
      30000,
    );
    child.stdout.on('data', this.#data);
    child.stdout.once('end', this.#end);
    child.stdin.on('error', this.#processError);
    child.stdout.on('error', this.#processError);
    child.once('error', this.#processError);
  }
  get busy() {
    return this.#pending !== undefined;
  }
  get closed() {
    return this.#closed;
  }
  async waitForIdle() {
    await this.ready;
    await this.#idle;
  }
  async media(media:MediaRequest):Promise<NativeGameReply>{return this.#request('media',undefined,undefined,media);}
  async audioInput(audioInput: AudioInputRequest): Promise<NativeGameReply> {return this.#request('audio-input',undefined,audioInput);}
  async request(operation: NativeGameOperation, window?: WindowRequest): Promise<NativeGameReply> {
    if(operation==='media')throw error('MEDIA_HOST_ARGUMENT');
    if (operation === 'audio-input') throw error('AUDIO_INPUT_HOST_ARGUMENT');
    if ((operation === 'window') !== (window !== undefined)) throw error('WINDOW_CONTROL_ARGUMENT');
    return this.#request(operation,window);
  }
  async #request(operation: NativeGameOperation, window?: WindowRequest, audioInput?: AudioInputRequest, media?: MediaRequest): Promise<NativeGameReply> {
    await this.ready;
    if (this.#failure) throw this.#failure;
    if (this.#closed) throw error('NATIVE_GAME_HOST_CLOSED');
    if (this.#pending) throw error('NATIVE_GAME_HOST_BUSY');
    const sequence = this.#sequence + 1;
    const payload = JSON.stringify({protocol:NATIVE_GAME_HOST, owner:this.#owner, sequence,
      operation:{op:operation, ...(window ? {window} : {}), ...(audioInput ? {audioInput} : {}), ...(media ? {media} : {})}}) + '\n';
    if (Buffer.byteLength(payload, 'utf8') > 4096) throw error('NATIVE_GAME_HOST_REQUEST_LIMIT');
    this.#sequence = sequence;
    const response = new Promise<NativeGameReply>((resolve, reject) => {
      const timer = setTimeout(
        () => this.#fail(error('NATIVE_GAME_HOST_REPLY_TIMEOUT')),
        5000,
      );
      this.#pending = { sequence, operation, resolve, reject, timer };
      this.#child.stdin.write(
        payload,
        (reason) => {
          if (reason) this.#fail(error('NATIVE_GAME_HOST_WRITE'));
        },
      );
    });
    this.#idle = response.then(
      () => {},
      () => {},
    );
    return response;
  }
  detach() {
    this.#child.stdout.off('data', this.#data);
    this.#child.stdout.off('end', this.#end);
    this.#child.stdin.off('error', this.#processError);
    this.#child.stdout.off('error', this.#processError);
    this.#child.off('error', this.#processError);
    clearTimeout(this.#readyTimer);
    this.#fail(error('NATIVE_GAME_HOST_DETACHED'));
    this.#buffer = Buffer.alloc(0);
  }
  #processError = () => this.#fail(error('NATIVE_GAME_HOST_PROCESS'));
  #end = () => {
    if (!this.#closed)
      this.#fail(
        error(
          this.#buffer.length
            ? 'NATIVE_GAME_HOST_INCOMPLETE'
            : 'NATIVE_GAME_HOST_EXIT_UNPROVEN',
        ),
      );
  };
  #fail(reason: Error) {
    this.#failure ??= reason;
    clearTimeout(this.#readyTimer);
    if (!this.#attached) this.#readyReject(reason);
    if (this.#pending) {
      clearTimeout(this.#pending.timer);
      this.#pending.reject(reason);
      this.#pending = undefined;
    }
  }
  #data = (chunk: Buffer) => {
    if (this.#failure) return;
    try {
      // Drain complete lines incrementally; memory remains bounded even for a large pipe chunk.
      let offset = 0;
      while (offset < chunk.length) {
        const end = chunk.indexOf(10, offset),
          stop = end < 0 ? chunk.length : end;
        if (this.#buffer.length + stop - offset > 8192)
          throw error('NATIVE_GAME_HOST_FRAME_LIMIT');
        this.#buffer = Buffer.concat([
          this.#buffer,
          chunk.subarray(offset, stop),
        ]);
        if (end < 0) return;
        const reply = decodeNativeGameReply(this.#buffer, this.#owner);
        this.#buffer = Buffer.alloc(0);
        offset = end + 1;
        this.#accept(reply);
      }
    } catch (reason) {
      this.#fail(
        reason instanceof Error ? reason : error('NATIVE_GAME_HOST_PROTOCOL'),
      );
    }
  };
  #accept(reply: NativeGameReply) {
    if (this.#closed) throw error('NATIVE_GAME_HOST_AFTER_CLOSE');
    if (reply.status === 'READY') {
      if (this.#attached || reply.sequence !== 0)
        throw error('NATIVE_GAME_HOST_DUPLICATE_READY');
      clearTimeout(this.#readyTimer);
      this.#attached = true;
      this.lastState = reply.state as NativeGameState;
      this.#readyResolve(this.lastState);
      return;
    }
    if (
      reply.status === 'CLOSED' ||
      (reply.status === 'FAILED' && reply.state !== null)
    ) {
      if (
        reply.sequence !== 0 &&
        (reply.sequence !== this.#pending?.sequence ||
          this.#pending.operation !== 'close')
      )
        throw error('NATIVE_GAME_HOST_CLOSE_IDENTITY');
      this.#closed = true;
      this.terminal = reply.state as NativeGameTerminal;
      this.terminalError = reply.error;
      clearTimeout(this.#readyTimer);
      if (!this.#attached)
        this.#readyReject(error('NATIVE_GAME_HOST_CLOSED_BEFORE_READY'));
      const pending = this.#pending;
      this.#pending = undefined;
      if (pending) {
        clearTimeout(pending.timer);
        if (pending.operation === 'close' && reply.status === 'CLOSED')
          pending.resolve(reply);
        else
          pending.reject(
            error(reply.error ?? 'NATIVE_GAME_HOST_WINDOW_CLOSED'),
          );
      }
      return;
    }
    if (reply.status === 'FAILED') throw error(reply.error!);
    const pending = this.#pending;
    if (
      !this.#attached ||
      !pending ||
      reply.sequence !== pending.sequence ||
      pending.operation === 'close'
    )
      throw error('NATIVE_GAME_HOST_REPLY_IDENTITY');
    if ((reply.state as NativeGameState).renderQuality !== this.lastState?.renderQuality)
      throw error('NATIVE_GAME_HOST_QUALITY_CHANGED');
    clearTimeout(pending.timer);
    this.#pending = undefined;
    this.lastState = reply.state as NativeGameState;
    if (reply.status === 'REJECTED') pending.reject(error(reply.error!));
    else pending.resolve(reply);
  }
}
