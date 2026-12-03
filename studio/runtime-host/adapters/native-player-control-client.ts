import { ProjectError } from '../../contracts/project.ts';
import { admitAudioDeviceRequest, decodePlayerControlFrame, PLAYER_CONTROL_MAX_FRAME, PLAYER_CONTROL_PROTOCOL, type PlayerControlProtocol, type PlayerControlReply, type PlayerCloseWitness } from '../../contracts/native-player-control.ts';
import type { AudioDeviceReply, AudioDeviceRequest } from '../../contracts/native-audio-device.ts';
import type { PlayerDiagnosticTransport } from './native-player-diagnostics-client.ts';

type Operation = { op: 'read-resource-decode' | 'read-renderer-resources' | 'read-renderer-gpu' | 'read-controller-gpu' | 'read-frame-uploads' | 'read-controller-uploads' | 'read-mesh-uploads' | 'read-static-uploads' | 'read-renderer-uploads' | 'request-close' } | { op: 'audio-device'; request: AudioDeviceRequest };
type Pending = { id: string; operation: Operation; resolve: (v: PlayerControlReply) => void; reject: (e: unknown) => void };
const failure = (code: string) => new ProjectError(code, 'Player control connection is unavailable.');
const ignoreRetiredPipeError = () => {};

/** Owns only the pipe. Teardown witness never substitutes for host-observed process exit. */
export class NativePlayerControlClient {
  readonly ready: Promise<string>;
  readonly #child: PlayerDiagnosticTransport;
  readonly #timeout: number;
  readonly #protocol: PlayerControlProtocol;
  #resolveReady!: (owner: string) => void;
  #rejectReady!: (e: unknown) => void;
  #owner: string | undefined;
  #audio: AudioDeviceReply | null = null;
  #witness: PlayerCloseWitness | null = null;
  #pending: Pending | undefined;
  #busy = false;
  #ended = false;
  #failure: ProjectError | undefined;
  #buffer: Buffer | undefined;
  #bytes = 0;
  #sequence = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  constructor(child: PlayerDiagnosticTransport, options: { timeoutMs?: number; protocol?: PlayerControlProtocol } = {}) {
    this.#protocol = options.protocol ?? PLAYER_CONTROL_PROTOCOL;
    if (this.#protocol !== PLAYER_CONTROL_PROTOCOL && this.#protocol !== 'native-player-control/2' && this.#protocol !== 'native-player-control/3' && this.#protocol !== 'native-player-control/4' && this.#protocol !== 'native-player-control/5' && this.#protocol !== 'native-player-control/6' && this.#protocol !== 'native-player-control/7' && this.#protocol !== 'native-player-control/8' && this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_PROTOCOL');
    this.#timeout = options.timeoutMs ?? 8000;
    if (!Number.isSafeInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 30000) throw failure('PLAYER_CONTROL_BUDGET');
    this.#child = child;
    this.ready = new Promise((resolve, reject) => { this.#resolveReady = resolve; this.#rejectReady = reject; });
    void this.ready.catch(() => {});
    child.stdout.on('data', this.#receive); child.stdout.on('end', this.#eof); child.stdout.on('error', this.#readError);
    child.stdin.on('error', this.#writeError); child.on('close', this.#exit); child.on('error', this.#processError);
    this.#arm();
  }
  get state() { return { status: this.#failure ? 'failed' : this.#ended ? 'closed' : this.#owner ? 'attached' : 'attaching', bufferedBytes: this.#bytes, pendingRequests: this.#busy ? 1 : 0, timerActive: this.#timer !== undefined }; }
  get audioSnapshot() { return structuredClone(this.#audio); }
  get closeWitness() { return structuredClone(this.#witness); }
  async readResourceDecode() { return this.#request({ op: 'read-resource-decode' }); }
  async readRendererResources() {
    if (this.#protocol !== 'native-player-control/2' && this.#protocol !== 'native-player-control/3' && this.#protocol !== 'native-player-control/4' && this.#protocol !== 'native-player-control/5' && this.#protocol !== 'native-player-control/6' && this.#protocol !== 'native-player-control/7' && this.#protocol !== 'native-player-control/8' && this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-renderer-resources' });
  }
  async readRendererGpu() {
    if (this.#protocol !== 'native-player-control/3' && this.#protocol !== 'native-player-control/4' && this.#protocol !== 'native-player-control/5' && this.#protocol !== 'native-player-control/6' && this.#protocol !== 'native-player-control/7' && this.#protocol !== 'native-player-control/8' && this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-renderer-gpu' });
  }
  async readControllerGpu() {
    if (this.#protocol !== 'native-player-control/6' && this.#protocol !== 'native-player-control/7' && this.#protocol !== 'native-player-control/8' && this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-controller-gpu' });
  }
  async readFrameUploads() {
    if(this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({op:'read-frame-uploads'});
  }
  async readControllerUploads() {
    if (this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-controller-uploads' });
  }
  async readMeshUploads() {
    if(this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({op:'read-mesh-uploads'});
  }
  async readStaticUploads() {
    if (this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-static-uploads' });
  }
  async readRendererUploads() {
    if (this.#protocol !== 'native-player-control/8' && this.#protocol !== 'native-player-control/9' && this.#protocol !== 'native-player-control/10' && this.#protocol !== 'native-player-control/11' && this.#protocol !== 'native-player-control/12' && this.#protocol !== 'native-player-control/13' && this.#protocol !== 'native-player-control/14') throw failure('PLAYER_CONTROL_VERSION');
    return this.#request({ op: 'read-renderer-uploads' });
  }
  async audioRequest(value: unknown) { return this.#request({ op: 'audio-device', request: admitAudioDeviceRequest(value) }); }
  async requestClose() { return this.#request({ op: 'request-close' }); }
  detach() { if (!this.#ended) this.#fail(failure('PLAYER_CONTROL_DETACHED')); }
  async #request(operation: Operation): Promise<PlayerControlReply> {
    if (this.#failure) throw this.#failure;
    if (this.#ended) throw failure('PLAYER_CONTROL_CLOSED');
    if (this.#busy) throw failure('PLAYER_CONTROL_BUSY');
    this.#busy = true;
    try {
      await this.ready;
      if (this.#failure) throw this.#failure;
      if (!Number.isSafeInteger(this.#sequence + 1)) throw failure('PLAYER_CONTROL_SEQUENCE');
      const id = `host:control:${++this.#sequence}`;
      const frame = JSON.stringify({ protocol: this.#protocol, requestId: id, owner: this.#owner, operation });
      if (Buffer.byteLength(frame) > 4096) throw failure('PLAYER_CONTROL_FRAME_LIMIT');
      const result = new Promise<PlayerControlReply>((resolve, reject) => { this.#pending = { id, operation, resolve, reject }; });
      this.#arm();
      try { this.#child.stdin.write(frame + '\n'); } catch { this.#fail(failure('PLAYER_CONTROL_WRITE')); }
      const reply = await result;
      if (this.#failure) throw this.#failure;
      return reply;
    } finally { this.#busy = false; }
  }
  #arm() { this.#clearTimer(); this.#timer = setTimeout(() => this.#fail(failure('PLAYER_CONTROL_TIMEOUT')), this.#timeout); }
  #clearTimer() { if (this.#timer !== undefined) clearTimeout(this.#timer); this.#timer = undefined; }
  #exit = () => this.#fail(failure('PLAYER_CONTROL_EXIT'));
  #eof = () => this.#fail(failure('PLAYER_CONTROL_EOF'));
  #readError = () => this.#fail(failure('PLAYER_CONTROL_READ'));
  #writeError = () => this.#fail(failure('PLAYER_CONTROL_WRITE'));
  #processError = () => this.#fail(failure('PLAYER_CONTROL_PROCESS'));
  #receive = (chunk: Buffer) => {
    if (this.#ended) return;
    if (!Buffer.isBuffer(chunk)) { this.#fail(failure('PLAYER_CONTROL_PROTOCOL')); return; }
    let start = 0;
    while (start < chunk.length && !this.#ended) {
      const newline = chunk.indexOf(10, start), end = newline === -1 ? chunk.length : newline;
      if (this.#bytes + end - start > PLAYER_CONTROL_MAX_FRAME) { this.#fail(failure('PLAYER_CONTROL_FRAME_LIMIT')); return; }
      this.#buffer ??= Buffer.allocUnsafe(PLAYER_CONTROL_MAX_FRAME);
      chunk.copy(this.#buffer, this.#bytes, start, end); this.#bytes += end - start;
      if (newline === -1) return;
      try {
        const v = decodePlayerControlFrame(this.#buffer.subarray(0, this.#bytes), this.#protocol); this.#bytes = 0;
        if (!this.#owner) {
          if (v.status !== 'ATTACHED') throw failure('PLAYER_CONTROL_PROTOCOL');
          this.#owner = v.owner; this.#audio = v.data.audio; this.#clearTimer(); this.#resolveReady(v.owner);
        } else {
          const p = this.#pending;
          if (!p || v.owner !== this.#owner || v.requestId !== p.id || v.status === 'ATTACHED') throw failure('PLAYER_CONTROL_PROTOCOL');
          if (v.status === 'FAILED' || v.status === 'REJECTED') {
            this.#pending = undefined; this.#clearTimer(); p.reject(failure(v.error.code));
          } else {
            const expected = p.operation.op === 'read-frame-uploads' ? 'FRAME_UPLOADS_OBSERVED' : p.operation.op === 'read-controller-uploads' ? 'CONTROLLER_UPLOADS_OBSERVED' : p.operation.op === 'read-resource-decode' ? 'OBSERVED' : p.operation.op === 'read-renderer-resources' ? 'RENDERER_OBSERVED' : p.operation.op === 'read-renderer-gpu' ? 'GPU_OBSERVED' : p.operation.op === 'read-controller-gpu' ? 'CONTROLLER_GPU_OBSERVED' : p.operation.op === 'read-mesh-uploads' ? 'MESH_UPLOADS_OBSERVED' : p.operation.op === 'read-static-uploads' ? 'STATIC_UPLOADS_OBSERVED' : p.operation.op === 'read-renderer-uploads' ? 'UPLOADS_OBSERVED' : p.operation.op === 'audio-device' ? 'AUDIO' : 'CLOSED';
            if (v.status !== expected) throw failure('PLAYER_CONTROL_PROTOCOL');
            if (v.status === 'AUDIO') {
              if (p.operation.op !== 'audio-device' || v.data.requestId !== p.operation.request.requestId ||
                  (this.#audio !== null && v.data.hostSession !== this.#audio.hostSession)) throw failure('PLAYER_CONTROL_PROTOCOL');
            }
            this.#pending = undefined; this.#clearTimer();
            if (v.status === 'CLOSED') { this.#witness = structuredClone(v.data); this.#release(); }
            p.resolve(v);
          }
        }
      } catch (e) { this.#fail(e instanceof ProjectError ? e : failure('PLAYER_CONTROL_PROTOCOL')); }
      start = end + 1;
    }
  };
  #fail(e: ProjectError) {
    if (this.#ended) return;
    this.#failure = e; this.#rejectReady(e); this.#pending?.reject(e); this.#pending = undefined; this.#release();
  }
  #release() {
    this.#ended = true; this.#clearTimer(); this.#buffer = undefined; this.#bytes = 0; this.#audio = null;
    const child = this.#child;
    child.stdout.off('data', this.#receive); child.stdout.off('end', this.#eof); child.stdout.off('error', this.#readError);
    child.stdin.off('error', this.#writeError); child.off('close', this.#exit); child.off('error', this.#processError);
    child.stdin.once('error', ignoreRetiredPipeError);
    try { child.stdin.end(); } catch { /* Original failure/witness remains authoritative. */ }
  }
}
