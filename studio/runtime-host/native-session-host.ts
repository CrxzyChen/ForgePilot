import {SCRIPT_DEBUG_WORLD,admitWorldCandidate,type WorldCandidate} from '../contracts/script-debug-world.ts';
import {admitDebugProgressCandidate,type ScriptDebugProgressCandidate} from '../contracts/script-debug-progress.ts';
import {validateSaveEvolutionDebugSelection} from '../contracts/save-evolution-debug.ts';
import type {NativeRunLoopAdmission} from './native-project-session.ts';
import type {RunLoopFrontier,RunLoopInput} from './adapters/native-run-loop-session-client.ts';
import type { SessionScheduleAction, SessionScheduleSelection } from './native-session-schedule.ts';
import type {
  HostPresentationDecoders,
  HostSaveReceipt,
  HostLoadReceipt,
} from '../contracts/host-presentation.ts';
import type { SessionObservation } from '../contracts/session-projection-ports.ts';
import type { NativeCommitFrontier, NativeCommitLedgerReport, NativeCommitObservation, NativeObservedRenderSnapshot } from '../contracts/native-commit-ledger.ts';
import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { Worker } from 'node:worker_threads';
import {
  copyNativeObservationObjects,
  type NativeObjectObservation,
} from '../resource-validation/native-object-observation.ts';
import {
  copyNativeObservationKeys,
  copyNativeObservationIdentity,
  type NativeObservationKey,
  type NativeObservationIdentity,
  type NativeComponentObservation,
} from '../resource-validation/native-component-observation.ts';
import { NativeWorkerPool } from './native-worker-pool.ts';
import type { NativeAnimationPoseRequest, NativeAnimationPoseObservation } from '../contracts/native-animation-pose.ts';
import { copyNativeAnimationPoseRequests } from '../resource-validation/native-animation-pose.ts';
import { takeNativePipeChunk } from './native-pipe-chunk.ts';
import { decodeNativeHostReply } from './native-host-reply.ts';
import { DeferredRenderCut } from './deferred-render-cut.ts';
import type { NativeSaveConfiguration } from './native-persistent-save.ts';
import { resolve } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { spawnNativeWorkerPipes } from './spawn-native-worker-pipes.ts';
import type { NativeWorkerPipes, NativePipeWork } from './worker-native-pipe-process.ts';
import { ProjectError } from '../contracts/project.ts';
import type {
  NativeAdvance,
  NativeAdvanceSummary,
  NativeInput,
} from '../contracts/session-data.ts';
import { type NativeHostPresentation } from '../contracts/host-presentation.ts';
import {
  RUNTIME_PROTOCOL_VERSION,
} from '../contracts/runtime-session-protocol.ts';

export type NativeRunLoopConsumer = {commit(value:NativeRunLoopAdmission):void;paused(value:unknown):void;failed(error:ProjectError):void};

type HostMessage =
  | {kind:'script-debug';value:import('../contracts/script-debug.ts').ScriptDebugSnapshot}
  | {kind:'run-loop-boundary';through:number;reason:'paused'|'step'|'closed'|'automatic';pause?:unknown}
  | {kind:'run-loop-failed';error:{code:string;message:string};commitLedger?:NativeCommitLedgerReport}
  | { kind: 'native-start'; pipes?: NativeWorkerPipes }
  | { kind: 'native-kill' }
  | { kind: 'native-write'; frame: string }
  | { kind: 'native-data-ack'; bytes: number }
  | {
      kind: 'reply' | 'run-loop-commit';
      serial?: number;
      id: number;
      value?: unknown;
      nativeFrame?: string;
      tick: number;
      presentation?: NativeHostPresentation;
      commitObservation?: NativeCommitObservation;
      pipeWork?: NativePipeWork;
      metadata?: {
        uiCatalog?: import('../contracts/compiled-project.ts').NativeUiCatalog;
        pid?: number;
        scenePath: string;
        seed: number;
        inputActions: Record<string, string>;
        persistenceEnabled: boolean;
        sceneId?: string;
      };
      error?: { code: string; message: string; details?: unknown };
    };

type Pending = {
  op: string;
  deferRender?: boolean;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  kind: 'ordinary'|'release'|'retirement';
  timer?: ReturnType<typeof setTimeout>;
};
export const NATIVE_HOST_LIMITS = Object.freeze({
  maxYoungGenerationSizeMb: 8,
  maxOldGenerationSizeMb: 512,
  stackSizeMb: 8,
});
const idleWorkers = new NativeWorkerPool();
export type NativeHostClosePolicy = 'retain-compiler' | 'retire-compiler';

/** Owns a worker lease and native process. Close releases the process and session;
 * a fully disposed compiler worker may enter the bounded idle pool. */
