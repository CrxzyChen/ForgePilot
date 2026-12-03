import {ProjectError} from '../../contracts/project.ts';
import type {NativeInput} from '../../contracts/session-data.ts';
import type {NativeAnimationPoseSelection} from '../../contracts/native-animation-pose.ts';
import {readPreparedNativeRequest, type NativePreparedRequest} from '../../compiler/native-prepared-request.ts';
import type {NativeProcessTransport, NativeSessionClient} from './native-runtime-client.ts';
import {NativeRunLoopClient, type NativeRunLoopEvent} from './native-run-loop-client.ts';

type Identity = {session: string; revision: string};
const identity = (value: Identity): Identity => ({session:value.session,revision:value.revision});
export type RunLoopFrontier = Identity & {tick: number; sequence: number; commit_serial: number;
  status: string; queued_inputs: number; debt_ns: number};
export type RunLoopInput = {token: number; tick: number; input: NativeInput; release: boolean};
export type RunLoopCommit = {event: NativeRunLoopEvent; bytes: number};
function invalid(message: string): never {throw new ProjectError('NATIVE_RUN_LOOP_RECEIPT', message);}
function frontier(value: unknown, id: Identity, status: string): RunLoopFrontier {
  if (!value || typeof value !== 'object') invalid('Missing native frontier.');
  const r = value as RunLoopFrontier;
  if (Object.keys(r).sort().join(',') !== 'commit_serial,debt_ns,queued_inputs,revision,sequence,session,status,tick'
    || r.session !== id.session || r.revision !== id.revision || r.status !== status
    || ![r.tick,r.sequence,r.commit_serial,r.queued_inputs,r.debt_ns].every(n => Number.isSafeInteger(n) && n >= 0)
    || r.queued_inputs > 512) invalid('Invalid native frontier.');
  return {...r};
}

/** Transport and stream ownership only. NativeProjectSession remains the sole
 * world/projection/pose admission owner and explicitly completes each lease. */
