import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import type { NativeProcessTransport } from './adapters/native-runtime-client.ts';
import { takeNativePipeChunk } from './native-pipe-chunk.ts';

export type NativeWorkerPipes = { version: 'native-worker-pipes/1'|'native-worker-pipes/2'; token: string };
export type NativePipeWork = { pipeChunks: number; pipeBytes: number; pipeCopiedBytes: number; pipeDirectBytes: number };
type ProcessMessage = { kind: 'native-start'; pipes: NativeWorkerPipes } | { kind: 'native-kill' };
export function nativeWorkerPipeNames(pipes: NativeWorkerPipes): string[] {
  if (!['native-worker-pipes/1','native-worker-pipes/2'].includes(pipes?.version) || typeof pipes.token !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(pipes.token))
    throw Error('NATIVE_WORKER_PIPE_DESCRIPTOR_INVALID');
  return (pipes.version==='native-worker-pipes/2'?['stdin','stdout','stderr']:['io','stderr'])
    .map(name => `\\\\.\\pipe\\aigame-native-${pipes.token}-${name}`);
}

/** Windows private streams live in the session Worker. The parent still owns
 * the native process handle, including abnormal Worker retirement. */
export class WorkerNativePipeProcess extends EventEmitter implements NativeProcessTransport {
  #pid: number | undefined;
  get pid() { return this.#pid; }
  set pid(value: number | undefined) { this.#pid = value; this.#flushFirst(); }
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly stdin = Object.assign(new EventEmitter(), {
    write: (frame: string): boolean => {
      if (this.#stopping || this.#closed) return false;
      if (!this.#started) {
        this.#started = true;
        this.#firstFrame = frame;
        void this.#prepare();
        return true;
      }
      if (!this.#io || this.#pid === undefined || this.#firstFrame !== undefined) {
        queueMicrotask(() => this.stdin.emit('error', Error('NATIVE_WORKER_PIPE_WRITE_BEFORE_READY')));
        return false;
      }
      return this.#write(frame);
    },
  });
  readonly #send: (message: ProcessMessage) => void;
  readonly #version: NativeWorkerPipes['version'];
  readonly #servers = new Set<Server>();
  readonly #sockets = new Set<Socket>();
  readonly #work: NativePipeWork = { pipeChunks: 0, pipeBytes: 0, pipeCopiedBytes: 0, pipeDirectBytes: 0 };
  #io: Socket | undefined;
  #firstFrame: string | undefined;
  #started = false;
  #preparing = false;
  #spawnRequested = false;
  #stopping = false;
  #closed = false;
  #hostClose: { code: number | null; signal: string | null } | undefined;
  constructor(send: (message: ProcessMessage) => void, version: NativeWorkerPipes['version'] = 'native-worker-pipes/1') {
    super();
    this.#send = send;
    if(!['native-worker-pipes/1','native-worker-pipes/2'].includes(version))throw Error('NATIVE_WORKER_PIPE_DESCRIPTOR_INVALID');
    this.#version=version;
    if (process.platform !== 'win32') throw Error('NATIVE_WORKER_PIPE_PLATFORM_UNAVAILABLE');
  }
  get started() { return this.#started; }
  get work() { return { ...this.#work }; }
  get residency() { return { servers: this.#servers.size, sockets: this.#sockets.size, queuedFrames: this.#firstFrame === undefined ? 0 : 1, preparing: Number(this.#preparing) }; }
  #write(frame: string): boolean {
    try { return this.#io!.write(frame); }
    catch (error) { queueMicrotask(() => this.stdin.emit('error', error)); return false; }
  }
  #flushFirst() {
    if (this.#stopping || !this.#io || this.#pid === undefined || this.#firstFrame === undefined) return;
    const frame = this.#firstFrame;
    this.#firstFrame = undefined;
    this.#write(frame);
  }
  async #prepare() {
    this.#preparing = true;
    const pipes: NativeWorkerPipes = { version: this.#version, token: randomUUID() };
    try {
      for (const [index, path] of nativeWorkerPipeNames(pipes).entries()) {
        if (this.#stopping) break;
        const server = createServer(socket => {
          this.#sockets.add(socket);
          server.close(); // Each private endpoint accepts exactly one child stream.
          socket.on('error', error => { if (!this.#stopping) (index === 0 ? this.stdin : this).emit('error', error); });
          socket.once('close', () => { this.#sockets.delete(socket); this.#finishClose(); });
          if (this.#stopping) { socket.destroy(); return; }
          socket.on('data', (chunk: Buffer) => {
            if (this.#stopping) return;
            // This stream has one consumer. Relinquish the owned private chunk
            // locally; pooled/shared/nonexclusive buffers keep the copy path.
            const bytes = takeNativePipeChunk(chunk);
            this.#work.pipeChunks++;
            this.#work.pipeBytes += chunk.byteLength;
            if (bytes.buffer === chunk.buffer) this.#work.pipeDirectBytes += chunk.byteLength;
            else this.#work.pipeCopiedBytes += chunk.byteLength;
            (index === (this.#version==='native-worker-pipes/2'?1:0) ? this.stdout : this.stderr).emit('data', Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
          });
          if (index === 0) { this.#io = socket; this.#flushFirst(); }
        });
        this.#servers.add(server);
        server.once('close', () => { this.#servers.delete(server); this.#finishClose(); });
        await new Promise<void>((resolve, reject) => {
          server.once('error', reject);
          server.listen(path, () => { server.off('error', reject); resolve(); });
        }).catch(error => { this.#servers.delete(server); throw error; });
        server.on('error', error => { if (!this.#stopping) this.emit('error', error); });
      }
      if (!this.#stopping) {
        this.#spawnRequested = true;
        this.#send({ kind: 'native-start', pipes });
      }
    } catch (error) {
      this.emit('error', error);
    } finally {
      this.#preparing = false;
      if (this.#stopping) this.#closeLocal();
    }
  }
  /** Child exit can precede Worker stream delivery. Preserve buffered data until
   * both inherited streams close; cancellation explicitly discards it instead. */
  hostClosed(code: number | null, signal: string | null) {
    this.#hostClose = { code, signal };
    this.#finishClose();
  }
  #closeLocal() {
    this.#firstFrame = undefined;
    for (const socket of this.#sockets) socket.destroy();
    for (const server of this.#servers) if (server.listening) server.close();
    this.#finishClose();
  }
  #finishClose() {
    if (this.#closed || this.#preparing || this.#servers.size || this.#sockets.size ||
        (this.#spawnRequested && !this.#hostClose) || (!this.#stopping && !this.#hostClose)) return;
    this.#closed = true;
    this.#stopping = true;
    this.#firstFrame = undefined;
    this.#io = undefined;
    queueMicrotask(() => this.emit('close', this.#hostClose?.code ?? null, this.#hostClose?.signal ?? null));
  }
  kill(): boolean {
    if (this.#stopping || this.#closed) return false;
    this.#stopping = true;
    if (this.#spawnRequested && !this.#hostClose) this.#send({ kind: 'native-kill' });
    if (!this.#preparing) this.#closeLocal();
    return true;
  }
}
