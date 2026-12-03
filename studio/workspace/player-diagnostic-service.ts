import {verifyPlayerAnimationUploadSource} from './player-animation-upload-source.ts';
import {verifyPlayerFrameImageSource} from './player-frame-image-source.ts';
import { verifyPlayerControllerUploadSource } from './player-controller-upload-source.ts';
import { verifyPlayerMeshUploadSource } from './player-mesh-upload-source.ts';
import { Worker } from 'node:worker_threads';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { createScratch, scratchDirectory } from './workspace-storage.mjs';
import { join, resolve, dirname, basename } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { NativePlayerControlClient } from '../runtime-host/adapters/native-player-control-client.ts';
import { admitAudioDeviceRequest, type PlayerCloseWitness } from '../contracts/native-player-control.ts';
import { NativePlayerDiagnosticsClient } from '../runtime-host/adapters/native-player-diagnostics-client.ts';
import { PLAYER_DIAGNOSTIC_COMMANDS } from '../commands/player-diagnostic-commands.ts';
import { verifyPlayerUploadSource } from './player-upload-source.ts';
import { verifyPlayerStaticUploadSource } from './player-static-upload-source.ts';

const v1 = 'native-player-diagnostic-session/1';
const v2 = 'native-player-diagnostic-session/2';
const v3 = 'native-player-diagnostic-session/3';
const v4 = 'native-player-diagnostic-session/4';
const v5 = 'native-player-diagnostic-session/5';
const v6 = 'native-player-diagnostic-session/6';
const v7 = 'native-player-diagnostic-session/7';
const v8 = 'native-player-diagnostic-session/8';
const v9 = 'native-player-diagnostic-session/9';
const v10 = 'native-player-diagnostic-session/10';
const v11 = 'native-player-diagnostic-session/11';
const v12 = 'native-player-diagnostic-session/12';
const v13 = 'native-player-diagnostic-session/13';
const v14 = 'native-player-diagnostic-session/14';
const v15 = 'native-player-diagnostic-session/15';
type Version = typeof v1 | typeof v2 | typeof v3 | typeof v4 | typeof v5 | typeof v6 | typeof v7 | typeof v8 | typeof v9 | typeof v10 | typeof v11 | typeof v12 | typeof v13 | typeof v14 | typeof v15;
const workerEntry = import.meta.url.endsWith('.ts') ? new URL('./player-diagnostic-worker.ts', import.meta.url) : new URL('../player-diagnostic-worker/worker.js', import.meta.url);
type Prepared = { projectRevision: string; copiedFiles: number; copiedBytes: number };
type Session = {
  id: string; version: Version; graceful: boolean; closeWitness: PlayerCloseWitness | null; disposalFallback: boolean; stopAttempt?: Promise<void>; state: 'PREPARING' | 'RUNNING' | 'STOPPING' | 'CLOSED'; scratch: string;
  preparation?: Prepared; worker?: Worker; child?: ChildProcessWithoutNullStreams; diagnostic?: NativePlayerDiagnosticsClient | NativePlayerControlClient;
  cancel: boolean; forced: boolean; playerOwner: string | null; exitCode: number | null; errorCode: string | null;
  retired: Promise<void>; retire: () => void;
  retiring?: boolean;
};
const error = (code: string, message = 'Player diagnostic operation could not complete.') => new ProjectError(code, message);
export class PlayerDiagnosticService {
  readonly #options: { projectRoot: string; executable: string; uiFontPath?: string };
  #current: Session | undefined;
  #disposed = false;
  #sourceRead = false;
  constructor(options: { projectRoot: string; executable: string; uiFontPath?: string }) { this.#options = { ...options, projectRoot: resolve(options.projectRoot), executable: resolve(options.executable) }; }
  status() {
    return this.#describe(this.#current);
  }
  /** Captured ownership for the explicit animation byte-open port, including closed history. */
  animationSourceOwner(sessionId:unknown):()=>boolean {
    const session=this.#current;
    if(this.#disposed)throw error('WORKSPACE_CLOSED');
    if(!session||session.id!==sessionId)throw error('PLAYER_DIAGNOSTIC_SESSION_STALE');
    if(session.version!==v15)throw error('PLAYER_DIAGNOSTIC_VERSION');
    if(session.state!=='RUNNING'&&session.state!=='CLOSED')throw error('PLAYER_DIAGNOSTIC_SESSION_CLOSED');
    return ()=>!this.#disposed&&this.#current===session&&(session.state==='RUNNING'||session.state==='CLOSED');
  }
  #describe(s: Session | undefined) {
    return { version: s?.version ?? v1, state: s?.state ?? 'IDLE', sessionId: s?.id ?? null, playerOwner: s?.playerOwner ?? null,
      projectRevision: s?.preparation?.projectRevision ?? null, copiedFiles: s?.preparation?.copiedFiles ?? 0, copiedBytes: s?.preparation?.copiedBytes ?? 0,
      forced: s?.forced ?? false, graceful: s?.graceful ?? false, ...(s && s.version !== v1 ? { closeWitness: structuredClone(s.closeWitness), disposalFallback: s.disposalFallback } : {}), exitCode: s?.exitCode ?? null, errorCode: s?.errorCode ?? null, diagnosticState: s?.diagnostic?.state.status ?? 'unavailable', qualification: 'NOT_EVALUATED' };
  }
  async execute(command: string, args: Record<string, unknown>) {
    if (this.#disposed) throw error('WORKSPACE_CLOSED');
    const animationSource = command === 'player.diagnostics.animation-source';
    const frameSource = command === 'player.diagnostics.frame-source';
    const controllerSource = command === 'player.diagnostics.controller-source';
    const meshSource = command === 'player.diagnostics.mesh-source';
    const staticSource = command === 'player.diagnostics.static-source';
    const keys = (command === 'player.diagnostics.source' || staticSource || meshSource || controllerSource || frameSource || animationSource) ? ['sessionId','target'] : command === 'player.diagnostics.start' ? ['version'] : command === 'player.diagnostics.status' ? [] : command === 'player.diagnostics.audio' ? ['sessionId','request'] : command === 'player.diagnostics.stop' ? ['sessionId','mode'] : ['sessionId'];
    if (!(PLAYER_DIAGNOSTIC_COMMANDS as readonly string[]).includes(command) || Object.keys(args).some(k => !keys.includes(k)) ||
        (command === 'player.diagnostics.start' && args.version !== v1 && args.version !== v2 && args.version !== v3 && args.version !== v4 && args.version !== v5 && args.version !== v6 && args.version !== v7 && args.version !== v8 && args.version !== v9 && args.version !== v10 && args.version !== v11 && args.version !== v12 && args.version !== v13 && args.version !== v14 && args.version !== v15) ||
        ((command === 'player.diagnostics.read' || command === 'player.diagnostics.renderer' || command === 'player.diagnostics.gpu' || command === 'player.diagnostics.frame-uploads' || command === 'player.diagnostics.controller-uploads' || command === 'player.diagnostics.mesh-uploads' || command === 'player.diagnostics.static-uploads' || command === 'player.diagnostics.uploads' || command === 'player.diagnostics.controller-gpu' || command === 'player.diagnostics.stop' || command === 'player.diagnostics.audio') && (typeof args.sessionId !== 'string' || !/^player:[A-Za-z0-9_-]{1,100}$/u.test(args.sessionId))))
      throw error('PLAYER_DIAGNOSTIC_ARGUMENT');
    if (command === 'player.diagnostics.stop' && args.mode !== undefined && args.mode !== 'force' && args.mode !== 'graceful') throw error('PLAYER_DIAGNOSTIC_ARGUMENT');
    if (command === 'player.diagnostics.status') return this.status();
    if (command === 'player.diagnostics.start') return this.#start(args.version as Version);
    const session = this.#current;
    if (!session || session.id !== args.sessionId) throw error('PLAYER_DIAGNOSTIC_SESSION_STALE');
    if (command === 'player.diagnostics.source' || staticSource || meshSource || controllerSource || frameSource || animationSource) {
      assertJsonReturnBudget(args, animationSource ? 16384 : 8192, { exceeded: () => error(animationSource ? 'PLAYER_ANIMATION_UPLOAD_SOURCE_ARGUMENT' : frameSource ? 'PLAYER_FRAME_IMAGE_SOURCE_ARGUMENT' : controllerSource ? 'PLAYER_CONTROLLER_UPLOAD_SOURCE_ARGUMENT' : meshSource ? 'PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT' : staticSource ? 'PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT' : 'PLAYER_UPLOAD_SOURCE_ARGUMENT'), invalid: () => error(animationSource ? 'PLAYER_ANIMATION_UPLOAD_SOURCE_ARGUMENT' : frameSource ? 'PLAYER_FRAME_IMAGE_SOURCE_ARGUMENT' : controllerSource ? 'PLAYER_CONTROLLER_UPLOAD_SOURCE_ARGUMENT' : meshSource ? 'PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT' : staticSource ? 'PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT' : 'PLAYER_UPLOAD_SOURCE_ARGUMENT') });
      if (animationSource ? session.version !== v15 : frameSource ? (session.version !== v14 && session.version !== v15) : controllerSource ? (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15)) : meshSource ? (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))) : staticSource ? (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15)))) : session.version !== v9 && (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))))) throw error('PLAYER_DIAGNOSTIC_VERSION');
      if (session.state !== 'RUNNING' && session.state !== 'CLOSED') throw error('PLAYER_DIAGNOSTIC_SESSION_CLOSED');
      if (this.#sourceRead) throw error('PLAYER_UPLOAD_SOURCE_BUSY');
      this.#sourceRead = true;
      const assertCurrent = () => {
        if (this.#disposed) throw error('WORKSPACE_CLOSED');
        if (this.#current !== session) throw error('PLAYER_DIAGNOSTIC_SESSION_STALE');
      };
      try {
        if(animationSource){
          const verified=await verifyPlayerAnimationUploadSource(this.#options.projectRoot,args.target,assertCurrent);assertCurrent();
          const result={format:'native-player-animation-upload-source-verification/1',sessionId:session.id,...verified};
          assertJsonReturnBudget(result,32768,{exceeded:()=>error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'),invalid:()=>error('PLAYER_DIAGNOSTIC_PROTOCOL')});return result;
        }
        if(frameSource){
          const verified=await verifyPlayerFrameImageSource(this.#options.projectRoot,args.target,assertCurrent);assertCurrent();
          const result={format:'native-player-frame-image-source-verification/1',sessionId:session.id,...verified};
          assertJsonReturnBudget(result,16384,{exceeded:()=>error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'),invalid:()=>error('PLAYER_DIAGNOSTIC_PROTOCOL')});return result;
        }
        if (controllerSource) {
          const verified = await verifyPlayerControllerUploadSource(this.#options.projectRoot, args.target, assertCurrent);
          assertCurrent();
          const result = { format: 'native-player-controller-upload-source-verification/1', sessionId: session.id, ...verified };
          assertJsonReturnBudget(result, 16384, { exceeded: () => error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'), invalid: () => error('PLAYER_DIAGNOSTIC_PROTOCOL') });
          return result;
        }
        if (meshSource) {
          const verified = await verifyPlayerMeshUploadSource(this.#options.projectRoot, args.target, assertCurrent);
          assertCurrent();
          const result = { format: 'native-player-mesh-upload-source-verification/1', sessionId: session.id, ...verified };
          assertJsonReturnBudget(result, 8192, { exceeded: () => error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'), invalid: () => error('PLAYER_DIAGNOSTIC_PROTOCOL') });
          return result;
        }
        const verified = await (staticSource ? verifyPlayerStaticUploadSource : verifyPlayerUploadSource)(this.#options.projectRoot, args.target, assertCurrent);
        assertCurrent();
        const result = { format: staticSource ? 'native-player-static-upload-source-verification/1' : 'native-player-upload-source-verification/1', sessionId: session.id, ...verified, scope: staticSource ? 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF' : 'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF' };
        assertJsonReturnBudget(result, 8192, { exceeded: () => error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'), invalid: () => error('PLAYER_DIAGNOSTIC_PROTOCOL') });
        return result;
      } finally { this.#sourceRead = false; }
    }
    if (command === 'player.diagnostics.stop') {
      if (session.version === v1 && args.mode === 'graceful') throw error('PLAYER_DIAGNOSTIC_VERSION');
      await this.#stop(session, args.mode === 'force'); return this.#describe(session);
    }
    if (session.state !== 'RUNNING' || !session.diagnostic) throw error('PLAYER_DIAGNOSTIC_SESSION_CLOSED');
    if (command === 'player.diagnostics.audio') {
      if (!(session.diagnostic instanceof NativePlayerControlClient)) throw error('PLAYER_DIAGNOSTIC_VERSION');
      const request = args.request === undefined ? undefined : admitAudioDeviceRequest(args.request);
      const reply = request === undefined ? null : await session.diagnostic.audioRequest(request);
      if (this.#disposed || this.#current !== session || session.cancel || session.state !== 'RUNNING') throw error('PLAYER_DIAGNOSTIC_SESSION_STALE');
      if (reply && reply.status !== 'AUDIO') throw error('PLAYER_CONTROL_PROTOCOL');
      return { version: session.version, sessionId: session.id, playerOwner: session.playerOwner, audio: reply ? reply.data : session.diagnostic.audioSnapshot, source: reply ? 'request-reply' : 'attach-snapshot', qualification: 'NOT_EVALUATED' };
    }
    const frameUploads = command === 'player.diagnostics.frame-uploads';
    if(frameUploads && ((session.version !== v14 && session.version !== v15) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const controllerUploads = command === 'player.diagnostics.controller-uploads';
    if(controllerUploads && ((session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15)) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const meshUploads = command === 'player.diagnostics.mesh-uploads';
    if(meshUploads && ((session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const staticUploads = command === 'player.diagnostics.static-uploads';
    if (staticUploads && ((session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15)))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const uploads = command === 'player.diagnostics.uploads';
    if (uploads && (session.version !== v9 && (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15)))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const controller = command === 'player.diagnostics.controller-gpu';
    if (controller && ((session.version !== v7 && session.version !== v8 && session.version !== v9 && (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const gpu = command === 'player.diagnostics.gpu';
    if (gpu && ((session.version !== v4 && session.version !== v5 && session.version !== v6 && session.version !== v7 && session.version !== v8 && session.version !== v9 && (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    const renderer = command === 'player.diagnostics.renderer';
    if (renderer && ((session.version !== v3 && session.version !== v4 && session.version !== v5 && session.version !== v6 && session.version !== v7 && session.version !== v8 && session.version !== v9 && (session.version !== v10 && (session.version !== v11 && (session.version !== v12 && session.version !== v13 && (session.version !== v14 && session.version !== v15))))) || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');
    let sample;
    try { sample = frameUploads ? await (session.diagnostic as NativePlayerControlClient).readFrameUploads() : controllerUploads ? await (session.diagnostic as NativePlayerControlClient).readControllerUploads() : meshUploads ? await (session.diagnostic as NativePlayerControlClient).readMeshUploads() : staticUploads ? await (session.diagnostic as NativePlayerControlClient).readStaticUploads() : uploads ? await (session.diagnostic as NativePlayerControlClient).readRendererUploads() : controller ? await (session.diagnostic as NativePlayerControlClient).readControllerGpu() : gpu ? await (session.diagnostic as NativePlayerControlClient).readRendererGpu() : renderer ? await (session.diagnostic as NativePlayerControlClient).readRendererResources() : await session.diagnostic.readResourceDecode(); }
    catch (cause) { session.errorCode = cause instanceof ProjectError ? cause.code : 'PLAYER_DIAGNOSTIC_READ'; throw cause; }
    if (this.#disposed || this.#current !== session || session.cancel || session.state !== 'RUNNING') throw error('PLAYER_DIAGNOSTIC_SESSION_STALE');
    const result = { version: session.version, sessionId: session.id, projectRevision: session.preparation!.projectRevision, scope: frameUploads ? 'next-render-attempt-frame-cpu-upload-calls' : controllerUploads ? 'next-render-attempt-controller-cpu-upload-calls' : meshUploads ? 'next-render-attempt-mesh-cpu-upload-calls' : staticUploads ? 'next-render-attempt-static-resource-cpu-upload-calls' : uploads ? 'next-render-attempt-sprite-cpu-upload-calls' : controller ? 'next-controller-submission-compute-pass-gpu-time' : gpu ? ((session.version === v5 || session.version === v6 || session.version === v7 || (session.version === v8 || (session.version === v9 || (session.version === v10 || (session.version === v11 || (session.version === v12 || (session.version === v13 || (session.version === v14 || session.version === v15)))))))) ? 'main-and-optional-shadow-render-pass-gpu-time' : 'single-main-render-pass-gpu-time') : renderer ? ((session.version === v8 || (session.version === v9 || (session.version === v10 || (session.version === v11 || (session.version === v12 || (session.version === v13 || (session.version === v14 || session.version === v15))))))) ? 'post-submission-resource-and-persistent-target-payload' : 'post-submission-renderer-resource-budget') : 'launch-project-and-player-lifetime', qualification: 'NOT_EVALUATED', sample };
    assertJsonReturnBudget(result, 1048576, { exceeded: () => error('PLAYER_DIAGNOSTIC_RETURN_LIMIT'), invalid: () => error('PLAYER_DIAGNOSTIC_PROTOCOL') });
    return result;
  }
  dispose(): void {
    this.#disposed = true;
    const session = this.#current;
    if (session) void this.#stop(session).catch(() => {
      if (session.state !== 'CLOSED') { session.disposalFallback = true; void this.#stop(session, true).catch(() => {}); }
    });
  }
  async #start(version: Version) {
    if (this.#current && this.#current.state !== 'CLOSED') throw error('PLAYER_DIAGNOSTIC_BUSY');
    const scratch = createScratch('preview', 'aigame-player-diagnostic-');
    let retire!: () => void;
    const session: Session = { id: `player:${randomUUID()}`, version, graceful: false, closeWitness: null, disposalFallback: false, state: 'PREPARING', scratch, cancel: false, forced: false, playerOwner: null, exitCode: null, errorCode: null, retired: new Promise(r => { retire = r; }), retire: () => retire() };
    this.#current = session;
    try {
      session.preparation = await this.#prepare(session);
      if (session.cancel || this.#disposed) throw error('PLAYER_DIAGNOSTIC_CANCELLED');
      const child = spawn(this.#options.executable, ['--package', join(scratch, 'player.json'), '--observe-player-resource-decode', 'native-player-live-decode/1', ...(version !== v1 ? ['--player-control-stdio', version === v15 ? 'native-player-control/14' : version === v14 ? 'native-player-control/13' : version === v13 ? 'native-player-control/12' : version === v12 ? 'native-player-control/11' : version === v11 ? 'native-player-control/10' : version === v10 ? 'native-player-control/9' : version === v9 ? 'native-player-control/8' : version === v8 ? 'native-player-control/7' : version === v7 ? 'native-player-control/6' : version === v6 ? 'native-player-control/5' : version === v5 ? 'native-player-control/4' : version === v4 ? 'native-player-control/3' : version === v3 ? 'native-player-control/2' : 'native-player-control/1'] : ['--player-diagnostics-stdio', 'native-player-diagnostics/1'])], { cwd: scratch, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      session.child = child;
      // Always drain both pipes, retaining no game output or transcript in the host.
      child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
      child.on('error', () => { session.errorCode = 'PLAYER_DIAGNOSTIC_PROCESS'; });
      child.once('close', (code, signal) => {
        session.exitCode = code;
        if (session.diagnostic instanceof NativePlayerControlClient) session.closeWitness = session.diagnostic.closeWitness;
        session.graceful = session.version !== v1 && !session.forced && code === 0 && signal === null && session.closeWitness !== null;
        session.diagnostic?.detach(); void this.#retire(session);
      });
      session.diagnostic = version !== v1 ? new NativePlayerControlClient(child, { protocol: version === v15 ? 'native-player-control/14' : version === v14 ? 'native-player-control/13' : version === v13 ? 'native-player-control/12' : version === v12 ? 'native-player-control/11' : version === v11 ? 'native-player-control/10' : version === v10 ? 'native-player-control/9' : version === v9 ? 'native-player-control/8' : version === v8 ? 'native-player-control/7' : version === v7 ? 'native-player-control/6' : version === v6 ? 'native-player-control/5' : version === v5 ? 'native-player-control/4' : version === v4 ? 'native-player-control/3' : version === v3 ? 'native-player-control/2' : 'native-player-control/1' }) : new NativePlayerDiagnosticsClient(child);
      session.playerOwner = await session.diagnostic.ready;
      if (session.cancel || this.#disposed || session.state === 'CLOSED') throw error('PLAYER_DIAGNOSTIC_CANCELLED');
      session.state = 'RUNNING'; return this.status();
    } catch (cause) {
      session.errorCode = cause instanceof ProjectError ? cause.code : 'PLAYER_DIAGNOSTIC_PREPARE';
      if (!session.child) await this.#retire(session);
      // A diagnostic attach failure must not erase a still-owned game process.
      else if (session.state !== 'CLOSED' && !session.cancel) session.state = 'RUNNING';
      throw cause;
    }
  }
  #prepare(session: Session): Promise<Prepared> {
    return new Promise((accept, reject) => {
      let result: Prepared | undefined, failed: Error | undefined;
      const worker = new Worker(workerEntry, { workerData: { root: this.#options.projectRoot, scratch: session.scratch, executable: this.#options.executable, uiFontPath: this.#options.uiFontPath } });
      session.worker = worker;
      const timer = setTimeout(() => { failed = error('PLAYER_DIAGNOSTIC_PREPARE_TIMEOUT'); void worker.terminate(); }, 60000);
      worker.on('message', (value: Prepared & { error?: { code: string; message: string } }) => {
        if (value.error) failed = error(value.error.code, value.error.message);
        else if (result || typeof value.projectRevision !== 'string' || !/^[a-f0-9]{64}$/u.test(value.projectRevision) || !Number.isSafeInteger(value.copiedFiles) || value.copiedFiles < 0 || value.copiedFiles > 4096 || !Number.isSafeInteger(value.copiedBytes) || value.copiedBytes < 0 || value.copiedBytes > 512 * 1024 * 1024) failed = error('PLAYER_DIAGNOSTIC_PREPARE_PROTOCOL');
        else result = value;
      });
      worker.once('error', cause => { failed = cause; });
      worker.once('exit', code => {
        clearTimeout(timer); session.worker = undefined;
        if (session.cancel) reject(error('PLAYER_DIAGNOSTIC_CANCELLED'));
        else if (failed) reject(failed);
        else if (code !== 0 || !result) reject(error('PLAYER_DIAGNOSTIC_PREPARE_EXIT'));
        else accept(result);
      });
    });
  }
  async #retire(session: Session) {
    if (session.retiring) return session.retired;
    session.retiring = true; session.state = 'STOPPING'; session.diagnostic = undefined; session.child = undefined;
    // Only the private directory allocated above is eligible for recursive removal.
    if (dirname(session.scratch) !== resolve(scratchDirectory('preview')) || !basename(session.scratch).startsWith('aigame-player-diagnostic-')) session.errorCode ??= 'PLAYER_DIAGNOSTIC_SCRATCH_OWNER';
    else try { await rm(session.scratch, { recursive: true, force: true }); } catch { session.errorCode ??= 'PLAYER_DIAGNOSTIC_SCRATCH_CLEANUP'; }
    session.state = 'CLOSED';
    session.retire();
  }
  async #stop(session: Session, force = false) {
    if (session.state === 'CLOSED') return;
    session.cancel = true; session.state = 'STOPPING';
    if (force || session.version === v1) {
      session.diagnostic?.detach();
      if (session.worker) void session.worker.terminate();
      if (session.child && session.child.exitCode === null && session.child.signalCode === null) session.forced = session.child.kill() || session.forced;
      await this.#waitRetired(session); return;
    }
    if (!session.stopAttempt) {
      session.stopAttempt = (async () => {
        if (session.worker) void session.worker.terminate();
        else if (session.child) {
          if (!(session.diagnostic instanceof NativePlayerControlClient)) throw error('PLAYER_CONTROL_UNAVAILABLE');
          // A prior stop may have witnessed teardown but timed out observing exit.
          // Continue observing that owned process; do not send a second close.
          if (session.diagnostic.closeWitness === null) await session.diagnostic.requestClose();
        }
        await this.#waitRetired(session);
        if (session.playerOwner !== null && !session.graceful) throw error('PLAYER_CONTROL_EXIT_UNPROVEN');
      })();
    }
    const attempt = session.stopAttempt;
    try { await attempt; }
    catch (cause) {
      session.errorCode = cause instanceof ProjectError ? cause.code : 'PLAYER_DIAGNOSTIC_STOP';
      throw cause;
    } finally { if (session.stopAttempt === attempt) session.stopAttempt = undefined; }
  }
  async #waitRetired(session: Session) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([session.retired, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(error('PLAYER_DIAGNOSTIC_STOP_PENDING')), 5000); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
}
