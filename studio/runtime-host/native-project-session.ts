import {SCRIPT_DEBUG_WORLD,admitWorldCandidate,admitWorldCapture,worldLoadReceipt,type WorldCandidate} from '../contracts/script-debug-world.ts';
import {admitSaveEvolutionDebug} from '../contracts/save-evolution-debug.ts';
import { SESSION_SCHEDULE, sessionScheduleDebt, type SessionScheduleAction, type SessionScheduleSelection } from './native-session-schedule.ts';
import {admitDebugProgressCandidate,debugProgressReceipt,type ScriptDebugProgressCandidate,type ScriptDebugProgressReceipt} from '../contracts/script-debug-progress.ts';
import {prepareScriptDebugModules} from '../compiler/native-project-loader.ts';
import type {
  ProjectionWorld,
  RenderProjectionPort,
  AudioProjectionPort,
  UiStateProjectionPort,
} from '../contracts/session-projection-ports.ts';
import type {
  NativeRenderProjectionFactories as SessionProjectionFactories,
  NativeRenderedDefinition,
  NativeControllerRenderPort,
} from '../contracts/native-render-project.ts';
import type {
  NativeInput,
  NativeAdvance,
  NativePersistentAdvance,
  Identity,
  NativeAdvanceSummary,
  NativePersistenceReceipt,
} from '../contracts/session-data.ts';
import { validNativeSdkSpatialWork } from './native-sdk-spatial-work.ts';

import { validNativeSdkAccessWork } from './native-sdk-access-work.ts';
import { validNativeWorldWork } from './native-world-work.ts';
import { validNativeBackendWork } from './native-backend-work.ts';
import { validNativeContactWork } from './native-contact-work.ts';
import { validNativeSpatialWork } from './native-spatial-work.ts';

import {
  createNativePhysicsSave,
  readNativePhysicsSave,
} from './native-physics-save.ts';
import { NativeRuntimeClient, type NativeSessionClient, type NativeProcessTransport } from './adapters/native-runtime-client.ts';
import { NativeRunLoopSessionClient, type RunLoopInput } from './adapters/native-run-loop-session-client.ts';
import { decodeCommittedPoseTransport } from './adapters/native-animation-pose-transport.ts';
import { decodeCommittedPoseBinaryTransport } from './adapters/native-pose-layout-transport.ts';
import {copyNativeAnimationPoseSelections, nativeAdvanceControllerEnvelope, validateAdvanceControllerPresentation} from '../resource-validation/native-advance-controller.ts';
import { nativePhysicsProjectionComponents } from './native-physics-projection.ts';
import {
  nativeDefinitionWork,
} from '../compiler/native-project-loader.ts';
import { prepareWithResourceCost, type NativeResourcePreparationCost } from './native-resource-preparation-cost.ts';
import { nativeCompilerWork } from '../compiler/native-module-compiler.ts';
import { resolveNativeSceneManifest } from '../compiler/native-scene-catalog.ts';
import { nativeProjectInputTypes } from '../compiler/native-project-input-types.ts';
import { ProjectError } from '../contracts/project.ts';
import {
  copyNativeObservationObjects,
  validateNativeObjectObservation,
} from '../resource-validation/native-object-observation.ts';
import {
  copyNativeObservationKeys,
  copyNativeObservationIdentity,
  validateNativeComponentObservation,
  type NativeObservationKey,
  type NativeObservationIdentity,
} from '../resource-validation/native-component-observation.ts';
import type { PlayerSaveStore } from './player-save-store.ts';
import type { NativeAnimationPoseRequest } from '../contracts/native-animation-pose.ts';
import { copyNativeAnimationPoseRequests, validateNativeAnimationPoseObservation, ownTransferredNativeAnimationPoseObservation } from '../resource-validation/native-animation-pose.ts';
import {
  projectPersistenceOutcomes,
  cancelRestoredPersistence,
} from './native-persistence-checkpoint.ts';
import {
  copyNativePersistenceDelivery,
  validNativePersistenceYield,
} from './native-persistence-input.ts';
import {
  type NativePersistenceYield,
  type NativePersistenceDelivery,
} from '../contracts/session-data.ts';
import {
  encodeNativeCheckpoint,
  readNativePersistentSave,
} from './native-persistent-save.ts';
import { validNativeTickTiming } from './native-tick-timing.ts';
import { validNativeSystemCost } from './native-system-cost.ts';
import { NativeCommitLedger } from './native-commit-ledger.ts';

function boundedInput(input: NativeInput): boolean {
  if (
    !input ||
    typeof input.action !== 'string' ||
    input.action.length > 256 ||
    !['pressed', 'released', 'value'].includes(input.phase)
  )
    return false;
  const scalar = (value: unknown) =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value));
  return (
    typeof input.value === 'boolean' ||
    scalar(input.value) ||
    (Array.isArray(input.value) &&
      [2, 3].includes(input.value.length) &&
      input.value.every(scalar))
  );
}
type OpenReceipt = Identity & {
  checkpoint?: unknown;
  object_metadata?: unknown;
  transforms2d?: unknown;
  transforms3d?: unknown;
};
function isRecordsTick(value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('world' in value)) return false;
  const world = value.world;
  return (
    !!world &&
    typeof world === 'object' &&
    !Array.isArray(world) &&
    'component_format' in world &&
    world.component_format === 'component-records/1' &&
    !('types' in world) &&
    !('enabled' in world)
  );
}
function identity(
  value: unknown,
  selection?:
    | 'presentation-components/1'
    | 'presentation-components/2'
    | 'presentation-components/3'
    | 'presentation-components/4'
    | 'presentation-audio2-components/1',
): Identity {
  const v = value as
    | (Partial<Identity> & { component_observation?: unknown })
    | null;
  if (
    !v ||
    typeof v !== 'object' ||
    v.component_observation !== selection ||
    typeof v.session !== 'string' ||
    !v.session.startsWith('session:') ||
    typeof v.revision !== 'string' ||
    !Number.isSafeInteger(v.tick) ||
    v.tick! < 0
  )
    throw new ProjectError(
      'NATIVE_LIFECYCLE_RESPONSE',
      'Invalid open/restore receipt.',
    );
  return { session: v.session, revision: v.revision, tick: v.tick! };
}

import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';

export type NativeRunLoopAdmission = {
  summary: NativeAdvanceSummary;
  inputs: RunLoopInput[];
  serial: number;
};
export type NativeRunLoopPersistenceReport = {
  receipt: 'native-run-loop-persistence/1';
  status: 'handled' | 'replaced';
  initial: Identity;
  final: Identity;
  persistence: NativePersistenceReceipt[];
  requeued: Array<{previous: RunLoopInput; current: RunLoopInput}>;
  cancelled: RunLoopInput[];
};