export class NativeSessionHost {
  readonly #scriptDebug:boolean;
  #scriptDebugObserver:((value:import('../contracts/script-debug.ts').ScriptDebugSnapshot)=>void)|undefined;
  installScriptDebugObserver(observer:(value:import('../contracts/script-debug.ts').ScriptDebugSnapshot)=>void){if(!this.#scriptDebug||this.#scriptDebugObserver)throw new ProjectError('SCRIPT_DEBUG_SELECTION','One source observer per selected session.');this.#scriptDebugObserver=observer;}
  captureDebugWorld(stop:number){if(!this.#scriptDebug)throw new ProjectError('SCRIPT_DEBUG_SELECTION','Source debugger not selected.');return this.#send('captureDebugWorld',[stop]) as Promise<import('../contracts/script-debug-world.ts').WorldCapture>;}
  captureDebugProgress(stop:number){if(!this.#scriptDebug)throw new ProjectError('SCRIPT_DEBUG_SELECTION','Source debugger not selected.');return this.#send('captureDebugProgress',[stop]) as Promise<import('../contracts/script-debug-save.ts').ScriptProgressCapture>;}
  scriptDebug(command:Record<string,unknown>){if(!this.#scriptDebug)throw new ProjectError('SCRIPT_DEBUG_SELECTION','Source debugger not selected.');return this.#send('scriptDebug',[command]) as Promise<import('../contracts/script-debug.ts').ScriptDebugView>;}

  readonly #runLoop: boolean;
  #runLoopSerial=0;
  #runLoopAck=0;
  #runLoopConsumer: {commit(value:NativeRunLoopAdmission):void;paused(value:unknown):void;failed(error:ProjectError):void}|undefined;
  #runLoopRetirement: import('./native-project-session.ts').NativeProjectSession['runLoopRetirement'];
  get runLoopEnabled(){return this.#runLoop;}
  get runLoopRetirement(){return this.#runLoopRetirement?structuredClone(this.#runLoopRetirement):undefined;}
  installRunLoopConsumer(consumer: NativeRunLoopConsumer) {
    if(!this.#runLoop||this.#runLoopConsumer||this.#closed)throw new ProjectError('NATIVE_RUN_CONSUMER','Install one consumer on the selected run-loop host.');
    this.#runLoopConsumer=consumer;
  }
  #ackRunLoop(){
    if(this.#runLoopSerial>this.#runLoopAck){this.#worker!.postMessage({kind:'run-loop-ack',through:this.#runLoopSerial});this.#runLoopAck=this.#runLoopSerial;}
  }
  #synchronous(value:unknown){
    if(value&&typeof(value as {then?:unknown}).then==='function'){
      if(value instanceof Promise)void value.catch(()=>{});
      throw new ProjectError('NATIVE_RUN_CONSUMER','Run-loop consumer must complete synchronously before credit.');
    }
  }
  readonly #collectCommitLedger: boolean;
  readonly #progressCandidate: boolean;
  #commitLedger: NativeCommitLedgerReport | undefined;
  #commitObservation: NativeCommitObservation | undefined;
  get commitLedger() { return this.#commitLedger ? structuredClone(this.#commitLedger) : undefined; }
  commitFrontier(): Promise<NativeCommitFrontier | undefined> {
    return this.#collectCommitLedger
      ? this.#send('commitFrontier', []) as Promise<NativeCommitFrontier | undefined>
      : Promise.resolve(undefined);
  }
  #worker: Worker | undefined;
  readonly #root: string;
  readonly #executable: string;
  #child: ChildProcess | undefined;
  #nativePipes = false;
  #childClosed: Promise<void> = Promise.resolve();
  #pending = new Map<number, Pending>();
  #next = 1;
  #bridgeBytes = 0;
  readonly #pipeWork = {
    pipeChunks: 0,
    pipeBytes: 0,
    pipeCopiedBytes: 0,
    pipeDirectBytes: 0,
  };
  #tick = 0;
  #closing: Promise<void> | undefined;
  #terminating: Promise<void> | undefined;
  #releasing = false;
  readonly #poolKey: string;
  #closed = false;
  #workerExited = false;
  #metadata:
    | {
        uiCatalog?: import('../contracts/compiled-project.ts').NativeUiCatalog;
        pid?: number;
        scenePath: string;
        seed: number;
        inputActions: Record<string, string>;
        persistenceEnabled: boolean;
        sceneId?: string;
      }
    | undefined;
  #presentation: NativeHostPresentation | undefined;
  #renderCut: DeferredRenderCut<NonNullable<HostPresentationDecoders['render']['payload']>> | undefined;
  #presentationFailure: ProjectError | undefined;
  get presentationFailure() { return this.#presentationFailure; }
  readonly #render: HostPresentationDecoders['render'];
  readonly #audio: HostPresentationDecoders['audio'];
  readonly #uiState: HostPresentationDecoders['uiState'];
  uiStateSnapshot(document: string) {
    return this.#uiState.snapshot(document);
  }
  takeUiStateChanges() {
    return this.#uiState.drain();
  }
  get uiStateWork() {
    return this.#presentation?.uiStateWork;
  }
  readonly #ready: Promise<unknown>;
  private constructor(
    root: string,
    executable: string,
    options: {
      runLoop?: {version:'native-run-loop/1'};
      scriptDebug?:'native-script-debug/1';
      saveEvolutionDebug?:'native-save-evolution-source-debug/1';
      debugProgress?:ScriptDebugProgressCandidate;
      worldDebug?:typeof SCRIPT_DEBUG_WORLD;debugWorld?:WorldCandidate;
      observe?: boolean;
      observeTiming?: boolean;
      collectCommitLedger?: boolean;
      observeSystemCost?: boolean;
      observeResourceCost?: boolean;
      observeResourceDecode?: boolean;
      observeSdkAccess?: boolean;
      observeSdkSpatial?: boolean;
      render?: boolean;
      componentObservation?:
        | 'presentation-components/1'
        | 'presentation-components/2'
        | 'presentation-components/3'
        | 'presentation-components/4'
    | 'presentation-audio2-components/1';
      seed?: number;
      scene?: string;
      manifestPath?: string;
      sceneId?: string;
      persistence?: NativeSaveConfiguration;
      /** Trusted deployment resources, never project or SDK arguments. */
      compilerBackend?: NativeUiCompilerBackendV2;
    },
    poolKey: string,
    ports: { workerUrl: URL; decoders(): HostPresentationDecoders },
    reused?: Worker,
  ) {
    this.#root = root;
    this.#progressCandidate=options.debugProgress!==undefined||options.debugWorld!==undefined;
    this.#scriptDebug=options.scriptDebug!==undefined;
    this.#runLoop = options.runLoop !== undefined;
    this.#collectCommitLedger = options.collectCommitLedger === true;
    this.#executable = executable;
    this.#poolKey = poolKey;
    const decoders = ports.decoders();
    this.#render = decoders.render;
    this.#audio = decoders.audio;
    this.#uiState = decoders.uiState;
    this.#worker =
      reused ??
      new Worker(ports.workerUrl, {
        execArgv: [],
        resourceLimits: NATIVE_HOST_LIMITS,
        workerData: { root, executable, options },
      });
    this.#ready = this.#pendingPromise(0);
    this.#worker.on('message', (message) => this.#message(message));
    this.#worker.on('error', (error) => {
      void this.#stop(
        new ProjectError('NATIVE_HOST_WORKER_FAILED', error.message),
      );
    });
    this.#worker.on('exit', (code) => {
      this.#workerExited = true;
      if (!this.#closed)
        void this.#stop(
          new ProjectError('NATIVE_HOST_WORKER_EXIT', `Worker exited ${code}.`),
        );
    });
    if (reused) this.#worker.postMessage({ kind: 'reopen' });
  }
  static async open(
    root: string,
    executable: string,
    options: {
      runLoop?: {version:'native-run-loop/1'};
      scriptDebug?:'native-script-debug/1';
      saveEvolutionDebug?:'native-save-evolution-source-debug/1';
      debugProgress?:ScriptDebugProgressCandidate;
      worldDebug?:typeof SCRIPT_DEBUG_WORLD;debugWorld?:WorldCandidate;
      observe?: boolean;
      observeTiming?: boolean;
      collectCommitLedger?: boolean;
      observeSystemCost?: boolean;
      observeResourceCost?: boolean;
      observeResourceDecode?: boolean;
      observeSdkAccess?: boolean;
      observeSdkSpatial?: boolean;
      render?: boolean;
      componentObservation?:
        | 'presentation-components/1'
        | 'presentation-components/2'
        | 'presentation-components/3'
        | 'presentation-components/4'
    | 'presentation-audio2-components/1';
      seed?: number;
      scene?: string;
      /** Trusted scene catalog selection; not a game-supplied path. */
      manifestPath?: string;
      /** Semantic selection from scripts/scenes.json, resolved in Worker. */
      sceneId?: string;
      signal?: AbortSignal;
      /** Host-selected storage namespace, not project configuration. */
      persistence?: NativeSaveConfiguration;
      /** Trusted deployment resources, never project or SDK arguments. */
      compilerBackend?: NativeUiCompilerBackendV2;
    } = {},
    ports: { workerUrl: URL; decoders(): HostPresentationDecoders },
  ) {
    if (options.signal?.aborted)
      throw new ProjectError(
        'NATIVE_LIFECYCLE_CANCELLED',
        'Opening cancelled.',
      );
    if (options.sceneId !== undefined && options.manifestPath !== undefined)
      throw new ProjectError(
        'NATIVE_SCENE_SELECTION_CONFLICT',
        'Select a scene ID or an explicit manifest, not both.',
      );
    if(options.runLoop !== undefined && options.runLoop?.version!=='native-run-loop/1')
      throw new ProjectError('NATIVE_RUN_LOOP_SELECTION','Unknown run-loop version.');
    if(options.scriptDebug!==undefined&&(options.scriptDebug!=='native-script-debug/1'||options.runLoop))throw new ProjectError('SCRIPT_DEBUG_SELECTION','Select source debugging independently of run-loop streaming.');
    validateSaveEvolutionDebugSelection(options.saveEvolutionDebug,options.scriptDebug);
    const config = {
      scriptDebug:options.scriptDebug,
      saveEvolutionDebug:options.saveEvolutionDebug,
      worldDebug:options.worldDebug,debugWorld:options.debugWorld?structuredClone(admitWorldCandidate(options.debugWorld)):undefined,
      debugProgress:options.debugProgress?structuredClone(admitDebugProgressCandidate(options.debugProgress)):undefined,
      runLoop:options.runLoop?{version:'native-run-loop/1' as const}:undefined,
      compilerBackend: options.compilerBackend
        ? { ...options.compilerBackend }
        : undefined,
      observeTiming: options.observeTiming,
      collectCommitLedger: options.collectCommitLedger,
      observeSystemCost: options.observeSystemCost,
      observeResourceCost: options.observeResourceCost,
      observeResourceDecode: options.observeResourceDecode,
      observeSdkAccess: options.observeSdkAccess,
      observeSdkSpatial: options.observeSdkSpatial,
      observe: options.observe,
      render: options.render,
      componentObservation: options.componentObservation,
      seed: options.seed,
      scene: options.scene,
      manifestPath: options.manifestPath,
      sceneId: options.sceneId,
      persistence: options.persistence
        ? {
            root: resolve(options.persistence.root),
            gameId: options.persistence.gameId,
          }
        : undefined,
    };
    const poolKey = JSON.stringify([
      ports.workerUrl.href,
      root,
      executable,
      {...config,debugProgress:undefined,debugWorld:undefined},
    ]);
    if(options.debugProgress&&(options.scriptDebug!=='native-script-debug/1'||options.saveEvolutionDebug!=='native-save-evolution-source-debug/1'))throw new ProjectError('SCRIPT_DEBUG_PROGRESS_SELECTION','Progress load requires the explicit evolution source-debug composition.');
    const reused = options.debugProgress||options.debugWorld?undefined:await idleWorkers.take(poolKey);
    const host = new NativeSessionHost(
      root,
      executable,
      config,
      poolKey,
      ports,
      reused,
    );
    const cancel = () => {
      void host.close();
    };
    options.signal?.addEventListener('abort', cancel, { once: true });
    try {
      if (options.signal?.aborted) cancel();
      host.#metadata = (await host.#ready) as {
        uiCatalog?: import('../contracts/compiled-project.ts').NativeUiCatalog;
        pid?: number;
        scenePath: string;
        seed: number;
        inputActions: Record<string, string>;
        persistenceEnabled: boolean;
      };
      return host;
    } catch (error) {
      await host.close();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancel);
    }
  }
  get tick() {
    return this.#tick;
  }
  get seed() {
    return this.#metadata!.seed;
  }
  get scenePath() {
    return this.#metadata!.scenePath;
  }
  get uiCatalog() {
    return structuredClone(this.#metadata?.uiCatalog);
  }
  get selectedSceneId() {
    return this.#metadata?.sceneId;
  }
  get identity() {
    return this.#presentation
      ? structuredClone(this.#presentation.identity)
      : undefined;
  }
  get renderDiagnostic() {
    return this.#presentation?.diagnostic
      ? { ...this.#presentation.diagnostic }
      : undefined;
  }
  get renderWork() {
    return { ...(this.#presentation?.work ?? { convertedObjects: 0 }) };
  }
  inputType(action: string) {
    return this.#metadata?.inputActions[action];
  }
  projectInputTypes(actions: string[]): Promise<Record<string, string>> {
    return this.#send('projectInputTypes', [actions]) as Promise<Record<string, string>>;
  }
  get persistenceEnabled() {
    return this.#metadata?.persistenceEnabled === true;
  }
  // Snapshot envelopes copy only validated scalar identity fields.
  // The public identity getter retains its full detached observation contract.
  #snapshotIdentity() {
    const identity = this.#presentation?.identity;
    return identity
      ? { session: identity.session, revision: identity.revision, tick: identity.tick }
      : undefined;
  }
  renderSnapshot(
    generation: number,
    sequence: number,
  ): NativeObservedRenderSnapshot | undefined {
    const identity = this.#snapshotIdentity(), cut = this.#renderCut,
      payload = this.#render.payload;
    if (this.#closed || this.#presentationFailure || !identity || (!payload && !cut)) return undefined;
    return Object.freeze({
      protocolVersion: RUNTIME_PROTOCOL_VERSION,
      kind: 'render.snapshot',
      sessionId: identity.session as `session:${string}`,
      generation,
      sequence,
      tick: identity.tick,
      ...(this.#commitObservation ? { commitObservation: this.#commitObservation } : {}),
      // Capture this cut, never the mutable host slot. Ordinary publication
      // consumes it after posting the next RPC; explicit reads admit it now.
      get payload() { return cut ? cut.read() : payload!; },
    });
  }
  audioSnapshot() {
    const identity = this.#snapshotIdentity();
    if (this.#closed || !identity || !this.#audio.payload) return undefined;
    return Object.freeze({
      session: identity.session,
      revision: identity.revision,
      tick: identity.tick,
      payload: this.#audio.payload,
    });
  }
  get audioWork() {
    return this.#presentation?.audioWork
      ? { ...this.#presentation.audioWork }
      : undefined;
  }
  get pid() {
    return this.#metadata?.pid;
  }
  get residency() {
    return {
      worker: this.#workerExited ? 0 : 1,
      native: this.#child ? 1 : 0,
      requests: this.#pending.size,
    };
  }
  /** Cumulative pipe handoff work; no payloads or live transport references. */
  get transportWork() {
    return { ...this.#pipeWork };
  }
  #pendingPromise(id: number, op = 'open', deferRender = false, kind: Pending['kind'] = 'ordinary') {
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        void this.#stop(
          new ProjectError(
            'NATIVE_HOST_TIMEOUT',
            'Native host operation timed out.',
          ),
        );
      }, this.#scriptDebug&&op!=='open'&&op!=='scriptDebug'?330_000:30_000);
      this.#pending.set(id, { resolve, reject, timer, op, deferRender, kind });
    });
  }
  #send(op: string, args: unknown[], internal = false, deferRender = false) {
    if (this.#presentationFailure && ['advance', 'advanceSummary', 'advancePersistent'].includes(op))
      return Promise.reject(this.#presentationFailure);
    if (this.#closed || (this.#releasing && !internal))
      return Promise.reject(
        new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Native host closed.'),
      );
    const kind:Pending['kind']=this.#runLoop&&op==='dispose'?'retirement':this.#runLoop&&op==='runLoopInput'&&args[1]===true?'release':'ordinary';
    if ([...this.#pending.values()].filter(p=>p.kind===kind).length >= (kind==='retirement'?1:kind==='release'?256:16)){
      const error=new ProjectError('NATIVE_LIFECYCLE_QUEUE_LIMIT','Native host queue full.');
      if(kind==='release')void this.#stop(error);
      return Promise.reject(error);
    }
    const id = this.#next++;
    const result = this.#pendingPromise(id, op, deferRender, kind);
    try {
      this.#worker!.postMessage({ kind: 'request', id, op, args });
    } catch (error) {
      const pending = this.#pending.get(id)!;
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(error);
    }
    return result;
  }
  advance(
    frames: NativeInput[][],
    persistence?: import('../contracts/session-data.ts').NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
  ) {
    return this.#send('advance', [
      frames,
      persistence,
      persistenceBoundary,
    ]) as Promise<NativeAdvance>;
  }
  #requireRunLoopConsumer(){
    if(!this.#runLoop||!this.#runLoopConsumer)throw new ProjectError('NATIVE_RUN_CONSUMER','No run-loop consumer is installed.');
  }
  resumeRunLoop(){this.#requireRunLoopConsumer();return this.#send('runLoopResume',[]) as Promise<RunLoopFrontier>;}
  prepareRunLoop(){this.#requireRunLoopConsumer();return this.#send('runLoopPrepare',[]) as Promise<RunLoopFrontier>;}
  serviceRunLoopPersistence(){this.#requireRunLoopConsumer();return this.#send('runLoopPersistence',[]) as Promise<import('./native-project-session.ts').NativeRunLoopPersistenceReport>;}
  pauseRunLoop(){this.#requireRunLoopConsumer();return this.#send('runLoopPause',[]) as Promise<RunLoopFrontier>;}
  stepRunLoop(){this.#requireRunLoopConsumer();return this.#send('runLoopStep',[]) as Promise<NativeRunLoopAdmission|undefined>;}
  queueRunLoopInput(input:NativeInput,release=false,targetTick?:number){
    this.#requireRunLoopConsumer();
    if(release && !(input.phase==='released'&&input.value===false) && !(input.phase==='value'&&input.value===0))
      return Promise.reject(new ProjectError('NATIVE_RUN_RELEASE','Release reserve requires false or zero.'));
    return this.#send('runLoopInput',[input,release,targetTick]) as Promise<RunLoopInput>;
  }
  cancelRunLoopInputs(){this.#requireRunLoopConsumer();return this.#send('runLoopCancelInputs',[]) as Promise<RunLoopInput[]>;}
  runLoopState(){this.#requireRunLoopConsumer();return this.#send('runLoopState',[]) as Promise<{
    native:{dispatchedRequests:number;dispatchedBytes:number;receivedBytes:number};
    delivery:Record<string,number>;pause:unknown;
  }>;}
  advanceSummary(
    frames: NativeInput[][],
    persistence?: import('../contracts/session-data.ts').NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
    presentation?: 'next-publication/1',
    schedule?: SessionScheduleSelection,
  ) {
    if (presentation !== undefined && presentation !== 'next-publication/1')
      return Promise.reject(new ProjectError('NATIVE_HOST_PRESENTATION_SELECTION', 'Invalid presentation boundary.'));
    if (presentation && (frames.length !== 1 || frames[0]!.length !== 0 || persistence !== undefined || persistenceBoundary !== undefined))
      return Promise.reject(new ProjectError('NATIVE_HOST_PRESENTATION_SELECTION', 'Only an input-free single Tick may defer presentation.'));
    return this.#send('advanceSummary', [
      frames,
      persistence,
      persistenceBoundary,
      schedule,
    ], false, presentation === 'next-publication/1') as Promise<NativeAdvanceSummary>;
  }
  checkpoint() {
    return this.#send('checkpoint', []);
  }
  resourceDecodeCost() {
    return this.#send('resourceDecodeCost', []) as Promise<
      import('./native-project-session.ts').NativeProjectSession['resourceDecodeCost']
    >;
  }

  resourceCost() {
    return this.#send('resourceCost', []) as Promise<
      import('./native-project-session.ts').NativeProjectSession['resourceCost']
    >;
  }
  sourceWork() {
    return this.#send('sourceWork', []) as Promise<
      import('./native-project-session.ts').NativeProjectSession['sourceWork']
    >;
  }
  scheduleControl(action: SessionScheduleAction): Promise<void> {
    return this.#send('scheduleControl', [action]) as Promise<void>;
  }
  advancePersistent(frames: NativeInput[][], schedule?: SessionScheduleSelection) {
    return this.#send('advancePersistent', [frames, schedule]) as Promise<
      import('../contracts/session-data.ts').NativePersistentAdvance
    >;
  }
  savePersistent(slot: string) {
    return this.#send('savePersistent', [slot]) as Promise<HostSaveReceipt>;
  }
  loadPersistent(slot: string) {
    return this.#send('loadPersistent', [slot]) as Promise<HostLoadReceipt>;
  }
  async restore(checkpoint: unknown) {
    await this.#send('restore', [checkpoint]);
  }
  observe(components: Array<{ object: string; component: string }>) {
    return this.#send('observe', [components]) as Promise<SessionObservation>;
  }
  objectPresentation(object: string) {
    return this.#send('objectPresentation', [object]);
  }
  observeAnimationPosesNative(actors: NativeAnimationPoseRequest[], expected?: NativeObservationIdentity): Promise<NativeAnimationPoseObservation> {
    try { return this.#send('observeAnimationPosesNative', [copyNativeAnimationPoseRequests(actors), copyNativeObservationIdentity(expected)]) as Promise<NativeAnimationPoseObservation>; }
    catch (error) { return Promise.reject(error); }
  }
  observeObjectsNative(
    objects: string[],
    expected?: NativeObservationIdentity,
  ): Promise<NativeObjectObservation> {
    try {
      return this.#send('observeObjectsNative', [
        copyNativeObservationObjects(objects),
        copyNativeObservationIdentity(expected),
      ]) as Promise<NativeObjectObservation>;
    } catch (error) {
      return Promise.reject(error);
    }
  }
  observeNative(
    components: NativeObservationKey[],
    expected?: NativeObservationIdentity,
  ): Promise<NativeComponentObservation> {
    try {
      return this.#send('observeNative', [
        copyNativeObservationKeys(components),
        copyNativeObservationIdentity(expected),
      ]) as Promise<NativeComponentObservation>;
    } catch (error) {
      return Promise.reject(error);
    }
  }
  #message(message: HostMessage) {
    if (this.#closed) return;
    switch (message.kind) {
      case 'script-debug':
        if(!this.#scriptDebug)throw Error('SCRIPT_DEBUG_UNSELECTED');
        this.#scriptDebugObserver?.(message.value);return;
      case 'native-start': {
        if (this.#child) {
          void this.#stop(
            new ProjectError(
              'NATIVE_HOST_PROTOCOL',
              'Duplicate native process.',
            ),
          );
          return;
        }
        let child: ChildProcess;
        try {
        if(message.pipes && message.pipes.version!==((this.#runLoop||this.#scriptDebug)?'native-worker-pipes/2':'native-worker-pipes/1'))
          throw new ProjectError('NATIVE_HOST_PIPE_SELECTION','Pipe version does not match trusted host selection.');
        child = message.pipes ? spawnNativeWorkerPipes(this.#executable, this.#root, message.pipes, this.#scriptDebug?['--script-debug']:this.#runLoop?['--run-loop']:[]) : spawn(this.#executable, this.#scriptDebug?['--script-debug']:this.#runLoop?['--run-loop']:[], {
          cwd: this.#root,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            SystemRoot: process.env.SystemRoot,
            WINDIR: process.env.WINDIR,
            NODE_ENV: 'production',
          },
        });
        this.#nativePipes = message.pipes !== undefined;
        } catch (error) {
          this.#worker!.postMessage({ kind: 'native-error', message: String(error) });
          this.#worker!.postMessage({ kind: 'native-close', code: -1, signal: null });
          return;
        }
        this.#child = child;
        this.#childClosed = new Promise((resolve) =>
          child.once('close', (code, signal) => {
            this.#child = undefined;
            if (!this.#closed)
              this.#worker!.postMessage({ kind: 'native-close', code, signal });
            resolve();
          }),
        );
        child.on('error', (error) => {
          if (!this.#closed)
            this.#worker!.postMessage({
              kind: 'native-error',
              message: error.message,
            });
        });
        child.stdin?.on('error', (error) => {
          if (!this.#closed)
            this.#worker!.postMessage({
              kind: 'native-stdin-error',
              message: error.message,
            });
        });
        for (const stream of ['stdout', 'stderr'] as const)
          child[stream]?.on('data', (chunk: Buffer) => {
            if (!this.#closed) {
              this.#bridgeBytes += chunk.byteLength;
              if (this.#bridgeBytes >= 1024 * 1024) {
                child.stdout?.pause();
                child.stderr?.pause();
              }
              // This private pipe has one consumer. Relinquish its owned chunk;
              // slabs and non-exclusive views retain the exact-size copy path.
              const data = takeNativePipeChunk(chunk);
              this.#pipeWork.pipeChunks++;
              this.#pipeWork.pipeBytes += chunk.byteLength;
              if (data.buffer === chunk.buffer)
                this.#pipeWork.pipeDirectBytes += chunk.byteLength;
              else this.#pipeWork.pipeCopiedBytes += chunk.byteLength;
              this.#worker!.postMessage(
                {
                  kind: 'native-data',
                  stream,
                  data,
                },
                [data.buffer],
              );
            }
          });
        this.#worker!.postMessage({ kind: 'native-pid', pid: child.pid });
        break;
      }
      case 'native-data-ack':
        if (
          !Number.isSafeInteger(message.bytes) ||
          message.bytes < 0 ||
          message.bytes > this.#bridgeBytes
        ) {
          void this.#stop(
            new ProjectError(
              'NATIVE_HOST_PROTOCOL',
              'Invalid stream acknowledgement.',
            ),
          );
          return;
        }
        this.#bridgeBytes -= message.bytes;
        if (this.#bridgeBytes < 512 * 1024) {
          this.#child?.stdout?.resume();
          this.#child?.stderr?.resume();
        }
        break;
      case 'native-write':
        this.#child?.stdin?.write(message.frame);
        break;
      case 'native-kill':
        this.#child?.kill();
        break;
      case 'run-loop-boundary': {
        try{
          if(!this.#runLoop||(!this.#runLoopConsumer&&message.through!==0)||message.through!==this.#runLoopSerial||
            !['paused','step','closed','automatic'].includes(message.reason))throw new ProjectError('NATIVE_RUN_BOUNDARY','Invalid publication boundary.');
          this.#ackRunLoop();
          if(message.reason==='automatic')this.#synchronous(this.#runLoopConsumer!.paused(message.pause));
        }catch(error){void this.#stop(error instanceof ProjectError?error:new ProjectError('NATIVE_RUN_BOUNDARY',String(error)));}
        break;
      }
      case 'run-loop-failed':
        if(message.commitLedger)this.#commitLedger=message.commitLedger;
        void this.#stop(new ProjectError(message.error.code,message.error.message));break;
      case 'run-loop-commit':
      case 'reply': {
        if (this.#nativePipes) {
          const work = message.pipeWork;
          if (!work || Object.keys(work).sort().join(',') !== Object.keys(this.#pipeWork).sort().join(',') ||
              !Object.entries(work).every(([key, value]) => Number.isSafeInteger(value) && value >= this.#pipeWork[key as keyof NativePipeWork]) ||
              work.pipeDirectBytes + work.pipeCopiedBytes !== work.pipeBytes) {
            void this.#stop(new ProjectError('NATIVE_HOST_PROTOCOL', 'Invalid native pipe work.'));
            return;
          }
          Object.assign(this.#pipeWork, work);
        }
        const stream=message.kind==='run-loop-commit';
        if(stream&&(!this.#runLoop||!this.#runLoopConsumer||message.id!==0||message.serial!==this.#runLoopSerial+1||message.error)){
          void this.#stop(new ProjectError('NATIVE_RUN_STREAM_ORDER','Unexpected run-loop publication.'));return;
        }
        const pending:Pending|undefined = stream ? {
          op:'runLoopCommit',kind:'ordinary',resolve:value=>{
            const commit=value as NativeRunLoopAdmission;
            if(!commit||commit.serial!==message.serial||commit.summary?.next_tick!==message.tick)
              throw new ProjectError('NATIVE_RUN_STREAM_ORDER','Commit does not match the publication cut.');
            this.#runLoopSerial=message.serial!;
            this.#synchronous(this.#runLoopConsumer!.commit(commit));
            if(this.#runLoopSerial-this.#runLoopAck>=16)this.#ackRunLoop();
          },reject:error=>{void this.#stop(error instanceof ProjectError?error:new ProjectError('NATIVE_RUN_CONSUMER',String(error)));},
        } : this.#pending.get(message.id);
        if (!pending) {
          void this.#stop(
            new ProjectError(
              'NATIVE_HOST_PROTOCOL',
              'Unexpected worker reply.',
            ),
          );
          return;
        }
        clearTimeout(pending.timer);
        if(!stream)this.#pending.delete(message.id);
        if (message.error)
          pending.reject(
            new ProjectError(
              message.error.code,
              message.error.message,
              message.error.details,
            ),
          );
        else {
          try {
            const value = decodeNativeHostReply(pending.op, message);
            if (this.#collectCommitLedger && message.commitObservation)
              this.#commitObservation = Object.freeze({ ...message.commitObservation });
            // Drain before accepting another cut, even when no consumer read
            // the previous snapshot. A failed cut must not erase the current
            // already-issued authority receipt: resolve/account that receipt
            // and expose presentationFailure to its execution owner.
            try { this.#renderCut?.read(); } catch { /* retained below */ }
            if (message.presentation) {
              this.#uiState.accept(
                message.presentation.uiState,
                message.presentation.identity,
              );
              this.#audio.apply(
                message.presentation.audio,
                message.presentation.identity,
              );
              if (!this.#presentationFailure) {
                const identity = copyNativeObservationIdentity({
                  session: message.presentation.identity.session,
                  revision: message.presentation.identity.revision,
                  tick: message.presentation.identity.tick,
                })!;
                if (identity.tick !== message.tick)
                  throw new ProjectError('NATIVE_HOST_PROTOCOL', 'Presentation identity does not match the committed receipt.');
                const patch = message.presentation.render;
                const apply = () => {
                  this.#render.apply(patch, identity);
                  const payload = this.#render.payload;
                  const controller = payload?.controller?.observation;
                  if (controller && (controller.session !== identity.session
                    || controller.revision !== identity.revision
                    || controller.tick !== identity.tick))
                    throw new ProjectError('NATIVE_HOST_PROTOCOL', 'Controller frame identity does not match the committed host receipt.');
                  return payload;
                };
                if (pending.deferRender && patch != null && this.#render.payload) {
                  const cut = new DeferredRenderCut(() => {
                    try {
                      const payload = apply();
                      if (!payload) throw Error('NATIVE_RENDER_CUT_EMPTY');
                      return payload;
                    } catch (cause) {
                      this.#presentationFailure = cause instanceof ProjectError ? cause :
                        new ProjectError('NATIVE_HOST_PROTOCOL', 'Invalid deferred worker presentation.');
                      // Keep the native owner alive for the already-issued
                      // receipt and commit ledger. All further advances reject.
                      this.#render.apply(null);
                      throw this.#presentationFailure;
                    } finally { if (this.#renderCut === cut) this.#renderCut = undefined; }
                  });
                  this.#renderCut = cut;
                } else apply();
              }
              this.#presentation = {
                ...message.presentation,
                render: undefined,
                audio: undefined,
                uiState: undefined,
              };
            }
            if(!pending.op.startsWith('runLoop')||stream||pending.op==='runLoopPersistence')this.#tick = message.tick;
            if (message.metadata) this.#metadata = message.metadata;
            pending.resolve(value);
          } catch (cause) {
            const error =
              cause instanceof ProjectError
                ? cause
                : new ProjectError(
                    'NATIVE_HOST_PROTOCOL',
                    'Invalid worker presentation.',
                  );
            pending.reject(error);
            void this.#stop(error);
          }
        }
        break;
      }
      default:
        void this.#stop(
          new ProjectError('NATIVE_HOST_PROTOCOL', 'Unknown worker message.'),
        );
    }
  }
  #stop(error: ProjectError): Promise<void> {
    if (this.#terminating) return this.#terminating;
    this.#closed = true;
    const consumer=this.#runLoopConsumer;this.#runLoopConsumer=undefined;
    if(consumer && error.code!=='NATIVE_LIFECYCLE_CLOSED')queueMicrotask(()=>{
      try{consumer.failed(error);}catch{/* Preserve retirement even if its consumer throws. */}
    });
    this.#renderCut?.cancel(error);
    this.#renderCut = undefined;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
    this.#presentation = undefined;
    this.#render.apply(null);
    this.#audio.clear();
    this.#uiState.clear();
    // Drain paused pipes so ChildProcess.close can complete even if the worker
    // died before acknowledging its outstanding stream chunks.
    this.#child?.stdout?.resume();
    this.#child?.stderr?.resume();
    this.#child?.kill();
    let workerRetirement: Promise<number> | undefined;
    try { workerRetirement = this.#worker?.terminate(); }
    catch (cause) { workerRetirement = Promise.reject(cause); }
    const terminating = Promise.allSettled([
      workerRetirement,
      this.#childClosed,
    ]).then(results => {
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') {
        // Keep the worker owner, but not a permanently rejected attempt. An
        // explicit close may retry after all other retirement has drained.
        if (this.#terminating === terminating) this.#terminating = undefined;
        throw failed.reason;
      }
      this.#workerExited = true;
      this.#worker?.removeAllListeners('message');
      this.#worker?.removeAllListeners('error');
      this.#worker?.removeAllListeners('exit');
      this.#worker = undefined;
      this.#bridgeBytes = 0;
    });
    this.#terminating = terminating;
    return terminating;
  }
  static get poolResidency() {
    return idleWorkers.residency;
  }
  static shutdownIdleWorkers() {
    return idleWorkers.shutdown();
  }
  async #releaseIdle(retire = false): Promise<void> {
    try {
      const receipt = (await this.#send('dispose', [], true)) as {
        transport: Record<string, number>;
        observation: unknown;
        commitLedger?: NativeCommitLedgerReport;
        pipeResidency?: Record<string, number>;
        deliveryResidency?: Record<string,number>;
        runLoopRetirement?: import('./native-project-session.ts').NativeProjectSession['runLoopRetirement'];
      };
      await this.#childClosed;
      if (
        this.#closed ||
        this.#child ||
        this.#bridgeBytes !== 0 ||
        (this.#runLoop && (!receipt.deliveryResidency || Object.values(receipt.deliveryResidency).some(n=>n!==0)||this.#pending.size!==0)) ||
        (this.#nativePipes && (!receipt.pipeResidency ||
          Object.keys(receipt.pipeResidency).sort().join(',') !== 'preparing,queuedFrames,servers,sockets' ||
          Object.values(receipt.pipeResidency).some(value => value !== 0))) ||
        receipt.observation !== null ||
        (this.#collectCommitLedger && (!receipt.commitLedger?.closed ||
          receipt.commitLedger.version !== 'studio-native-commit-ledger/1')) ||
        Object.values(receipt.transport).some((value) => value !== 0)
      )
        throw new ProjectError(
          'NATIVE_HOST_DISPOSE_INVALID',
          'Worker session was not fully released.',
        );
      const worker = this.#worker!;
      // Keep the worker owner until termination is confirmed, allowing the
      // existing failed-close path to retry retirement if terminate rejects.
      if (retire) {
        this.#closed = true;
        await worker.terminate();
      }
      // Preserve Worker internal newListener/removeListener bookkeeping so a
      // later lease can resume delivery on its underlying MessagePort.
      worker.removeAllListeners('message');
      worker.removeAllListeners('error');
      worker.removeAllListeners('exit');
      this.#worker = undefined;
      this.#workerExited = true;
      this.#closed = true;
      this.#presentation = undefined;
      this.#renderCut?.cancel(new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Native host closed.'));
      this.#renderCut = undefined;
      this.#render.apply(null);
      this.#audio.clear();
      this.#uiState.clear();
      if (!retire) await idleWorkers.release(this.#poolKey, worker);
      if (this.#collectCommitLedger) this.#commitLedger = receipt.commitLedger;
      this.#runLoopRetirement=receipt.runLoopRetirement;this.#runLoopConsumer=undefined;
    } catch (error) {
      await this.#stop(
        new ProjectError('NATIVE_HOST_DISPOSE_FAILED', String(error)),
      );
      throw error;
    }
  }
  #trackClose(operation: Promise<void>) {
    const closing = operation.catch(error => {
      if (this.#closing === closing) this.#closing = undefined;
      throw error;
    });
    this.#closing = closing;
    return closing;
  }
  close(policy: NativeHostClosePolicy = 'retain-compiler') {
    if (policy !== 'retain-compiler' && policy !== 'retire-compiler')
      throw new ProjectError('NATIVE_HOST_CLOSE_POLICY', 'Unknown native host close policy.');
    if(this.#progressCandidate)policy='retire-compiler';
    if (this.#closing) return this.#closing;
    // A preview execution owner can end its compiler isolate explicitly.
    // The default still offers only fully disposed sessions to the idle cache.
    if (policy === 'retire-compiler' && !this.#collectCommitLedger && !this.#runLoop && !this.#scriptDebug)
      return this.#trackClose(this.#stop(
        new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Native host closed.'),
      ));
    if (!this.#closed && this.#metadata && (this.#pending.size === 0 || this.#runLoop)) {
      this.#releasing = true;
      return this.#trackClose(this.#releaseIdle(policy === 'retire-compiler'));
    }
    return this.#trackClose(this.#stop(
      new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Native host closed.'),
    ));
  }
}