export class NativeRunLoopSessionClient implements NativeSessionClient {
  readonly #client: NativeRunLoopClient;
  readonly #queue: RunLoopCommit[] = [];
  #bytes = 0;
  #leased: RunLoopCommit | undefined;
  #waiting: {resolve(): void; reject(error: unknown): void} | undefined;
  #failure: ProjectError | undefined;
  #paused = true;
  #configured = false;
  #lastAdmitted = 0;
  #lastAck = 0;
  #nextInput = 0;
  readonly #inputs = new Map<number, {input: NativeInput; release: boolean; tick?: number}>();
  #pauseEvent: NativeRunLoopEvent | undefined;
  readonly closed: Promise<void>;
  constructor(options: {projectRoot: string; executable: string; transportFactory?: () => NativeProcessTransport}) {
    this.#client = new NativeRunLoopClient({...options,event: (event, bytes) => {
      if (event.event === 'paused') {
        this.#pauseEvent = event; this.#paused = true; this.#waiting?.resolve(); return;
      }
      if (this.#queue.length + (this.#leased ? 1 : 0) >= 64 || this.#bytes + bytes > 64*1024*1024)
        this.#invalid('Native commit mailbox exceeded its budget.');
      this.#bytes += bytes; this.#queue.push({event,bytes}); this.#waiting?.resolve();
    }});
    this.closed = this.#client.closed.then(() => {
      this.#failure ??= this.#client.failure ?? new ProjectError('NATIVE_RUN_LOOP_CLOSED','Native stream closed.');
      this.#waiting?.reject(this.#failure);
      this.#queue.length = 0; this.#leased = undefined; this.#bytes = 0; this.#inputs.clear();
    });
  }
  get pid() {return this.#client.pid;}
  get work() {return this.#client.work;}
  get residency() {return this.#client.sessionResidency;}
  get streamResidency() {return {commits:this.#queue.length + (this.#leased ? 1 : 0),bytes:this.#bytes,inputs:this.#inputs.size};}
  get configured() {return this.#configured;}
  get failure() {return this.#failure ?? this.#client.failure;}
  get paused() {return this.#paused;}
  get admittedSerial() {return this.#lastAdmitted;}
  get pauseEvent() {return this.#pauseEvent;}
  takeReplyFrame(value: unknown) {return this.#client.takeReplyFrame(value);}
  #invalid(message: string): never {
    void this.dispose();
    return invalid(message);
  }
  #frontier(value: unknown, id: Identity, status: string) {
    try {return frontier(value,id,status);}
    catch (error) {void this.dispose();throw error;}
  }
  #check() {if (this.#failure ?? this.#client.failure) throw this.#failure ?? this.#client.failure;}
  #quiescent() {
    this.#check();
    if (!this.#paused || this.#queue.length || this.#leased)
      throw new ProjectError('NATIVE_RUN_LOOP_BUSY','Pause and admit the confirmed native frontier before a cold operation.');
  }
  async request<T = unknown>(command: unknown, captureReplyFrame = false,
    options?: {preserveSignedZero?: boolean; binaryPose?: boolean}): Promise<T> {
    this.#quiescent();
    const value = await this.#client.request<T>({op:'execute',request:{protocol:'native-session/6',command}},
      {captureFrame:captureReplyFrame,preserveSignedZero:options?.preserveSignedZero});
    const op = (command as {op?: string})?.op;
    if (['open','restore','restore_physics','replace_scene','close'].includes(op ?? '')) {
      this.#configured = false; this.#pauseEvent = undefined; this.#nextInput = 0;
    }
    return value;
  }
  async requestDecoded<T>(command: unknown, decode: (value: unknown) => T,
    installed?: {command: unknown; decode: (value: unknown) => T}): Promise<T> {
    const value = await this.request(installed?.command ?? command);
    try {
      const result = (installed?.decode ?? decode)(value);
      if (result && typeof (result as {then?: unknown}).then === 'function') {
        if (result instanceof Promise) void result.catch(() => {});
        this.#invalid('Owner admission must be synchronous.');
      }
      return result;
    } catch (error) {await this.dispose(); throw error;}
  }
  requestPrepared<T = unknown>(packet: NativePreparedRequest): Promise<T> {
    const source = readPreparedNativeRequest(packet);
    // Cold, versioned source preparation only; never a per-Tick conversion.
    return this.request<T>(JSON.parse(source.frame).command);
  }
  async requestFrame(command: unknown): Promise<string> {
    const value = await this.request(command, true);
    const frame = this.takeReplyFrame(value);
    if (frame === undefined) this.#invalid('Missing captured native source frame.');
    return frame;
  }
  async configure(advance: Record<string, unknown>, actors: readonly NativeAnimationPoseSelection[] | null) {
    this.#quiescent();
    const id = {session:String(advance.session),revision:String(advance.revision)};
    const result = this.#frontier(await this.#client.request({op:'configure',advance,actors}),id,'configured');
    if (result.tick !== advance.expected_tick || result.sequence !== advance.sequence
      || result.commit_serial !== this.#lastAdmitted) this.#invalid('Configuration moved the admitted frontier.');
    this.#configured = true; this.#pauseEvent = undefined;
    return result;
  }
  async resume(id: Identity) {
    this.#quiescent();
    // Set running before dispatch: a coalesced reply + automatic pause event
    // must not be overwritten by the resume continuation's microtask.
    this.#paused = false; this.#pauseEvent = undefined;
    try {
      const result = this.#frontier(await this.#client.request({op:'resume',...identity(id)}),id,'running');
      if (result.commit_serial !== this.#lastAdmitted) this.#invalid('Resume overtook unread commits.');
      return result;
    } catch (error) {this.#paused = true;throw error;}
  }
  async pause(id: Identity) {
    this.#check();
    // Deliberately bypasses a pending stream read. Native reply is ordered
    // after every commit it promises; the session drains through this serial.
    const result = this.#frontier(await this.#client.request({op:'pause',...identity(id)}),id,'paused');
    if (result.commit_serial !== this.#client.receivedCommitSerial || result.commit_serial < this.#lastAdmitted)
      this.#invalid('Pause frontier does not cover the received commit stream.');
    this.#paused = true; this.#waiting?.resolve(); return result;
  }
  async step(id: Identity) {
    this.#quiescent();
    return this.#frontier(await this.#client.request({op:'step',...identity(id)}),id,'stepped');
  }
  async next(): Promise<RunLoopCommit | undefined> {
    this.#check();
    if (this.#leased || this.#waiting) throw new ProjectError('NATIVE_RUN_LOOP_BUSY','One commit consumer is allowed.');
    const next = this.#queue.shift();
    if (next) {this.#leased = next; return next;}
    if (this.#paused) return;
    try {await new Promise<void>((resolve,reject) => {this.#waiting = {resolve,reject};});}
    finally {this.#waiting = undefined;}
    return this.next();
  }
  inputReceipts(lease: RunLoopCommit): RunLoopInput[] {
    if (this.#leased !== lease) this.#invalid('Commit lease is stale.');
    const seen = new Set<number>();
    return lease.event.inputs.map(receipt => {
      const input = this.#inputs.get(receipt.token);
      if (!input || input.tick !== receipt.tick || seen.has(receipt.token)) this.#invalid('Applied input has no matching native acceptance.');
      seen.add(receipt.token);
      return {token:receipt.token,tick:receipt.tick,input:structuredClone(input.input),release:input.release};
    });
  }
  admitted(lease: RunLoopCommit) {
    if (this.#leased !== lease || lease.event.serial !== this.#lastAdmitted + 1) this.#invalid('Invalid admitted commit order.');
    for (const input of lease.event.inputs) this.#inputs.delete(input.token);
    this.#lastAdmitted = lease.event.serial; this.#bytes -= lease.bytes; this.#leased = undefined;
    if (this.#lastAdmitted - this.#lastAck >= 16) this.flushCredit();
  }
  flushCredit() {
    if (this.#lastAdmitted > this.#lastAck) {
      this.#client.ack(this.#lastAdmitted); this.#lastAck = this.#lastAdmitted;
    }
  }
  async input(id: Identity, value: NativeInput, release = false, targetTick?: number): Promise<RunLoopInput> {
    this.#check();
    if (targetTick !== undefined && (!Number.isSafeInteger(targetTick) || targetTick < 0))
      throw new ProjectError('RUN_INPUT_TARGET','Expected a nonnegative safe target Tick.');
    if (!this.#configured || this.#nextInput === Number.MAX_SAFE_INTEGER || this.#inputs.size >= 512)
    {
      if (release) await this.dispose();
      throw new ProjectError('NATIVE_RUN_LOOP_INPUT_LIMIT','Native input ownership is not available.');
    }
    const token = ++this.#nextInput, input = structuredClone(value);
    this.#inputs.set(token,{input,release});
    let result: {status:string;input:{token:number;tick:number}};
    try {result = await this.#client.request({op:release?'release':'input',...identity(id),token,input,
      ...(targetTick === undefined ? {} : {target_tick:targetTick})});}
    catch (error) {
      // Only a native command error confirms rejection before admission.
      // Transport failure has an unknown outcome and retires the owner.
      if (this.failure || (error as {code?: string})?.code === 'RUN_RELEASE_CAPACITY') await this.dispose();
      else this.#inputs.delete(token);
      throw error;
    }
    if (!result || Object.keys(result).sort().join(',') !== 'input,status' || result.status !== 'accepted'
      || !result.input || Object.keys(result.input).sort().join(',') !== 'tick,token'
      || result.input.token !== token || !Number.isSafeInteger(result.input.tick) || result.input.tick < 0
      || (targetTick !== undefined && result.input.tick !== targetTick))
      this.#invalid('Invalid input acceptance.');
    this.#inputs.get(token)!.tick = result.input.tick;
    return {token,tick:result.input.tick,input:structuredClone(input),release};
  }
  async cancelInputs(id: Identity): Promise<RunLoopInput[]> {
    this.#quiescent();
    const result = await this.#client.request<{status:string;inputs:Array<{token:number;tick:number}>}>({op:'cancel_inputs',...identity(id)});
    if (!result || result.status !== 'cancelled' || Object.keys(result).sort().join(',') !== 'inputs,status'
      || !Array.isArray(result.inputs) || result.inputs.length !== this.#inputs.size) this.#invalid('Incomplete input cancellation.');
    const seen = new Set<number>();
    const cancelled = result.inputs.map(row => {
      const owned = this.#inputs.get(row.token);
      if (!owned || owned.tick !== row.tick || seen.has(row.token) || Object.keys(row).sort().join(',') !== 'tick,token')
        this.#invalid('Invalid cancelled input identity.');
      seen.add(row.token); return {...row,input:structuredClone(owned.input),release:owned.release};
    });
    this.#inputs.clear(); return cancelled;
  }
  async dispose(): Promise<void> {
    this.#failure ??= new ProjectError('NATIVE_RUN_LOOP_DISPOSED','Stream owner disposed.');
    this.#waiting?.reject(this.#failure);
    await this.#client.dispose(); await this.closed;
    this.#queue.length = 0; this.#leased = undefined; this.#bytes = 0; this.#inputs.clear();
  }
}