export class NativeProjectSession {
  scriptDebugMaps:import('../contracts/script-debug.ts').ScriptModuleMap[]|undefined;
  scriptDebugProjectRevision:string|undefined;
  #scriptDebugEvolution:import('../contracts/save-evolution-debug.ts').SaveEvolutionDebugView|undefined;
  get scriptDebugEvolution(){return this.#scriptDebugEvolution;}
  readonlyWorldMode:typeof SCRIPT_DEBUG_WORLD|undefined;
  worldLoad:import('../contracts/script-debug-world.ts').WorldLoadReceipt|undefined;
  #scriptDebugProgress:ScriptDebugProgressReceipt|undefined;
  get scriptDebugProgress(){return this.#scriptDebugProgress;}

  #commitLedger: NativeCommitLedger | undefined;
  get commitLedger() { return this.#commitLedger?.report(); }
  commitFrontier() { return this.#commitLedger?.frontier(); }
  #compilerBackend: NativeUiCompilerBackendV2 | undefined;
  #componentObservation:
    | 'presentation-components/1'
    | 'presentation-components/2'
    | 'presentation-components/3'
    | 'presentation-components/4'
    | 'presentation-audio2-components/1'
    | undefined;
  readonly #client: NativeSessionClient;
  #runLoopRetiring = false;
  #runLoopMaintaining = false;
  #runLoopPendingPersistence: NativePersistenceYield['pending'] = [];
  #runLoopClosing: Promise<void> | undefined;
  #runLoopRetirement: {admitted: NativeRunLoopAdmission[]; cancelled: RunLoopInput[]} | undefined;
  get runLoopRetirement() {return this.#runLoopRetirement ? structuredClone(this.#runLoopRetirement) : undefined;}
  get runLoopEnabled() {return this.#client instanceof NativeRunLoopSessionClient;}
  get runLoopPause() {
    return this.#client instanceof NativeRunLoopSessionClient && this.#client.pauseEvent
      ? structuredClone(this.#client.pauseEvent.result) : undefined;
  }
  readonly #root: string;
  readonly #ports: SessionProjectionFactories;
  #selectedRender = false;
  #manifestPath = 'scripts/runtime.json';
  readonly #observe: boolean;
  readonly #observeTiming: boolean;
  readonly #observeSystemCost: boolean;
  #observeResourceCost = false;
  #observeResourceDecode = false;
  #resourceCost: NativeResourcePreparationCost | undefined;
  readonly #observeSdkAccess: boolean;
  readonly #observeSdkSpatial: boolean;
  #inputActions: Record<string, 'boolean' | 'number' | 'vec2' | 'vec3'> = {};
  #seed = 0;
  #scenePath = '';
  #uiCatalog:
    | import('../contracts/compiled-project.ts').NativeUiCatalog
    | undefined;
  #projectRevision = '';
  #identity: Identity | undefined;
  #sequence = 0;
  #tail: Promise<unknown> = Promise.resolve();
  #queued = 0;
  #closed = false;
  #failed = false;
  #projection: ProjectionWorld | undefined;
  // The public restore boundary clones its caller's graph once. The projection
  // then takes ownership of that clone, so its own transfer counter alone does
  // not describe the component copies made by the session.
  #publicRestoreCopiedComponents = 0;
  #render: RenderProjectionPort | undefined;
  #audio: AudioProjectionPort | undefined;
  #uiState: UiStateProjectionPort | undefined;
  #persistenceOutcomes: NativePersistenceDelivery['inputs'] = [];
  #persistenceEnabled = false;
  #hasPhysics = false;
  #hasNavigation = false;
  #hasContactStay = false;
  #persistenceYieldVersion: NativePersistenceYield['version'] =
    'native-persistence-yield/1';
  #selectedSceneId: string | undefined;

  private constructor(
    root: string,
    executable: string,
    observe: boolean,
    observeTiming: boolean,
    observeSystemCost: boolean,
    observeSdkAccess: boolean,
    observeSdkSpatial: boolean,
    ports: SessionProjectionFactories,
    client?: NativeSessionClient,
  ) {
    this.#root = root;
    this.#ports = ports;
    this.#observe = observe;
    this.#observeTiming = observeTiming;
    this.#observeSystemCost = observeSystemCost;
    this.#observeSdkAccess = observeSdkAccess;
    this.#observeSdkSpatial = observeSdkSpatial;
    this.#client =
      client ?? new NativeRuntimeClient({ projectRoot: root, executable });
  }

  static async open(
    root: string,
    executable: string,
    options: {
      scriptDebug?: 'native-script-debug/1';
      saveEvolutionDebug?: 'native-save-evolution-source-debug/1';
      debugProgress?:ScriptDebugProgressCandidate;
      worldDebug?:typeof SCRIPT_DEBUG_WORLD;
      debugWorld?:WorldCandidate;
      observe?: boolean;
      observeTiming?: boolean;
      /** Trusted measurement selection; never a project or SDK option. */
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
      /** Trusted scene catalog composition; never a game-supplied filesystem path. */
      manifestPath?: string;
      /** Trusted catalog identity; manifestPath has already been resolved by the Worker. */
      sceneId?: string;
      signal?: AbortSignal;
      /** Trusted host composition; not part of the serialized project contract. */
      client?: NativeSessionClient;
      runLoop?: {version: 'native-run-loop/1'; transportFactory?: () => NativeProcessTransport};
      /** Installed compiler resources supplied by trusted control composition. */
      compilerBackend?: NativeUiCompilerBackendV2;
    } = {},
    ports: SessionProjectionFactories,
  ): Promise<NativeProjectSession> {
    if(options.scriptDebug!==undefined&&(options.scriptDebug!=='native-script-debug/1'||options.runLoop!==undefined))throw new ProjectError('SCRIPT_DEBUG_SELECTION','Source debugging uses the explicit resident control contract.');
    if(options.scriptDebug&&!options.client)throw new ProjectError('SCRIPT_DEBUG_SELECTION','Source debugging requires the Host-owned control transport.');
    if (options.runLoop !== undefined && options.runLoop.version !== 'native-run-loop/1')
      throw new ProjectError('NATIVE_RUN_LOOP_SELECTION', 'Unsupported native run-loop selection.');
    if (options.client && ((options.client instanceof NativeRunLoopSessionClient) !== (options.runLoop !== undefined)))
      throw new ProjectError('NATIVE_RUN_LOOP_SELECTION', 'Client must match the explicitly installed backend.');
    if (
      options.componentObservation !== undefined &&
      options.componentObservation !== 'presentation-components/1' &&
      options.componentObservation !== 'presentation-components/2' &&
      options.componentObservation !== 'presentation-components/3' &&
      options.componentObservation !== 'presentation-components/4' &&
      options.componentObservation !== 'presentation-audio2-components/1'
    )
      throw new ProjectError(
        'NATIVE_OBSERVATION_SELECTION',
        'Unsupported component observation selection.',
      );
    const compilerBackend = options.compilerBackend
      ? Object.freeze({ ...options.compilerBackend })
      : undefined;
    let resourceCost: NativeResourcePreparationCost | undefined;
    const definition = prepareWithResourceCost(
      [root, options.manifestPath, options.componentObservation, compilerBackend],
      'open', options.observeResourceCost === true ? report => { resourceCost = report; } : undefined,
      options.observeResourceDecode === true,
    );
    const evolutionDebug=admitSaveEvolutionDebug(options.saveEvolutionDebug,options.scriptDebug,definition.saveEvolution);
    if(options.worldDebug!==undefined&&(options.worldDebug!==SCRIPT_DEBUG_WORLD||!evolutionDebug))throw new ProjectError('SCRIPT_DEBUG_WORLD_SELECTION','Select evolution World debugging.');
    const world=options.debugWorld===undefined?undefined:admitWorldCandidate(options.debugWorld);
    if(world&&(!options.worldDebug||options.debugProgress||world.programRevision!==definition.command.project_revision||world.identity.release!==evolutionDebug?.release||world.identity.scene_id!==definition.scene.id||(world.identity.scene_key??undefined)!==options.sceneId))throw new ProjectError('SCRIPT_DEBUG_WORLD_IDENTITY','World candidate differs from current saved source.');
    const progress=options.debugProgress===undefined?undefined:admitDebugProgressCandidate(options.debugProgress);
    if(progress&&(!evolutionDebug||progress.programRevision!==definition.command.project_revision||progress.to.release!==evolutionDebug.release||progress.to.scene_id!==definition.scene.id||(progress.to.scene_key??undefined)!==options.sceneId))
      throw new ProjectError('SCRIPT_DEBUG_PROGRESS_IDENTITY','Progress candidate target differs from admitted saved source.');
    if (definition.network)
      throw new ProjectError('NETWORK_HOST_UNSUPPORTED', 'network-session/1 requires the ordinary native Player Host.');
    if ((definition.command.audio?.version === 'native-audio-controls/2' || (definition.command.audio?.version === 'native-audio-controls/3' || definition.command.audio?.version === 'native-audio-controls/4')) && options.componentObservation !== undefined && options.componentObservation !== 'presentation-audio2-components/1')
      throw new ProjectError('NATIVE_AUDIO2_OBSERVATION_UNAVAILABLE', 'Audio2 requires complete bound component observation.');
    const debug=options.scriptDebug?prepareScriptDebugModules(root,definition.command.modules):undefined;
    const prepared = {
      ...definition.command,
      ...(debug?{modules:debug.modules}:{}),
      ...(options.componentObservation
        ? { component_observation: options.componentObservation }
        : {}),
      ...(options.observeTiming === true || options.collectCommitLedger === true ? { observe_timing: true } : {}),
      ...(options.observeSystemCost === true ? { observe_system_cost: true } : {}),
      ...(options.observeSdkSpatial === true
        ? { observe_sdk_spatial: true }
        : {}),
      ...(options.observeSdkAccess === true
        ? { observe_sdk_access: true }
        : {}),
    };
    if (options.scene !== undefined && options.scene !== definition.scenePath)
      throw new ProjectError(
        'NATIVE_STUDIO_SCENE_SELECTION',
        'Native startup scene is selected by scripts/runtime.json.',
      );
    if (options.signal?.aborted)
      throw new ProjectError(
        'NATIVE_LIFECYCLE_CANCELLED',
        'Session opening cancelled.',
      );
    if (options.seed !== undefined) {
      if (
        !Number.isInteger(options.seed) ||
        options.seed < 0 ||
        options.seed > 0xffff_ffff
      )
        throw new ProjectError('NATIVE_PROJECT_SEED', 'Expected u32 seed.');
      prepared.seed = options.seed;
    }
    const session = new NativeProjectSession(
      root,
      executable,
      options.observe === true || options.render === true,
      options.observeTiming === true || options.collectCommitLedger === true,
      options.observeSystemCost === true,
      options.observeSdkAccess === true,
      options.observeSdkSpatial === true,
      ports,
      options.client ?? (options.runLoop ? new NativeRunLoopSessionClient({
        projectRoot: root, executable, transportFactory: options.runLoop.transportFactory,
      }) : undefined),
    );
    session.scriptDebugMaps=debug?.maps;
    session.#scriptDebugEvolution=evolutionDebug;
    session.readonlyWorldMode=options.worldDebug;session.worldLoad=world?worldLoadReceipt(world):undefined;
    session.#scriptDebugProgress=progress?debugProgressReceipt(progress):undefined;
    session.scriptDebugProjectRevision=debug?definition.command.project_revision:undefined;
    const cancel = () => {
      void session.close();
    };
    session.#observeResourceCost = options.observeResourceCost === true;
    session.#observeResourceDecode = options.observeResourceDecode === true;
    session.#resourceCost = resourceCost;
    session.#compilerBackend = compilerBackend;
    session.#componentObservation = options.componentObservation;
    session.#manifestPath = options.manifestPath ?? 'scripts/runtime.json';
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
    try {
      const opened = options.worldDebug
        ? await session.#client.request<OpenReceipt>({op:'open_debug_world',candidate:{version:SCRIPT_DEBUG_WORLD,expected_project_revision:definition.command.project_revision,program:{...definition.command,seed:prepared.seed},modules:debug!.modules,saved:world?{runtimeVersion:world.runtimeVersion,runtimeSave:world.runtimeSave}:undefined,transfer:progress?.transfer,component_observation:prepared.component_observation,observe_timing:prepared.observe_timing,observe_system_cost:prepared.observe_system_cost,observe_sdk_access:prepared.observe_sdk_access,observe_sdk_spatial:prepared.observe_sdk_spatial}})
        : progress
        ? await session.#client.request<OpenReceipt>({op:'open_debug_progress',candidate:{version:progress.version,expected_project_revision:progress.programRevision,program:{...definition.command,modules:debug!.modules,seed:prepared.seed},transfer:progress.transfer,component_observation:prepared.component_observation,observe_timing:prepared.observe_timing,observe_system_cost:prepared.observe_system_cost,observe_sdk_access:prepared.observe_sdk_access,observe_sdk_spatial:prepared.observe_sdk_spatial}})
        : options.scriptDebug === undefined &&
        options.seed === undefined &&
        options.observeTiming !== true &&
        options.collectCommitLedger !== true &&
        options.observeSystemCost !== true &&
        options.observeSdkAccess !== true &&
        options.observeSdkSpatial !== true
          ? await session.#client.requestPrepared<OpenReceipt>(
              definition.preparedOpen,
            )
          : await session.#client.request<OpenReceipt>(prepared);
      session.#identity = identity(opened, session.#componentObservation);
      if (options.collectCommitLedger === true)
        session.#commitLedger = new NativeCommitLedger(session.#identity);
      if (session.#identity.tick !== (world?.tick??0))
        throw new ProjectError(
          'NATIVE_LIFECYCLE_RESPONSE',
          'New session must start at Tick zero.',
        );
      if (session.#observe)
        session.#projection = options.worldDebug?session.#ports.transferredWorld(opened.checkpoint,session.#componentObservation??false):session.#ports.preparedWorld(
          {
            tick: 0,
            objects: prepared.objects,
            components: await nativePhysicsProjectionComponents(
              session.#client,
              session.#identity,
              prepared,
            ),
          },
          session.#componentObservation ?? false,
        );
      if (prepared.object_states && session.#projection)
        session.#projection.installObjectState(
          opened.object_metadata,
          opened.transforms2d,
          prepared.spatial === 'bounds3d-snapshot/1' ||
            prepared.spatial === 'mixed-spatial-snapshots/1'
            ? (opened.transforms3d ?? null)
            : opened.transforms3d,
        );
      session.#inputActions = { ...prepared.input_actions };
      session.#persistenceEnabled = prepared.persistence !== undefined;
      session.#hasPhysics = prepared.physics !== undefined;
      session.#hasNavigation = prepared.navigation !== undefined;
      session.#hasContactStay =
        prepared.physics?.version === 'native-physics/4';
      session.#persistenceYieldVersion =
        prepared.persistence === 'native-persistence-mailbox/2'
          ? 'native-persistence-yield/2'
          : 'native-persistence-yield/1';
      session.#selectedSceneId = options.sceneId;
      session.#seed = prepared.seed;
      session.#scenePath = definition.scenePath;
      session.#uiCatalog = definition.ui;
      session.#projectRevision = prepared.project_revision;
      session.#selectedRender = definition.rendering !== undefined;
      if (options.render)
        session.#render = session.#createRender(
          definition,
          session.#projection!,
        );
      if (session.#render)
        await session.#refreshControllerPoses(session.#render, session.#projection!, session.#identity);
      if (
        options.render &&
        (session.#componentObservation === undefined ||
          session.#componentObservation === 'presentation-components/3' ||
          session.#componentObservation === 'presentation-components/4' || session.#componentObservation === 'presentation-audio2-components/1')
      )
        session.#audio = session.#ports.audio(
          session.#projection!,
          prepared.audio,
          definition.resources,
        );
      session.#uiState = session.#createUiState(
        session.#projection,
        definition.ui,
      );
      return session;
    } catch (error) {
      await session.close();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancel);
    }
  }

  get seed(): number {
    return this.#seed;
  }
  get scenePath(): string {
    return this.#scenePath;
  }
  get uiCatalog() {
    return structuredClone(this.#uiCatalog);
  }
  get selectedSceneId() {
    return this.#selectedSceneId;
  }
  get renderDiagnostic() {
    return this.#render?.error;
  }
  get renderWork() {
    return (
      this.#render?.work ?? {
        convertedObjects: 0,
        orderingPasses: 0,
        resourceOrderingPasses: 0,
      }
    );
  }
  #createRender(
    definition: NativeRenderedDefinition,
    world: ProjectionWorld,
  ): RenderProjectionPort {
    if (definition.controllerResources || definition.command.animation?.version === 'native-animation-clocks/7') {
      if (!definition.controllerResources || definition.command.animation?.version !== 'native-animation-clocks/7'
        || !definition.rendering || !this.#ports.controllerRender)
        throw new ProjectError('NATIVE_CONTROLLER_RENDER_UNAVAILABLE', 'Full controller rendering is not installed in this host.');
      const render = this.#ports.controllerRender(definition.scene, world, definition.resources,
        definition.rendering, definition.controllerResources, definition.command.animation.bindings, definition.controllerAttachments);
      if (render.error) throw new ProjectError(render.error.code, render.error.message);
      return render;
    }
    if (!definition.rendering)
      return this.#ports.render(definition.scene, world, definition.resources);
    if (!this.#ports.selectedRender)
      throw new ProjectError(
        'NATIVE_RENDER_UNAVAILABLE',
        'Selected rendering factory is not installed.',
      );
    const render = this.#ports.selectedRender(
      definition.scene,
      world,
      definition.resources,
      definition.rendering,
    );
    if (render.error)
      throw new ProjectError(render.error.code, render.error.message);
    return render;
  }
  async #refreshControllerPoses(render: RenderProjectionPort, world: ProjectionWorld, current: Identity) {
    const accept = await this.#readControllerPoses(render, world, current);
    accept?.();
  }
  /** Read detached committed poses without changing the presentation port. */
  async #readControllerPoses(render: RenderProjectionPort, world: ProjectionWorld, current: Identity) {
    if (!('controllerVersion' in render)) return;
    const port = render as NativeControllerRenderPort;
    if (port.controllerVersion !== 'native-controller-render/1')
      throw new ProjectError('NATIVE_CONTROLLER_RENDER_UNAVAILABLE', 'Unknown controller presentation port.');
    const requests = copyNativeAnimationPoseRequests(port.poseRequests(world));
    const command = {op:'observe_animation_poses',request:{
      version:'native-animation-pose-observation/1',session:current.session,revision:current.revision,
      expected_tick:current.tick,actors:requests,
    }};
    const installed = port.committedPoseCatalog && port.acceptControllerPacket && requests.length > 0
      ? {command:{...command,delivery:'native-animation-pose-deflate-f64/1'},
        decode:(value:unknown)=>decodeCommittedPoseTransport(value,port.committedPoseCatalog!,requests,current)} : undefined;
    const result = await this.#client.requestDecoded<import('../contracts/native-animation-pose.ts').NativeAnimationPoseObservation |
      NonNullable<import('../contracts/runtime-session-protocol.ts').RuntimeRenderSnapshot['payload']['controller']>>(
      command,value=>ownTransferredNativeAnimationPoseObservation(value,requests,current),installed);
    if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');
    return () => {
      if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');
      if (result.version === 'native-controller-render/1') port.acceptControllerPacket!(result);
      else port.acceptPoses(result);
    };
  }
  renderSnapshot(generation: number, sequence: number) {
    if (
      this.#closed ||
      !this.#identity ||
      (this.#selectedRender && this.#failed)
    )
      return undefined;
    return this.#render?.snapshot(
      this.#identity.session as `session:${string}`,
      generation,
      sequence,
      this.#identity.tick,
    );
  }
  audioSnapshot() {
    if (this.#closed || !this.#identity || !this.#audio) return undefined;
    return Object.freeze({ ...this.#identity, payload: this.#audio.payload });
  }
  get audioWork() {
    return this.#audio?.work;
  }
  #createUiState(
    world: ProjectionWorld | undefined,
    catalog = this.#uiCatalog,
  ) {
    return world &&
      catalog?.stateDocuments &&
      (this.#componentObservation === undefined ||
        this.#componentObservation === 'presentation-components/4' || this.#componentObservation === 'presentation-audio2-components/1')
      ? this.#ports.uiState(world, catalog.stateDocuments)
      : undefined;
  }
  uiStateSnapshot(document: string) {
    return this.#uiState?.snapshot(document);
  }
  takeUiStateChanges() {
    return this.#uiState?.drain();
  }
  get uiStateWork() {
    return this.#uiState?.work;
  }
  inputType(action: string) {
    return this.#inputActions[action];
  }
  inputDeclarations() {
    return { ...this.#inputActions };
  }
  projectInputTypes(actions: string[]) {
    return nativeProjectInputTypes(
      this.#root, actions, this.#inputActions, this.#manifestPath, this.#compilerBackend,
    );
  }

  get tick(): number {
    return this.#identity?.tick ?? 0;
  }
  get persistenceEnabled() {
    return this.#persistenceEnabled;
  }
  /** Transport work for the current process; restore may replace that process. */
  get transportResidency() {
    return this.#client.residency;
  }

  get transportWork() {
    return this.#client.work;
  }

  async captureDebugWorld(stop:number){
    if(!this.readonlyWorldMode||!this.#identity)throw new ProjectError('SCRIPT_DEBUG_WORLD_SELECTION','Select World debugging.');
    const v=admitWorldCapture(await this.#client.request({op:'capture_debug_world',session:this.#identity.session,revision:this.#identity.revision,stop}));
    if(v.session!==this.#identity.session||v.revision!==this.#identity.revision||v.stop!==stop||v.tick!==this.#identity.tick)throw new ProjectError('SCRIPT_DEBUG_WORLD_CAPTURE','Capture identity differs.');return v;
  }

  /** Explicit host diagnostics only, never a per-Tick or guest SDK operation. */
  get resourceCost() {
    if (!this.#resourceCost) return undefined;
    const { decode: _decode, ...fingerprints } = this.#resourceCost;
    return structuredClone(fingerprints);
  }

  get resourceDecodeCost() {
    return this.#resourceCost?.decode ? structuredClone(this.#resourceCost.decode) : undefined;
  }

  #prepare(operation: NativeResourcePreparationCost['operation'], manifestPath = this.#manifestPath) {
    if(this.#scriptDebugEvolution)
      throw new ProjectError('SCRIPT_DEBUG_RESTART_REQUIRED','Use ordinary preview for saving, loading, migration or scene replacement; source debugging starts from saved authoring.');
    const definition = prepareWithResourceCost(
      [this.#root, manifestPath, this.#componentObservation, this.#compilerBackend],
      operation, this.#observeResourceCost ? report => { this.#resourceCost = report; } : undefined,
      this.#observeResourceDecode,
    );
    if (definition.saveEvolution)
      throw new ProjectError('NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED', 'Save evolution requires ordinary Player or Studio NativePreview.');
    if (definition.network)
      throw new ProjectError('NETWORK_HOST_UNSUPPORTED', 'network-session/1 requires the ordinary native Player Host.');
    return definition;
  }

  get sourceWork() {
    return {
      typescript: nativeCompilerWork(),
      definitions: nativeDefinitionWork(),
    };
  }

  /** Current observation residency; absent when disabled or released on close. */
  get observationWork() {
    return this.#projection
      ? {
          components:
            this.#projection.copiedComponents +
            this.#publicRestoreCopiedComponents,
          publicRestoreCopiedComponents: this.#publicRestoreCopiedComponents,
          ...this.#projection.residency,
          reusedImmutableComponents: this.#projection.reusedImmutableComponents,
          ...this.#projection.presentationCopies,
        }
      : null;
  }

  get pid(): number | undefined {
    return this.#client.pid;
  }

  /** Last fully validated committed state; no process request or full checkpoint. */
  observe(components: Array<{ object: string; component: string }>) {
    if (this.#closed || !this.#identity)
      throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session is closed.');
    if (!this.#projection)
      throw new ProjectError(
        'NATIVE_OBSERVATION_DISABLED',
        'Open the session with an observation consumer.',
      );
    if (
      this.#componentObservation &&
      (!Array.isArray(components) || components.length > 0)
    )
      throw new ProjectError(
        'NATIVE_OBSERVATION_PARTIAL',
        'Use queued observeNative for component values in a presentation session.',
      );
    return {
      session: this.#identity.session,
      revision: this.#identity.revision,
      failed: this.#failed,
      ...this.#projection.observe(components),
    };
  }

  /** Queued committed observation; optional guard rejects a superseded world/Tick. */
  observeNative(
    components: NativeObservationKey[],
    expected?: NativeObservationIdentity,
  ) {
    let keys: NativeObservationKey[],
      guard: NativeObservationIdentity | undefined;
    try {
      keys = copyNativeObservationKeys(components);
      guard = copyNativeObservationIdentity(expected);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#enqueue(async () => {
      const current = { ...this.#identity! };
      if (
        guard &&
        (guard.session !== current.session ||
          guard.revision !== current.revision ||
          guard.tick !== current.tick)
      )
        throw new ProjectError(
          'NATIVE_OBSERVATION_CONFLICT',
          'Observation identity or Tick was superseded.',
        );
      const result = await this.#client.request({
        op: 'observe_components',
        request: {
          version: 'native-component-observation/1',
          session: current.session,
          revision: current.revision,
          expected_tick: current.tick,
          components: keys,
        },
      });
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before observation completed.',
        );
      try {
        return validateNativeComponentObservation(
          result,
          keys,
          current,
          this.#failed,
        );
      } catch (error) {
        this.#failed = true;
        await this.#client.dispose();
        throw error;
      }
    });
  }

  /** Trusted presentation reads one owned pose per actor at a guarded committed Tick. */
  observeAnimationPosesNative(actors: NativeAnimationPoseRequest[], expected?: NativeObservationIdentity) {
    let requests: NativeAnimationPoseRequest[], guard: NativeObservationIdentity | undefined;
    try { requests = copyNativeAnimationPoseRequests(actors); guard = copyNativeObservationIdentity(expected); }
    catch (error) { return Promise.reject(error); }
    return this.#enqueue(async () => {
      if (this.#failed) throw new ProjectError('NATIVE_LIFECYCLE_FAILED', 'Cannot sample a failed session.');
      const current = { ...this.#identity! };
      if (guard && (guard.session !== current.session || guard.revision !== current.revision || guard.tick !== current.tick))
        throw new ProjectError('NATIVE_OBSERVATION_CONFLICT', 'Pose observation identity or Tick was superseded.');
      const result = await this.#client.request({ op: 'observe_animation_poses', request: {
        version: 'native-animation-pose-observation/1', session: current.session, revision: current.revision,
        expected_tick: current.tick, actors: requests,
      } });
      if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before pose observation completed.');
      try { return validateNativeAnimationPoseObservation(result, requests, current); }
      catch (error) { this.#failed = true; await this.#client.dispose(); throw error; }
    });
  }

  /** Queued committed metadata and cached matrices for a bounded selection. */
  observeObjectsNative(
    objects: string[],
    expected?: NativeObservationIdentity,
  ) {
    let ids: string[], guard: NativeObservationIdentity | undefined;
    try {
      ids = copyNativeObservationObjects(objects);
      guard = copyNativeObservationIdentity(expected);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#enqueue(async () => {
      const current = { ...this.#identity! };
      if (
        guard &&
        (guard.session !== current.session ||
          guard.revision !== current.revision ||
          guard.tick !== current.tick)
      )
        throw new ProjectError(
          'NATIVE_OBSERVATION_CONFLICT',
          'Observation identity or Tick was superseded.',
        );
      const result = await this.#client.request({
        op: 'observe_objects',
        request: {
          version: 'native-object-observation/1',
          session: current.session,
          revision: current.revision,
          expected_tick: current.tick,
          objects: ids,
        },
      });
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before observation completed.',
        );
      try {
        return validateNativeObjectObservation(
          result,
          ids,
          current,
          this.#failed,
        );
      } catch (error) {
        this.#failed = true;
        await this.#client.dispose();
        throw error;
      }
    });
  }

  /** Bounded independent presentation state for a single semantic object. */
  objectPresentation(object: string) {
    if (this.#closed || !this.#projection)
      throw new ProjectError(
        'NATIVE_OBSERVATION_DISABLED',
        'Open an active observation session.',
      );
    return this.#projection.objectPresentation(object);
  }

  #enqueue<T>(operation: () => Promise<T>, retirement = false): Promise<T> {
    if (this.#closed || (this.#runLoopRetiring && !retirement))
      return Promise.reject(
        new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session is closed.'),
      );
    if (this.#queued >= 16)
      return Promise.reject(
        new ProjectError(
          'NATIVE_LIFECYCLE_QUEUE_LIMIT',
          'Session operation queue is full.',
        ),
      );
    this.#queued++;
    const result = this.#tail
      .then(() => {
        if (this.#closed || (this.#runLoopRetiring && !retirement))
          throw new ProjectError(
            'NATIVE_LIFECYCLE_CLOSED',
            'Session is closed.',
          );
        return operation();
      })
      .finally(() => {
        this.#queued--;
      });
    // The queue retains ordering only, never a checkpoint or Tick response payload.
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  #runLoop() {
    if (!(this.#client instanceof NativeRunLoopSessionClient))
      throw new ProjectError('NATIVE_RUN_LOOP_SELECTION', 'Native run loop was not installed.');
    return this.#client;
  }
  async #runLoopControl<T>(operation: () => Promise<T>): Promise<T> {
    try {return await operation();}
    catch (error) {
      if (this.#runLoop().failure) {
        this.#failed = true;
        this.#commitLedger?.invalidate('RUN_LOOP_CONTROL_FAILED');
      }
      throw error;
    }
  }
  #runLoopController(): NativeControllerRenderPort | undefined {
    const port = this.#render as Partial<NativeControllerRenderPort> | undefined;
    if (!port?.committedPoseSelection?.length) return;
    if (port.advanceControllerVersion !== 'native-advance-controller/1' || !port.committedPoseCatalog || !port.acceptControllerPacket)
      throw new ProjectError('NATIVE_RUN_LOOP_CONTROLLER', 'Autonomous poses require the installed combined controller port.');
    return port as NativeControllerRenderPort;
  }
  #runLoopConfigure() {
    if (this.#failed) throw new ProjectError('NATIVE_LIFECYCLE_FAILED', 'Restore before advancing a failed session.');
    const current = this.#identity!, port = this.#runLoopController();
    return this.#runLoop().configure({
      protocol:'native-session/6',session:current.session,revision:current.revision,
      sequence:this.#sequence,expected_tick:current.tick,ticks:1,inputs:[[]],
      ...(this.#persistenceEnabled ? {persistence_boundary:'yield/1'} : {}),
      ...(this.#persistenceOutcomes.length ? {persistence_inputs:structuredClone(this.#persistenceOutcomes)} : {}),
    },port ? copyNativeAnimationPoseSelections(port.committedPoseSelection) : null);
  }
  resumeRunLoop() {
    return this.#enqueue(() => this.#runLoopControl(async () => {
      await this.#runLoopConfigure();
      if (this.#runLoopRetiring) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Session is retiring.');
      return this.#runLoop().resume(this.#identity!);
    }));
  }
  prepareRunLoop() {
    return this.#enqueue(() => this.#runLoopControl(() => this.#runLoopConfigure()));
  }
  /** Accepts semantic input independently of a waiting commit consumer. */
  queueRunLoopInput(input: NativeInput, release = false, targetTick?: number) {
    if (this.#closed || this.#runLoopRetiring || this.#failed)
      return Promise.reject(new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Input owner is unavailable.'));
    if (this.#runLoopMaintaining)
      return Promise.reject(new ProjectError('NATIVE_RUN_LOOP_BUSY','Persistence owns the paused input boundary.'));
    if (!boundedInput(input)) return Promise.reject(new ProjectError('NATIVE_LIFECYCLE_INPUT', 'Invalid semantic input.'));
    return this.#runLoopControl(() => this.#runLoop().input(this.#identity!,input,release,targetTick));
  }
  async #takeRunLoopCommit(): Promise<NativeRunLoopAdmission | undefined> {
    if (this.#failed) throw new ProjectError('NATIVE_LIFECYCLE_FAILED','Restore before reading a failed session.');
    const loop = this.#runLoop();
    try {
      const lease = await loop.next();
      if (!lease) return;
      if (!lease.event.ok) {
        const e = lease.event.error!;
        throw new ProjectError(e.code,e.detail,e);
      }
      const combined = this.#runLoopController();
      const envelope = combined ? nativeAdvanceControllerEnvelope(lease.event.result) : undefined;
      const result = envelope?.advance ?? lease.event.result as NativeAdvance;
      const applied = loop.inputReceipts(lease);
      if (applied.some(row => row.tick !== this.#identity!.tick))
        throw new ProjectError('NATIVE_RUN_LOOP_INPUT_RECEIPT', 'Applied inputs do not belong to the admitted Tick.');
      const admitted = await this.#admitAdvance(result,1,true,this.#persistenceEnabled ? 'yield/1' : undefined,envelope,combined,true);
      if (applied.length && admitted.next_tick !== admitted.start_tick + 1)
        throw new ProjectError('NATIVE_RUN_LOOP_INPUT_RECEIPT', 'Uncommitted Tick reported applied inputs.');
      if (admitted.ticks.length) this.#persistenceOutcomes = [];
      this.#runLoopPendingPersistence = structuredClone(admitted.persistence_yield?.pending ?? []);
      loop.admitted(lease);
      const {ticks,...fields} = admitted;
      return {summary:{...fields,receipt:'native-advance-summary/1',committedTicks:ticks.length},
        inputs:applied,serial:lease.event.serial};
    } catch (error) {
      this.#failed = true; this.#commitLedger?.invalidate('RUN_LOOP_ADMISSION_FAILED');
      await loop.dispose(); throw error;
    }
  }
  takeRunLoopCommit() {return this.#enqueue(() => this.#takeRunLoopCommit());}
  /** The callback lets the existing Worker publish reliable per-Tick deltas
   * while draining. Returning only the latest render state would lose events. */
  pauseRunLoop(onCommit: (commit: NativeRunLoopAdmission) => void = () => {}) {
    return this.#pauseRunLoop(onCommit,false);
  }
  async #pauseRunLoop(onCommit: (commit: NativeRunLoopAdmission) => void, retirement: boolean) {
    const loop = this.#runLoop();
    const boundary = await loop.pause(this.#identity!).catch(async error => {
      this.#failed = true; this.#commitLedger?.invalidate('RUN_LOOP_PAUSE_FAILED');
      await loop.dispose(); throw error;
    });
    return this.#enqueue(async () => {
      const admitted: NativeRunLoopAdmission[] = [];
      while (loop.admittedSerial < boundary.commit_serial) {
        const commit = await this.#takeRunLoopCommit();
        if (!commit) throw new ProjectError('NATIVE_RUN_LOOP_PAUSE', 'Missing native commit before pause frontier.');
        const returned: unknown = onCommit(commit);
        if (returned && typeof (returned as {then?: unknown}).then === 'function') {
          if (returned instanceof Promise) void returned.catch(() => {});
          throw new ProjectError('NATIVE_RUN_LOOP_PAUSE', 'Pause publication must finish synchronously.');
        }
        admitted.push(commit);
      }
      if (this.#identity!.tick !== boundary.tick || this.#sequence !== boundary.sequence)
        throw new ProjectError('NATIVE_RUN_LOOP_PAUSE', 'Native pause frontier does not match admitted authority.');
      loop.flushCredit(); return {boundary,admitted};
    },retirement).catch(async error => {
      this.#failed = true; this.#commitLedger?.invalidate('RUN_LOOP_PAUSE_FAILED');
      await loop.dispose(); throw error;
    });
  }
  stepRunLoop() {
    return this.#enqueue(() => this.#runLoopControl(async () => {
      await this.#runLoopConfigure();
      if (this.#runLoopRetiring) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Session is retiring.');
      const boundary = await this.#runLoop().step(this.#identity!);
      const commit = await this.#takeRunLoopCommit();
      if (this.#identity!.tick !== boundary.tick || this.#sequence !== boundary.sequence)
        throw new ProjectError('NATIVE_RUN_LOOP_STEP', 'Manual native boundary was not admitted.');
      if (!commit && (this.runLoopPause as {status?: string} | undefined)?.status !== 'persistence')
        throw new ProjectError('NATIVE_RUN_LOOP_STEP', 'Manual native boundary produced no commit or persistence pause.');
      this.#runLoop().flushCredit(); return commit;
    }));
  }
  cancelRunLoopInputs() {
    return this.#enqueue(() => this.#runLoopControl(() => this.#runLoop().cancelInputs(this.#identity!)));
  }

  /** Cold I/O at a fully admitted pause. Logical input identity is retained in
   * the report while native ownership is cancelled and explicitly reacquired. */
  serviceRunLoopPersistence(store?: PlayerSaveStore): Promise<NativeRunLoopPersistenceReport> {
    if (this.#runLoopMaintaining)
      return Promise.reject(new ProjectError('NATIVE_RUN_LOOP_BUSY','Persistence is already being serviced.'));
    this.#runLoopMaintaining = true;
    return this.#enqueue(() => this.#runLoopControl(async () => {
      const loop = this.#runLoop();
      if (!loop.paused || loop.streamResidency.commits || this.#failed)
        throw new ProjectError('NATIVE_RUN_LOOP_BUSY','Drain the native pause before persistence I/O.');
      const initial = {...this.#identity!};
      const report: NativeRunLoopPersistenceReport = {receipt:'native-run-loop-persistence/1',
        status:'handled',initial,final:initial,persistence:[],requeued:[],cancelled:[]};
      let pending = this.#runLoopPendingPersistence;
      // A restored checkpoint may yield before its first Tick. Admit the same
      // installed persistence schema; a raw paused event is not trusted input.
      const pause = this.runLoopPause as {status?: string; pending?: unknown} | undefined;
      if (!pending.length && pause?.status === 'persistence') {
        const candidate = {version:this.#persistenceYieldVersion,remaining_frames:1,pending:pause.pending};
        if (Object.keys(pause).sort().join(',') !== 'pending,status' || !this.#persistenceEnabled ||
          !validNativePersistenceYield(candidate,'yield/1',1,0,false,this.#persistenceYieldVersion)) {
          this.#failed = true; this.#commitLedger?.invalidate('RUN_LOOP_PERSISTENCE_INVALID');
          await loop.dispose();
          throw new ProjectError('NATIVE_RUN_LOOP_PERSISTENCE','Invalid native persistence pause.');
        }
        pending = structuredClone(candidate.pending as NativePersistenceYield['pending']);
      }
      const requests = pending.filter(request => !this.#persistenceOutcomes.some(v => v.id === request.id));
      if (!requests.length) return report;
      const cancelled = await loop.cancelInputs(initial);
      try {
        for (let index=0; index<requests.length; index++) {
          const request = requests[index]!;
          const receipt = await this.#dispatchPersistence(request,store);
          report.persistence.push(receipt);
          if (receipt.status === 'loaded' || receipt.status === 'switched') {
            for (const remainder of requests.slice(index+1)) report.persistence.push({
              originSession:initial.session,requestId:remainder.id,
              ...(remainder.operation === 'scene' ? {scene:remainder.scene} : {slot:remainder.slot}),
              status:'failed',code:'NATIVE_SAVE_SCENE_REPLACED',tick:initial.tick});
            report.status='replaced';report.cancelled=cancelled;report.final={...this.#identity!};
            this.#runLoopPendingPersistence=[];
            return report;
          }
        }
        if (this.#runLoopRetiring) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Session retired during persistence.');
        await this.#runLoopConfigure();
        for (const previous of cancelled) {
          if (this.#runLoopRetiring) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Session retired during input re-admission.');
          const current = await loop.input(this.#identity!,previous.input,previous.release,previous.tick);
          report.requeued.push({previous,current});
        }
        return report;
      } catch (error) {
        // Cancellation/re-admission is not a rollback of external I/O. A
        // partial or unknown result must never resume the old input owner.
        this.#failed=true;this.#commitLedger?.invalidate('RUN_LOOP_PERSISTENCE_FAILED');
        await loop.dispose();throw error;
      }
    })).finally(() => {this.#runLoopMaintaining=false;});
  }

  scheduleControl(action: SessionScheduleAction): Promise<void> {
    const owned = structuredClone(action);
    return this.#enqueue(async () => {
      const identity = this.#identity!;
      const reply = await this.#client.request<{version:string;session:string;revision:string;status:string}>({
        op: 'host_schedule', version: SESSION_SCHEDULE, session: identity.session, revision: identity.revision, action: owned,
      });
      if (!reply || Object.keys(reply).sort().join(',') !== 'revision,session,status,version' ||
          reply.version !== SESSION_SCHEDULE || reply.session !== identity.session || reply.revision !== identity.revision || reply.status !== 'ack') {
        this.#failed = true;
        await this.#client.dispose();
        throw new ProjectError('NATIVE_HOST_PROTOCOL', 'Invalid session schedule receipt.');
      }
    });
  }

  advance(
    frames: NativeInput[][],
    captureReplyFrame = false,
    persistence?: NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
  ): Promise<NativeAdvance> {
    return this.#advance(
      frames,
      captureReplyFrame,
      false,
      persistence,
      persistenceBoundary,
    );
  }

  /** Trusted worker delivery boundary. Parsed deltas stay private after transfer;
   * only a raw independent frame or non-world summary may leave this method. */
  async advanceForHost(
    frames: NativeInput[][],
    captureReplyFrame = false,
    persistence?: NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
    schedule?: SessionScheduleSelection,
  ) {
    const result = await this.#advance(
      frames,
      captureReplyFrame,
      true,
      persistence,
      persistenceBoundary,
      schedule,
    );
    const { ticks, ...fields } = result;
    const summary: NativeAdvanceSummary = {
      ...fields,
      receipt: 'native-advance-summary/1',
      committedTicks: ticks.length,
    };
    return {
      summary,
      nativeFrame: captureReplyFrame
        ? this.#client.takeReplyFrame(result)
        : undefined,
    };
  }

  #advance(
    frames: NativeInput[][],
    captureReplyFrame: boolean,
    transfer: boolean,
    persistence?: NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
    schedule?: SessionScheduleSelection,
  ): Promise<NativeAdvance> {
    if (schedule !== undefined && (schedule !== SESSION_SCHEDULE || frames.length !== 1))
      return Promise.reject(new ProjectError('HOST_SCHEDULE_SELECTION', 'Scheduled admission requires one Tick.'));
    if (persistenceBoundary !== undefined && persistenceBoundary !== 'yield/1')
      return Promise.reject(
        new ProjectError(
          'NATIVE_PERSISTENCE_BOUNDARY_UNSUPPORTED',
          'Unsupported persistence boundary.',
        ),
      );
    if (
      !Array.isArray(frames) ||
      frames.length < 1 ||
      frames.length > 8 ||
      frames.some(
        (frame) =>
          !Array.isArray(frame) ||
          frame.length > 256 ||
          !frame.every(boundedInput),
      )
    )
      return Promise.reject(
        new ProjectError(
          'NATIVE_LIFECYCLE_INPUT',
          'Expected 1..8 bounded input frames.',
        ),
      );
    const inputs = structuredClone(frames);
    let delivery: NativePersistenceDelivery | undefined;
    try {
      delivery = copyNativePersistenceDelivery(persistence);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#enqueue(() => {
      if (this.#persistenceOutcomes.length)
        throw new ProjectError(
          'NATIVE_PERSISTENCE_DELIVERY_PENDING',
          'Continue through advancePersistent to deliver known disk outcomes.',
        );
      return this.#advanceNow(
        inputs,
        captureReplyFrame,
        transfer,
        delivery,
        persistenceBoundary,
        schedule,
      );
    });
  }

  /** Trusted Worker composition: one ordered operation owns I/O and all retained frames.
   * Unlike raw advance, this versioned receipt can describe a world replacement. */
  advancePersistent(
    frames: NativeInput[][],
    store?: PlayerSaveStore,
    schedule?: SessionScheduleSelection,
  ): Promise<NativePersistentAdvance> {
    if (schedule !== undefined && (schedule !== SESSION_SCHEDULE || frames.length !== 1))
      return Promise.reject(new ProjectError('HOST_SCHEDULE_SELECTION', 'Scheduled admission requires one Tick.'));
    if (
      !Array.isArray(frames) ||
      frames.length < 1 ||
      frames.length > 8 ||
      frames.some(
        (f) => !Array.isArray(f) || f.length > 256 || !f.every(boundedInput),
      )
    )
      return Promise.reject(
        new ProjectError(
          'NATIVE_LIFECYCLE_INPUT',
          'Expected 1..8 bounded input frames.',
        ),
      );
    const owned = structuredClone(frames);
    const submittedIdentity = { ...this.#identity! };
    return this.#enqueue(async () => {
      const initial =
        submittedIdentity.session === this.#identity!.session
          ? { ...this.#identity! }
          : submittedIdentity;
      const report: NativePersistentAdvance = {
        receipt: 'native-persistent-advance/1',
        status: 'advanced',
        initial,
        final: initial,
        requestedFrames: owned.length,
        committedFrames: 0,
        remainingFrames: [],
        cancelledFrames: [],
        segments: [],
        persistence: [],
      };
      if (submittedIdentity.session !== this.#identity!.session) {
        report.status = 'replaced';
        report.cancelledFrames = owned;
        report.final = { ...this.#identity! };
        return report;
      }
      let remaining = owned;
      while (remaining.length) {
        const outcomes = this.#persistenceOutcomes;
        const result = await this.#advanceNow(
          remaining,
          false,
          true,
          { session: this.#identity!.session, inputs: outcomes },
          'yield/1',
          schedule,
        );
        const { ticks, ...fields } = result;
        report.segments.push({
          ...fields,
          receipt: 'native-advance-summary/1',
          committedTicks: ticks.length,
          persistenceInputs: ticks.length ? structuredClone(outcomes) : [],
        });
        if (ticks.length) this.#persistenceOutcomes = [];
        report.committedFrames += ticks.length;
        remaining = remaining.slice(ticks.length);
        report.final = { ...this.#identity! };
        if (result.failure) {
          report.status = 'failed';
          report.remainingFrames = remaining;
          return report;
        }
        const pending = result.persistence_yield?.pending ?? [];
        for (let index = 0; index < pending.length; index++) {
          const request = pending[index]!;
          if (this.#persistenceOutcomes.some((v) => v.id === request.id))
            continue;
          const receipt = await this.#dispatchPersistence(request, store);
          report.persistence.push(receipt);
          if (receipt.status === 'loaded' || receipt.status === 'switched') {
            for (const cancelled of pending.slice(index + 1))
              report.persistence.push({
                originSession: result.session,
                requestId: cancelled.id,
                ...(cancelled.operation === 'scene'
                  ? { scene: cancelled.scene }
                  : { slot: cancelled.slot }),
                status: 'failed',
                code: 'NATIVE_SAVE_SCENE_REPLACED',
                tick: result.next_tick,
              });
            report.status = 'replaced';
            report.cancelledFrames = remaining;
            report.final = { ...this.#identity! };
            return report;
          }
        }
        // One initial zero-Tick yield plus at most eight committing segments.
        if (report.segments.length > 9)
          throw new ProjectError(
            'NATIVE_PERSISTENCE_PROGRESS',
            'Persistence loop did not consume its bounded input.',
          );
      }
      return report;
    });
  }

  async #dispatchPersistence(
    request: NativePersistenceYield['pending'][number],
    store: PlayerSaveStore | undefined,
  ): Promise<NativePersistenceReceipt> {
    const originSession = this.#identity!.session;
    let receipt: NativePersistenceReceipt;
    try {
      if (this.#closed || this.#runLoopRetiring)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before persistence dispatch.',
        );
      this.#assertSaveRevision();
      if (request.operation === 'scene') {
        await this.#replaceScene(request.id, request.scene);
        return {
          originSession,
          requestId: request.id,
          scene: request.scene,
          status: 'switched',
          tick: this.tick,
        };
      }
      if (!store)
        throw new ProjectError(
          'NATIVE_SAVE_NOT_CONFIGURED',
          'Host save storage is not configured.',
        );
      if (request.operation === 'save') {
        const checkpoint = await this.#captureForSave([
          ...this.#persistenceOutcomes,
          { id: request.id, outcome: { status: 'saved', tick: this.tick } },
        ]);
        if (this.#closed || this.#runLoopRetiring)
          throw new ProjectError(
            'NATIVE_LIFECYCLE_CLOSED',
            'Session closed before save commit.',
          );
        this.#assertSaveRevision();
        const saved = store.write(
          request.slot,
          this.#hasPhysics ? 3 : 2,
          this.#hasPhysics
            ? createNativePhysicsSave(
                checkpoint,
                this.#projectRevision,
                this.#scenePath,
              )
            : {
                version: 'native-persistent-save/2',
                projectRevision: this.#projectRevision,
                scene: this.#scenePath,
                checkpointJson: encodeNativeCheckpoint(checkpoint),
              },
        );
        receipt = {
          originSession,
          requestId: request.id,
          slot: request.slot,
          status: 'saved',
          tick: this.tick,
          ...saved,
        };
      } else {
        const loaded = store.read(request.slot);
        if (loaded.status === 'missing')
          receipt = {
            originSession,
            requestId: request.id,
            slot: request.slot,
            status: 'missing',
            tick: this.tick,
          };
        else {
          if (this.#hasPhysics) {
            if (loaded.dataVersion !== 3)
              throw new ProjectError(
                'NATIVE_SAVE_FORMAT',
                'Expected complete physical save.',
              );
            const checkpoint = readNativePhysicsSave(
              loaded.data,
              this.#projectRevision,
              this.#scenePath,
            );
            await this.#restoreNow(checkpoint, true);
          } else {
            if (loaded.dataVersion !== 2)
              throw new ProjectError(
                'NATIVE_SAVE_FORMAT',
                'SDK persistence requires native-persistent-save/2.',
              );
            const data = readNativePersistentSave(
              loaded.data,
              this.#projectRevision,
              this.#scenePath,
              'native-persistent-save/2',
            );
            const checkpoint: unknown = JSON.parse(data.checkpointJson);
            cancelRestoredPersistence(checkpoint);
            await this.#restoreNow(checkpoint);
          }
          return {
            originSession,
            requestId: request.id,
            slot: request.slot,
            status: 'loaded',
            tick: this.tick,
            sha256: loaded.sha256,
          };
        }
      }
    } catch (error) {
      if (this.#closed || this.#runLoopRetiring || this.#failed) throw error;
      const raw =
        error instanceof ProjectError ? error.code : 'NATIVE_SAVE_FAILED';
      const code = /^[A-Z0-9_]{1,64}$/.test(raw) ? raw : 'NATIVE_SAVE_FAILED';
      receipt = {
        originSession,
        requestId: request.id,
        ...(request.operation === 'scene'
          ? { scene: request.scene }
          : { slot: request.slot }),
        status: 'failed',
        code,
        tick: this.tick,
      };
    }
    const outcome =
      receipt.status === 'saved'
        ? { status: 'saved' as const, tick: receipt.tick }
        : receipt.status === 'missing'
          ? { status: 'missing' as const }
          : { status: 'failed' as const, code: receipt.code! };
    this.#persistenceOutcomes.push({ id: request.id, outcome });
    return receipt;
  }

  async #replaceScene(requestId: string, sceneId: string) {
    this.#commitLedger?.invalidate('WORLD_REPLACED');
    const manifestPath = resolveNativeSceneManifest(this.#root, sceneId);
    const definition = this.#prepare('replace-scene', manifestPath);
    const program = definition.command;
    if ((program.audio?.version === 'native-audio-controls/2' || (program.audio?.version === 'native-audio-controls/3' || program.audio?.version === 'native-audio-controls/4')) && this.#componentObservation !== undefined && this.#componentObservation !== 'presentation-audio2-components/1')
      throw new ProjectError('NATIVE_AUDIO2_OBSERVATION_UNAVAILABLE', 'Audio2 requires complete bound component observation.');
    const opened = await this.#client.request<OpenReceipt>({
      op: 'replace_scene',
      expected_session: this.#identity!.session,
      expected_revision: this.#identity!.revision,
      request_id: requestId,
      program,
      ...(this.#componentObservation
        ? { component_observation: this.#componentObservation }
        : {}),
      ...(this.#observeTiming ? { observe_timing: true } : {}),
      ...(this.#observeSystemCost ? { observe_system_cost: true } : {}),
      ...(this.#observeSdkAccess ? { observe_sdk_access: true } : {}),
      ...(this.#observeSdkSpatial ? { observe_sdk_spatial: true } : {}),
    });
    try {
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before scene replacement publication.',
        );
      const next = identity(opened, this.#componentObservation);
      if (next.tick !== 0)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_RESPONSE',
          'Replacement must start at Tick zero.',
        );
      const projection = this.#observe
        ? this.#ports.preparedWorld(
            {
              tick: 0,
              objects: program.objects,
              components: await nativePhysicsProjectionComponents(
                this.#client,
                next,
                program,
              ),
            },
            this.#componentObservation ?? false,
          )
        : undefined;
      if (program.object_states && projection)
        projection.installObjectState(
          opened.object_metadata,
          opened.transforms2d,
          program.spatial === 'bounds3d-snapshot/1' ||
            program.spatial === 'mixed-spatial-snapshots/1'
            ? (opened.transforms3d ?? null)
            : opened.transforms3d,
        );
      const render = this.#render
        ? this.#createRender(definition, projection!)
        : undefined;
      if (render) await this.#refreshControllerPoses(render, projection!, next);
      const audio = this.#audio
        ? this.#ports.audio(projection!, program.audio, definition.resources)
        : undefined;
      const uiState = this.#createUiState(projection, definition.ui);
      // Building physical projection can await another native reply. Close may
      // win that interval too; never publish a replacement into a closed owner.
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before scene replacement publication.',
        );
      this.#identity = next;
      this.#projection = projection;
      this.#publicRestoreCopiedComponents = 0;
      this.#render = render;
      this.#selectedRender = definition.rendering !== undefined;
      this.#audio = audio;
      this.#uiState = uiState;
      this.#sequence = 0;
      this.#scenePath = definition.scenePath;
      this.#uiCatalog = definition.ui;
      this.#manifestPath = manifestPath;
      this.#selectedSceneId = sceneId;
      this.#projectRevision = program.project_revision;
      this.#seed = program.seed;
      this.#inputActions = { ...program.input_actions };
      this.#persistenceEnabled = program.persistence !== undefined;
      this.#hasPhysics = program.physics !== undefined;
      this.#hasNavigation = program.navigation !== undefined;
      this.#hasContactStay = program.physics?.version === 'native-physics/4';
      this.#persistenceYieldVersion =
        program.persistence === 'native-persistence-mailbox/2'
          ? 'native-persistence-yield/2'
          : 'native-persistence-yield/1';
      this.#persistenceOutcomes = [];
      this.#runLoopPendingPersistence = [];
    } catch (error) {
      this.#failed = true;
      await this.#client.dispose();
      throw error;
    }
  }

  #advanceNow(
    inputs: NativeInput[][],
    captureReplyFrame: boolean,
    transfer: boolean,
    delivery?: NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
    schedule?: SessionScheduleSelection,
  ): Promise<NativeAdvance> {
    const pending = this.#advanceObservedNative(inputs, captureReplyFrame, transfer, delivery, persistenceBoundary, schedule);
    if (!this.#commitLedger) return pending;
    return pending.catch(error => {
      if (!schedule || sessionScheduleDebt(error) === undefined) this.#commitLedger?.invalidate('ADVANCE_FAILED');
      throw error;
    });
  }

  async #advanceObservedNative(
    inputs: NativeInput[][],
    captureReplyFrame: boolean,
    transfer: boolean,
    delivery?: NativePersistenceDelivery,
    persistenceBoundary?: 'yield/1',
    schedule?: SessionScheduleSelection,
  ): Promise<NativeAdvance> {
    if (this.#failed)
      throw new ProjectError(
        'NATIVE_LIFECYCLE_FAILED',
        'Restore before advancing a failed session.',
      );
    const current = this.#identity!;
    if (delivery && delivery.session !== current.session)
      throw new ProjectError(
        'NATIVE_PERSISTENCE_SESSION_CONFLICT',
        'Persistence result belongs to another world.',
      );
    const controllerPort = this.#render as Partial<NativeControllerRenderPort> | undefined;
    const combined = transfer && !captureReplyFrame && controllerPort?.advanceControllerVersion === 'native-advance-controller/1'
      && controllerPort.committedPoseCatalog && controllerPort.acceptControllerPacket && controllerPort.committedPoseSelection?.length
      ? controllerPort as NativeControllerRenderPort : undefined;
    const command = {
        op: 'advance',
        ...(schedule ? { schedule } : {}),
        request: {
          protocol: 'native-session/6',
          session: current.session,
          revision: current.revision,
          sequence: this.#sequence,
          expected_tick: current.tick,
          ticks: inputs.length,
          inputs,
          ...(persistenceBoundary
            ? { persistence_boundary: persistenceBoundary }
            : {}),
          ...(delivery?.inputs.length
            ? { persistence_inputs: delivery.inputs }
            : {}),
        },
      };
    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;
    let result: NativeAdvance;
    if (combined) {
      try {
        envelope = nativeAdvanceControllerEnvelope(await this.#client.request({op: 'advance_controller', ...(schedule ? {schedule} : {}), delivery: 'native-animation-pose-binary-f64/1', request: {
          version: 'native-advance-controller/1', advance: command.request, actors: copyNativeAnimationPoseSelections(combined.committedPoseSelection),
        }}, false, {binaryPose: true}));
        result = envelope.advance;
      } catch (error) {
        if (!schedule || sessionScheduleDebt(error) === undefined) { this.#failed = true; await this.#client.dispose(); }
        throw error;
      }
    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);
    return this.#admitAdvance(result, inputs.length, transfer, persistenceBoundary, envelope, combined);
  }

  /** One shared admission path for requested replies and autonomous commits. */
  async #admitAdvance(
    result: NativeAdvance, count: number, transfer: boolean,
    persistenceBoundary?: 'yield/1',
    envelope?: ReturnType<typeof nativeAdvanceControllerEnvelope>,
    combined?: NativeControllerRenderPort,
    autonomous = false,
  ): Promise<NativeAdvance> {
    const current = this.#identity!;
    if (
      !result ||
      typeof result !== 'object' ||
      result.component_observation !== this.#componentObservation ||
      result.protocol !== 'native-session/6' ||
      !validNativeSdkAccessWork(
        result.sdk_access_work,
        this.#observeSdkAccess,
      ) ||
      !validNativeWorldWork(result.world_work, this.#observeSdkAccess) ||
      !validNativeBackendWork(
        result.backend_work,
        this.#observeSdkAccess,
        this.#hasPhysics,
        this.#hasNavigation,
      ) ||
      !validNativeContactWork(
        result.contact_work,
        this.#observeSdkAccess,
        this.#hasContactStay,
      ) ||
      !validNativeSpatialWork(result.spatial_work, this.#observeSdkSpatial) ||
      !validNativeSdkSpatialWork(
        result.sdk_spatial_work,
        this.#observeSdkSpatial,
      ) ||
      !result.work ||
      ![
        result.work.module_compilations,
        result.work.module_instantiations,
        result.work.system_calls,
      ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      (result.failure !== null &&
        (!result.failure ||
          typeof result.failure.code !== 'string' ||
          typeof result.failure.detail !== 'string')) ||
      result.session !== current.session ||
      result.revision !== current.revision ||
      result.sequence !== this.#sequence ||
      result.start_tick !== current.tick ||
      !Number.isSafeInteger(result.next_tick) ||
      !Array.isArray(result.ticks) ||
      result.next_tick !== current.tick + result.ticks.length ||
      result.ticks.length > count ||
      !result.ticks.every(isRecordsTick) ||
      (result.failure === null &&
        result.persistence_yield === undefined &&
        result.ticks.length !== count) ||
      !validNativePersistenceYield(
        result.persistence_yield,
        persistenceBoundary,
        count,
        result.ticks.length,
        result.failure !== null,
        this.#persistenceYieldVersion,
      ) ||
      (result.failure !== null && result.ticks.length >= count) ||
      !validNativeSystemCost(result.system_cost, this.#observeSystemCost, current.tick, result.ticks.length, result.failure !== null) ||
      !validNativeTickTiming(
        result.timing,
        this.#observeTiming,
        current.tick,
        result.ticks.length,
        result.failure !== null,
      )
    ) {
      this.#failed = true;
      await this.#client.dispose();
      throw new ProjectError(
        'NATIVE_LIFECYCLE_RESPONSE',
        'Invalid advance receipt.',
      );
    }
    this.#commitLedger?.record(result);
    let poses: Promise<{ok:true;accept:(()=>void)|undefined}|{ok:false;error:unknown}> | undefined;
    try {
      const changes = transfer
        ? this.#projection?.applyTransferredRecords(
            result.ticks,
            this.#render !== undefined ||
              this.#audio !== undefined ||
              this.#uiState !== undefined,
          )
        : this.#projection?.applyRecords(
            result.ticks,
            this.#render !== undefined ||
              this.#audio !== undefined ||
              this.#uiState !== undefined,
          );
      // The complete world delta is now committed. The installed controller
      // request reads only this world and immutable bindings; native sampling
      // can run while synchronous presentation conversion uses the same Tick.
      // Handle rejection immediately, but retain original projection-error
      // priority and publish neither result until both stages have succeeded.
      if (!autonomous && !envelope && result.failure === null && this.#render &&
          (this.#render as Partial<NativeControllerRenderPort>).poseRequestsBeforeUpdate === true) {
        poses = this.#readControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick})
          .then(accept=>({ok:true as const,accept}),error=>({ok:false as const,error}));
      }
      if (changes) {
        this.#render?.update(this.#projection!, changes);
        if (this.#selectedRender && this.#render?.error)
          throw new ProjectError(
            this.#render.error.code,
            this.#render.error.message,
          );
        this.#audio?.update(this.#projection!, changes);
        this.#uiState?.update(this.#projection!, changes);
      }
      if (autonomous && !envelope && result.failure === null && this.#render && 'controllerVersion' in this.#render
        && (this.#render as NativeControllerRenderPort).poseRequests(this.#projection!).length)
        throw new ProjectError('NATIVE_RUN_LOOP_CONTROLLER', 'Committed controller actors require a native combined receipt.');
      if (envelope && combined) {
        const requests = result.failure === null ? copyNativeAnimationPoseRequests(combined.poseRequests(this.#projection!)) : undefined;
        validateAdvanceControllerPresentation(envelope, requests);
        if (requests) {
          const packet = decodeCommittedPoseBinaryTransport(envelope.pose, combined.committedPoseCatalog!, requests, {...current, tick: result.next_tick});
          if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');
          combined.acceptControllerPacket!(packet);
        }
      } else if (poses) {
        const prepared = await poses;
        if (!prepared.ok) throw prepared.error;
        prepared.accept?.();
      } else if (!autonomous && result.failure === null && this.#render)
        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});
    } catch (error) {
      this.#failed = true;
      await this.#client.dispose();
      await poses;
      throw error;
    }
    this.#identity = { ...current, tick: result.next_tick };
    this.#sequence++;
    this.#failed = result.failure !== null;
    return result;
  }

  checkpoint(captureReplyFrame = false): Promise<unknown> {
    return this.#enqueue(() =>
      this.#client.request(
        {
          op: 'checkpoint',
          session: this.#identity!.session,
          revision: this.#identity!.revision,
        },
        captureReplyFrame,
      ),
    );
  }

  /** Internal worker forwarding; the final host owns the decoded checkpoint. */
  checkpointForHost(): Promise<string> {
    return this.#enqueue(() =>
      this.#client.requestFrame({
        op: 'checkpoint',
        session: this.#identity!.session,
        revision: this.#identity!.revision,
      }),
    );
  }

  restore(snapshot: unknown): Promise<void> {
    const checkpoint = structuredClone(snapshot);
    const components =
      checkpoint !== null && typeof checkpoint === 'object'
        ? (checkpoint as { components?: unknown }).components
        : undefined;
    return this.#restore(
      checkpoint,
      Array.isArray(components) ? components.length : 0,
    );
  }

  async #captureForSave(
    inputs: NativePersistenceDelivery['inputs'] = [],
  ): Promise<unknown> {
    const checkpoint = await this.#client.request({
      op: this.#hasPhysics ? 'checkpoint_physics' : 'checkpoint',
      session: this.#identity!.session,
      revision: this.#identity!.revision,
      ...(this.#hasPhysics ? { persistence_inputs: inputs } : {}),
    });
    if (!this.#hasPhysics && inputs.length)
      projectPersistenceOutcomes(checkpoint, inputs);
    return checkpoint;
  }

  /** Host composition supplies storage. Explicit saves only; never automatic per Tick. */
  savePersistent(store: PlayerSaveStore, slot: string) {
    return this.#enqueue(async () => {
      this.#assertSaveRevision();
      const checkpoint = await this.#captureForSave();
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before save commit.',
        );
      this.#assertSaveRevision();
      const saved = store.write(
        slot,
        this.#hasPhysics ? 3 : 1,
        this.#hasPhysics
          ? createNativePhysicsSave(
              checkpoint,
              this.#projectRevision,
              this.#scenePath,
            )
          : {
              version: 'native-persistent-save/1',
              projectRevision: this.#projectRevision,
              scene: this.#scenePath,
              checkpointJson: encodeNativeCheckpoint(checkpoint),
            },
      );
      return {
        version: 'native-save-receipt/1' as const,
        status: 'saved' as const,
        slot,
        tick: this.tick,
        ...saved,
      };
    });
  }

  loadPersistent(store: PlayerSaveStore, slot: string) {
    return this.#enqueue(async () => {
      this.#assertSaveRevision();
      const loaded = store.read(slot);
      if (loaded.status === 'missing')
        return {
          version: 'native-save-receipt/1' as const,
          status: 'missing' as const,
          slot,
          tick: this.tick,
        };
      if (this.#hasPhysics) {
        if (loaded.dataVersion !== 3)
          throw new ProjectError(
            'NATIVE_SAVE_FORMAT',
            'Expected complete physical save.',
          );
        const checkpoint = readNativePhysicsSave(
          loaded.data,
          this.#projectRevision,
          this.#scenePath,
        );
        await this.#restoreNow(checkpoint);
      } else {
        if (loaded.dataVersion !== 1)
          throw new ProjectError(
            'NATIVE_SAVE_FORMAT',
            'Unsupported native save data version.',
          );
        const saved = readNativePersistentSave(
          loaded.data,
          this.#projectRevision,
          this.#scenePath,
        );
        let checkpoint: unknown;
        try {
          checkpoint = JSON.parse(saved.checkpointJson);
        } catch {
          throw new ProjectError(
            'NATIVE_SAVE_DATA_INVALID',
            'Invalid checkpoint JSON.',
          );
        }
        await this.#restoreNow(checkpoint);
      }
      return {
        version: 'native-save-receipt/1' as const,
        status: 'loaded' as const,
        slot,
        tick: this.tick,
        sha256: loaded.sha256,
      };
    });
  }

  #assertSaveRevision() {
    const definition = this.#prepare('save-revision');
    if (
      definition.command.project_revision !== this.#projectRevision ||
      definition.scenePath !== this.#scenePath
    )
      throw new ProjectError(
        'NATIVE_SAVE_REVISION_CONFLICT',
        'Project dependencies changed since this session opened.',
      );
  }

  /** Internal worker handoff only. MessagePort already cloned this graph from the
   * caller; the receiver must relinquish every reference after this call. This
   * is not a game SDK/MCP entrypoint. Ordinary callers must use restore(). */
  restoreTransferredCheckpoint(checkpoint: unknown): Promise<void> {
    return this.#restore(checkpoint);
  }

  #restore(checkpoint: unknown, publicCopiedComponents = 0): Promise<void> {
    return this.#enqueue(() =>
      this.#restoreNow(checkpoint, false, publicCopiedComponents),
    );
  }

  async #restoreNow(
    checkpoint: unknown,
    cancelPending = false,
    publicCopiedComponents = 0,
  ): Promise<void> {
    this.#commitLedger?.invalidate('WORLD_RESTORED');
    const project = this.#prepare('restore').command;
    let projection: ProjectionWorld | undefined;
    let restored: OpenReceipt;
    if (project.physics) {
      restored = await this.#client.request<OpenReceipt>({
        op: 'restore_physics',
        program: project,
        checkpoint,
        expected_session: this.#identity!.session,
        expected_revision: this.#identity!.revision,
        cancel_pending_persistence: cancelPending,
        include_projection: this.#observe,
        ...(this.#componentObservation
          ? { component_observation: this.#componentObservation }
          : {}),
        ...(this.#observeTiming ? { observe_timing: true } : {}),
        ...(this.#observeSystemCost ? { observe_system_cost: true } : {}),
        ...(this.#observeSdkAccess ? { observe_sdk_access: true } : {}),
        ...(this.#observeSdkSpatial ? { observe_sdk_spatial: true } : {}),
      });
      try {
        projection = this.#observe
          ? this.#ports.transferredWorld(
              restored.checkpoint,
              this.#componentObservation ?? false,
            )
          : undefined;
      } catch (error) {
        this.#failed = true;
        await this.#client.dispose();
        throw error;
      }
    } else {
      projection = this.#observe
        ? this.#ports.transferredWorld(
            checkpoint,
            this.#componentObservation ?? false,
          )
        : undefined;
      restored = await this.#client.request<OpenReceipt>(
        {
          op: 'restore',
          ...(project.tick_watchdog ? { tick_watchdog: project.tick_watchdog } : {}),
          ...(this.#componentObservation
            ? { component_observation: this.#componentObservation }
            : {}),
          ...(this.#observeTiming ? { observe_timing: true } : {}),
          ...(this.#observeSystemCost ? { observe_system_cost: true } : {}),
          ...(this.#observeSdkAccess ? { observe_sdk_access: true } : {}),
          ...(this.#observeSdkSpatial ? { observe_sdk_spatial: true } : {}),
          ...(project.object_states ? { object_state_model: true } : {}),
          ...(project.spatial ? { spatial: project.spatial } : {}),
          ...(project.game_pause ? { game_pause: project.game_pause } : {}),
          ...(project.game_flow ? { game_flow: project.game_flow } : {}),
          ...(project.persistence ? { persistence: project.persistence } : {}),
          ...(project.animation ? { animation: project.animation } : {}),
          ...(project.audio ? { audio: project.audio } : {}),
          ...(project.activity ? { activity: project.activity } : {}),
          ...(project.scene_composition ? { scene_composition: project.scene_composition } : {}),
          ...(project.behaviors ? { behaviors: project.behaviors } : {}),
          ...(project.persistence_regions ? { persistence_regions: project.persistence_regions } : {}),
          ...(project.physics_residency ? { physics_residency: project.physics_residency } : {}),
          expected_session: this.#identity!.session,
          expected_revision: this.#identity!.revision,
          project_revision: project.project_revision,
          input_actions: project.input_actions,
          registry: project.registry,
          modules: project.modules,
          systems: project.systems,
          checkpoint,
        },
        false,
        { preserveSignedZero: true },
      );
    }
    let next: Identity;
    try {
      if (this.#closed)
        throw new ProjectError(
          'NATIVE_LIFECYCLE_CLOSED',
          'Session closed before restore publication.',
        );
      next = identity(restored, this.#componentObservation);
      if (project.object_states && projection)
        projection.installObjectState(
          restored.object_metadata,
          restored.transforms2d,
          project.spatial === 'bounds3d-snapshot/1' ||
            project.spatial === 'mixed-spatial-snapshots/1'
            ? (restored.transforms3d ?? null)
            : restored.transforms3d,
        );
    } catch (error) {
      this.#failed = true;
      await this.#client.dispose();
      throw error;
    }
    let render: RenderProjectionPort | undefined;
    try {
      render = projection ? this.#render?.recreate(projection) : undefined;
      if (render) await this.#refreshControllerPoses(render, projection!, next);
      if (this.#selectedRender && render?.error)
        throw new ProjectError(render.error.code, render.error.message);
    } catch (error) {
      // The runtime has already restored its world. A rejected derived
      // presentation cannot publish the previous frame or safely continue.
      this.#failed = true;
      await this.#client.dispose();
      throw error;
    }
    if (projection && next.tick !== projection.tick) {
      this.#failed = true;
      await this.#client.dispose();
      throw new ProjectError(
        'NATIVE_LIFECYCLE_RESPONSE',
        'Restore Tick does not match checkpoint.',
      );
    }
    this.#identity = next;
    this.#projection = projection;
    this.#publicRestoreCopiedComponents = publicCopiedComponents;
    this.#render = render;
    this.#audio = projection ? this.#audio?.recreate(projection) : undefined;
    this.#uiState = this.#createUiState(projection);
    this.#sequence = 0;
    this.#failed = false;
    this.#projectRevision = project.project_revision;
    this.#hasPhysics = project.physics !== undefined;
    this.#hasNavigation = project.navigation !== undefined;
    this.#hasContactStay = project.physics?.version === 'native-physics/4';
    this.#persistenceOutcomes = [];
    this.#runLoopPendingPersistence = [];
  }

  close(onCommit: (commit: NativeRunLoopAdmission) => void = () => {}): Promise<void> {
    if (this.#client instanceof NativeRunLoopSessionClient) {
      this.#runLoopClosing ??= this.#closeRunLoop(onCommit);
      return this.#runLoopClosing;
    }
    return this.#closeTransport();
  }
  async #closeRunLoop(onCommit: (commit: NativeRunLoopAdmission) => void): Promise<void> {
    this.#runLoopRetiring = true;
    try {
      const loop = this.#runLoop();
      // A cold/configure operation cannot be waiting for an autonomous Tick.
      // An active stream read must instead be woken by native pause first.
      if (!loop.configured) await this.#tail;
      if (this.#identity && loop.configured) {
        const paused = await this.#pauseRunLoop(onCommit,true);
        const cancelled = await loop.cancelInputs(this.#identity);
        this.#runLoopRetirement = {admitted:paused.admitted,cancelled};
      }
    } catch (error) {
      this.#commitLedger?.invalidate('RUN_LOOP_RETIREMENT_FAILED');
      throw error;
    } finally {await this.#closeTransport();}
  }
  async #closeTransport(): Promise<void> {
    this.#closed = true;
    this.#resourceCost = undefined;
    this.#projection = undefined;
    this.#publicRestoreCopiedComponents = 0;
    this.#render = undefined;
    this.#audio = undefined;
    this.#uiState = undefined;
    this.#persistenceOutcomes = [];
    this.#runLoopPendingPersistence = [];
    await this.#client.dispose();
    await this.#tail;
    this.#commitLedger?.close();
    this.#resourceCost = undefined;
    // Keep the final cleanup after all queued work has settled, including
    // candidates prepared before close won their publication boundary.
    this.#projection = undefined;
    this.#render = undefined;
    this.#audio = undefined;
    this.#uiState = undefined;
  }
}
