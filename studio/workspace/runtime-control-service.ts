import {SCRIPT_DEBUG_WORLD,WORLD_SAVE,WORLD_LOAD,WORLD_COMMANDS,type WorldCapture,type WorldPrepared,type WorldReceipt,type WorldCandidate,type WorldSaveResult} from '../contracts/script-debug-world.ts';
import {prepareDebugWorldSource,saveDebugWorldSource} from './debug-world-source.ts';
import type {ScriptProgressCapture,ScriptProgressSavePrepared} from '../contracts/script-debug-save.ts';
import {SCRIPT_DEBUG_SAVE,SCRIPT_DEBUG_SAVE_COMMAND,type ScriptProgressSaveReceipt,type ScriptProgressSaveResult} from '../contracts/script-debug-save.ts';
import {saveDebugProgressSource} from './debug-progress-save-source.ts';
import {prepareDebugProgressSource} from './debug-progress-source.ts';
import {SCRIPT_DEBUG_PROGRESS_COMMAND,SCRIPT_DEBUG_PROGRESS_LOAD,SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT,SCRIPT_DEBUG_PROGRESS_LOAD_WORLD,validDebugProgressSlot,type ScriptDebugProgressCandidate} from '../contracts/script-debug-progress.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG,validateSaveEvolutionDebugSelection} from '../contracts/save-evolution-debug.ts';
import { CommittedPublicationOwner } from './committed-publication-owner.ts';
import {SCRIPT_DEBUG_COMMANDS,SCRIPT_DEBUG_VERSION,type ScriptDebugView} from '../contracts/script-debug.ts';
import {NativeRuntimeStreamOwner} from './native-runtime-stream-owner.ts';
import {copyNativeObservationKeys} from '../resource-validation/native-component-observation.ts';
import type {NativeRunLoopPersistenceReport} from '../runtime-host/native-project-session.ts';
import type {NativeAdvanceSummary} from '../contracts/session-data.ts';
import { NativeUiSessionOwnerV2 } from '../runtime-host/native-ui-session-owner-v2.ts';
import { inspectGameRuntimeSelection } from '../capabilities/runtime-support.ts';
import { prepareNativeUiSessionSourceV2 } from '../compiler/native-ui-session-source-v2.ts';
import { usesNativeUiDocument2 } from '../compiler/native-ui-catalog.ts';
import { readNativeUiPresentationResourceV2 } from '../compiler/native-ui-presentation-resource-v2.ts';
import { verifyNativeUiFontSourceV2 } from '../compiler/native-ui-font-verification-v2.ts';
import type { NativeUiCommandV2, NativeUiDeliveryV2 } from '../contracts/native-ui-session-v2.ts';
import type { NativeUiViewSummaryV2 } from '../contracts/native-ui-view-v2.ts';
import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import type { NativeSystemCost } from '../contracts/session-data.ts';
import type { NativeStudioCommitCollection } from '../contracts/native-commit-ledger.ts';
import { ProjectError } from '../contracts/project.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';
import { nativeRuntimeCompileDiagnostics } from './native-runtime-compile-diagnostics.ts';
import {
  type NativeInput,
  type NativePersistentAdvance,
} from '../contracts/session-data.ts';
import { NativeSessionHost } from './session-host-service.ts';
import { NativeSessionScheduler, SESSION_SCHEDULE, sessionScheduleDebt } from '../runtime-host/native-session-schedule.ts';
import { NativeStudioInputAudit } from '../runtime-host/native-studio-input-audit.ts';
import { NATIVE_STUDIO_INPUT_POLICY,NATIVE_STUDIO_STREAM_INPUT_POLICY } from '../runtime-host/native-studio-input-policy.ts';
import { NativeInputRecording } from '../runtime-host/native-input-recording.ts';
import { runtimeProjectRevision } from '../runtime-host/runtime-input-log.ts';
import { prepareNativeProjectDefinition } from '../compiler/native-project-loader.ts';
import { resolveNativeSceneManifest } from '../compiler/native-scene-catalog.ts';
import {verifySourceHandoff} from './source-handoff.ts';
import { readNativePhysicalActions } from '../runtime-host/native-physical-actions.ts';
import { join, dirname, resolve } from 'node:path';
import { NativeUiSessionOwner } from '../runtime-host/native-ui-session-owner.ts';
import {
  executeNativeUiCommand,
  NATIVE_UI_COMMANDS,
} from '../commands/native-ui-commands.ts';
import type {
  NativeUiInputEvent,
  NativeUiStatePublication,
} from '../contracts/native-ui-protocol.ts';
import { readProjectManifest } from '../project/project-schema.ts';
import type { NativeSceneTransition } from './scene-session-service.ts';
import type {
  NativeSdkAccessDiagnostic,
  NativeSdkAccessSample,
} from '../runtime-host/native-sdk-access-work.ts';
import type {
  NativeSdkSpatialDiagnostic,
  NativeSdkSpatialSample,
} from '../runtime-host/native-sdk-spatial-work.ts';
import type {
  NativeWorldWorkDiagnostic,
  NativeWorldWorkSample,
} from '../runtime-host/native-world-work.ts';
import type {
  NativeSpatialWorkDiagnostic,
  NativeSpatialWorkSample,
} from '../runtime-host/native-spatial-work.ts';

type Source = 'keyboard' | 'pointer' | 'gamepad' | 'replay' | 'automation';
const ARGUMENTS: Record<string, string[]> = {
  'runtime.start': ['scene', 'ticks', 'seed', 'continuous', 'recordInputs', 'costObservation', 'source'],
  'runtime.restart': ['ticks', 'seed', 'continuous', 'recordInputs', 'costObservation', 'source'],
  'runtime.resume': ['ticks', 'continuous'],
  'runtime.step_tick': ['scene', 'seed'],
  'runtime.advance_ticks': ['sessionId', 'generation', 'expectedTick', 'ticks'],
  'runtime.switch_scene': [
    'sceneId',
    'sessionId',
    'generation',
    'expectedTick',
  ],
  'runtime.stop': [],
  'runtime.pause': [],
  'runtime.input': ['action', 'value', 'source', 'tick'],
  'runtime.read_trace': ['components'],
  'runtime.read_state': [],
  'runtime.read_costs': ['domain'],
  'runtime.export_input_log': ['sessionId', 'generation', 'expectedTick'],
};
function argumentsFor(command: string, args: Record<string, unknown>): void {
  if (!Object.hasOwn(ARGUMENTS, command))
    fail(
      'NATIVE_STUDIO_COMMAND_UNSUPPORTED',
      `${command} is not yet supported by the native runtime.`,
    );
  if (Object.keys(args).some((key) => !ARGUMENTS[command]!.includes(key)))
    fail(
      'NATIVE_STUDIO_ARGUMENT_UNSUPPORTED',
      'Unsupported native runtime argument; initial commands/replay inputs require their native adapter.',
    );
  if (args.costObservation !== undefined && args.costObservation !== 'native-cost-observation/1' && args.costObservation !== 'native-cost-observation/2')
    fail('NATIVE_COST_SELECTION', 'Unsupported cost observation version.');
  if (command === 'runtime.read_costs' && !['systems', 'resource-fingerprints', 'resource-decode', 'gpu-residency', 'backend-phases'].includes(args.domain as string))
    fail('NATIVE_COST_DOMAIN', 'Select one supported cost observation domain.');
  if (args.continuous !== undefined && typeof args.continuous !== 'boolean')
    fail('NATIVE_STUDIO_ARGUMENT_UNSUPPORTED', 'continuous must be boolean.');
  if (args.recordInputs !== undefined && typeof args.recordInputs !== 'boolean')
    fail('NATIVE_STUDIO_ARGUMENT_UNSUPPORTED', 'recordInputs must be boolean.');
}
function fail(code: string, message: string): never {
  throw new ProjectError(code, message);
}
function ticks(value: unknown, fallback = 1): number {
  const n = value ?? fallback;
  if (!Number.isSafeInteger(n) || Number(n) < 1 || Number(n) > 8)
    fail('NATIVE_STUDIO_TICK_LIMIT', 'Advance accepts 1..8 ordered Ticks.');
  return Number(n);
}

/** Studio controls only. The native process owns and executes all gameplay. */
export class NativeStudioRuntime {
  readonly #commitCollection: NativeStudioCommitCollection | undefined;
  #commitCollectionError: string | undefined;
  get commitCollectionError() { return this.#commitCollectionError; }
  readonly #root: string;
  readonly #compilerBackend: NativeUiCompilerBackendV2 | undefined;
  readonly #executable: string;
  readonly #publication: CommittedPublicationOwner<RuntimeSessionSummary>;
  readonly #ui: NativeUiSessionOwner;
  readonly #ui2: NativeUiSessionOwnerV2;
  #ui2Summary: NativeUiViewSummaryV2 | undefined;
  #uiEpoch = 0;
  #uiResourceBusy = false;
  #uiOpening = false;
  #uiPreparingAbort: AbortController | undefined;
  #uiPreparation: Promise<void> | undefined;
  readonly #publishUi: (value: NativeUiStatePublication) => void;
  #uiBindings:
    | { token: string; document: string; actions: Map<string, string> }
    | undefined;
  #session: NativeSessionHost | undefined;
  readonly #executionChoice: 'native-run-loop/1' | undefined;
  #sourceDebug = false;
  #sourceDebugRevision: string | undefined;
  #sourceDebugMutation = false;
  #debugSaveAbort:AbortController|undefined;
  #debugSavePending:Promise<ScriptProgressSaveReceipt|WorldReceipt>|undefined;
  #debugLoadAbort:AbortController|undefined;
  #debugLoadPreparing:Promise<NativeSessionHost>|undefined;
  get #execution() { return this.#sourceDebug ? undefined : this.#executionChoice; }
  readonly #streams = new Map<NativeSessionHost,NativeRuntimeStreamOwner>();
  #stream: NativeRuntimeStreamOwner | undefined;
  #streamContinuous = false;
  #streamMaintenance: Promise<void> | undefined;
  #lastStreamPersistence: NativeRunLoopPersistenceReport | undefined;
  #retiredStreamWork: NativeRuntimeStreamOwner['work'] | undefined;
  #preparingSession: NativeSessionHost | undefined;
  #opening: Promise<NativeSessionHost> | undefined;
  #abort: AbortController | undefined;
  #timer: NativeSessionScheduler;
  #generation = 0;
  #sequence = 0;
  #status: RuntimeSessionSummary['status'] = 'stopped';
  #busy: Promise<unknown> | undefined;
  #advancing: Promise<void> | undefined;
  #retiring: Promise<void> | undefined;
  readonly #retiringHosts = new Set<NativeSessionHost>();
  #endTick = 0;
  #inputs = new Map<number, NativeInput[]>();
  #inputSequences = new Map<number, number[]>();
  #inputAudit = new NativeStudioInputAudit();
  #inputRecording: NativeInputRecording | undefined;
  #inputCount = 0;
  #seed = 0;
  #duration: number | null = null;
  #failure:
    | { code: string; message: string; file?: string; systemId?: string | null;
        diagnostics?: ReturnType<typeof nativeRuntimeCompileDiagnostics> }
    | undefined;
  #overloaded = false;
  #scheduleOverload: { initialDebtNs: number; tick: number } | undefined;
  #uiPublication: { token: string; generation: number; session: NativeSessionHost } | undefined;
  #uiPublicationFailure: { token: string; code: string; message: string } | undefined;
  #lastSceneTransition: NativeSceneTransition | undefined;
  #activeSceneId: string | undefined;
  #lastPersistence: NativePersistentAdvance | undefined;
  #costEnabled = false;
  #decodeCostEnabled = false;
  #costVersion: string | undefined;
  #systemCostSample: { session: string; revision: string; sequence: number; startTick: number; committedThroughTick: number; failedTick: boolean; data: NativeSystemCost } | undefined;
  #sdkAccessSample: NativeSdkAccessSample | undefined;
  #sdkSpatialSample: NativeSdkSpatialSample | undefined;
  #worldWorkSample: NativeWorldWorkSample | undefined;
  #spatialWorkSample: NativeSpatialWorkSample | undefined;
  #physicalActions = new Set<string>();
  #liveInputs = new Map<string, NativeInput>();
  // Host control intent, separate from the 256 accepted input slots.
  #releaseBarrier = new Map<string, Source>();
  #releaseDeferred = 0;
  #releaseQueued = 0;
  #releaseCancelled = 0;
  #releaseBatch = false;
  #restoreInputs:
    | {
        cancelled: Array<{ tick: number; frame: NativeInput[] }>;
        synchronized: NativeInput[];
      }
    | undefined;

  constructor(
    root: string,
    executable: string,
    publish: (summary: RuntimeSessionSummary) => void,
    publishUi: (value: NativeUiStatePublication) => void = () => {},
    compilerBackend?: NativeUiCompilerBackendV2,
    publishUi2: NativeUiDeliveryV2 = () => {},
    commitCollection?: NativeStudioCommitCollection,
    initialGeneration = 0,
    execution?: {version:'native-run-loop/1'},
  ) {
    if(execution!==undefined&&execution?.version!=='native-run-loop/1')
      fail('NATIVE_RUN_LOOP_SELECTION','Unsupported trusted execution owner.');
    this.#executionChoice=execution?.version;
    if (!Number.isSafeInteger(initialGeneration) || initialGeneration < 0 || initialGeneration >= Number.MAX_SAFE_INTEGER - 2)
      fail('RUNTIME_OWNER_GENERATION', 'Invalid trusted runtime generation.');
    this.#generation = initialGeneration;
    if (commitCollection !== undefined && (!commitCollection || commitCollection.version !== 'studio-commit-collection/1' ||
        typeof commitCollection.retired !== 'function'))
      fail('NATIVE_COMMIT_COLLECTION_SELECTION', 'Unsupported trusted commit collection.');
    this.#commitCollection = commitCollection ? Object.freeze({ ...commitCollection }) : undefined;
    this.#root = root;
    this.#compilerBackend = compilerBackend
      ? Object.freeze({ ...compilerBackend })
      : undefined;
    this.#executable = executable;
    this.#publication = new CommittedPublicationOwner(publish, error => {
      // A timer has no command caller. Preserve failed-session state even when
      // its notification consumer also throws; never retry a reliable payload.
      try { this.#recordFailure(error); } catch { /* failure remains in summary() */ }
    });
    this.#publishUi = publishUi;
    this.#ui2 = new NativeUiSessionOwnerV2({
      executable: join(dirname(executable), process.platform === 'win32' ? 'ui-runtime-v2.exe' : 'ui-runtime-v2'),
      projectRoot: root,
      observeWork: false,
      publish: publishUi2,
    });
    this.#timer = new NativeSessionScheduler(() => this.#session, async () => {
      if (this.#busy || this.#status !== 'running') return false;
      await this.#advance(1, true);
      return true;
    }, error => this.#recordFailure(error), (debtNs) => {
      this.#overloaded = true;
      this.#scheduleOverload = { initialDebtNs: debtNs, tick: this.#session?.identity?.tick ?? 0 };
      this.#status = 'paused';
      this.#emit();
    });
    this.#ui = new NativeUiSessionOwner(
      root,
      join(
        dirname(executable),
        process.platform === 'win32' ? 'ui-runtime.exe' : 'ui-runtime',
      ),
    );
  }
  uiDocuments() {
    return (
      this.#require().uiCatalog ?? {
        version: 'native-ui-catalog/1',
        documents: [],
      }
    );
  }
  async openUiDocument(id: string, viewport: [number, number]) {
    const generation = this.#generation;
    if (usesNativeUiDocument2(this.uiDocuments().version)) return this.#openUi2(id, viewport, true);
    const document = this.uiDocuments().documents.find(
      (document) => document.id === id,
    );
    if (!document)
      throw new ProjectError(
        'NATIVE_UI_DOCUMENT_UNKNOWN',
        'UI document is not in the active project catalog.',
      );
    const result = await this.openUi(
      document.source,
      viewport,
      document.sha256,
    );
    this.#uiBindings = {
      token: result.token,
      document: id,
      actions: new Map(
        document.bindings?.map((binding) => [binding.node, binding.action]),
      ),
    };
    await this.#initializeUiState(result.token, id, generation);
    return result;
  }
  async openUi(
    source: string,
    viewport: [number, number],
    expectedSha256?: string,
  ) {
    this.#require();
    const catalog = this.uiDocuments();
    if (usesNativeUiDocument2(catalog.version)) {
      const document = catalog.documents.find(row => row.source === source);
      if (!document || (expectedSha256 !== undefined && document.sha256 !== expectedSha256))
        throw new ProjectError('NATIVE_UI_DOCUMENT_UNKNOWN', 'UI2 preview must select an active compiled source.');
      return this.#openUi2(document.id, viewport, false);
    }
    this.#uiBindings = undefined;
    const generation = this.#generation;
    const closing = this.#closeUiSessions();
    const epoch = this.#uiEpoch;
    await closing;
    if (epoch !== this.#uiEpoch) throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI open superseded.');
    const result = await this.#ui.open(source, viewport, expectedSha256);
    if (generation !== this.#generation)
      throw new ProjectError(
        'NATIVE_UI_SESSION_STALE',
        'Game world changed while opening UI.',
      );
    return result;
  }
  uiCurrent() {
    return (this.#ui2Summary && this.#ui2.owns(this.#ui2Summary.token) ? this.#ui2Summary : undefined) ?? this.#ui.summary ?? null;
  }
  #closeUiSessions() {
    this.#uiEpoch++;
    this.#uiPreparingAbort?.abort();
    this.#uiPublication = undefined;
    this.#uiPublicationFailure = undefined;
    this.#ui2Summary = undefined;
    return Promise.allSettled([this.#ui.close(), this.#ui2.close(), this.#uiPreparation]).then(results => {
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    });
  }
  async #openUi2(id: string, viewport: [number, number], bind: boolean) {
    if (this.#uiOpening)
      throw new ProjectError('NATIVE_UI_SESSION_BUSY', 'One UI2 open may be in flight.');
    this.#uiOpening = true;
    try { return await this.#prepareAndOpenUi2(id, viewport, bind); }
    finally { this.#uiOpening = false; }
  }
  async #prepareAndOpenUi2(id: string, viewport: [number, number], bind: boolean) {
    const generation = this.#generation;
    const catalog = this.uiDocuments();
    const document = catalog.documents.find(row => row.id === id);
    if (!document) throw new ProjectError('NATIVE_UI_DOCUMENT_UNKNOWN', id);
    this.#uiBindings = undefined;
    const closing = this.#closeUiSessions();
    const epoch = this.#uiEpoch;
    await closing;
    if (epoch !== this.#uiEpoch || generation !== this.#generation)
      throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI2 open superseded.');
    const assertCurrent = () => {
      if (epoch !== this.#uiEpoch || generation !== this.#generation)
        throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI2 preparation superseded.');
    };
    const abort = new AbortController();
    this.#uiPreparingAbort = abort;
    const preparation = prepareNativeUiSessionSourceV2(this.#root, catalog, id, this.#compilerBackend, assertCurrent, abort.signal);
    // Retirement joins completion even when admission is rejected by cancellation.
    // Keep only a void barrier here, not another retained resource source.
    const retired = preparation.then(() => {}, () => {});
    this.#uiPreparation = retired;
    const source = await preparation.finally(() => {
      if (this.#uiPreparingAbort === abort) this.#uiPreparingAbort = undefined;
      if (this.#uiPreparation === retired) this.#uiPreparation = undefined;
    });
    assertCurrent();
    const opened = 'kind' in source
      ? await this.#ui2.openWithProjectResources(source, viewport)
      : await this.#ui2.openWithResources(source, viewport);
    if (epoch !== this.#uiEpoch || generation !== this.#generation)
      throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI2 game world changed while opening.');
    this.#ui2Summary = Object.freeze({version:'native-ui-view/2', token:opened.token,
      source:Object.freeze({source:document.source,sha256:source.layout.sha256,bytes:source.layout.bytes}),
      nodes:source.layout.nodes,images:source.images,observeWork:false,
      ...('kind' in source ? {
        font:null, presentation:'native-ui-project-paint/1' as const,
        projectFont:{id:source.fonts.id,faces:source.fonts.fonts.map(({id,sha256,bytes})=>({id,sha256,bytes}))},
      } : {font:source.font.metadata})});
    this.#uiBindings = {token:opened.token,document:id,actions:new Map(bind ? document.bindings?.map(row => [row.node,row.action]) : [])};
    try {
      await this.#initializeUiState(opened.token, id, generation);
      return this.#ui2Summary!;
    } catch(error) {
      if(this.#ui2.owns(opened.token))await this.closeUi(opened.token);
      throw error;
    }
  }
  ui2Owns(token: string) { return this.#ui2.owns(token); }
  async ui2Resource(token: string, id: string) {
    return this.#ui2ResourceRead(token, id, (view, assertCurrent) =>
      readNativeUiPresentationResourceV2(this.#root, view,
        this.uiDocuments().resourcesV2?.sources ?? [], id, this.#compilerBackend, assertCurrent));
  }
  async ui2VerifyFont(token: string, id: string) {
    return this.#ui2ResourceRead(token, id, (view, assertCurrent) =>
      verifyNativeUiFontSourceV2(view, id, this.#compilerBackend, assertCurrent));
  }
  async #ui2ResourceRead<T>(token: string, id: string,
    read: (view: NativeUiViewSummaryV2, assertCurrent: () => void) => Promise<T>) {
    const view = this.#ui2Summary;
    const epoch = this.#uiEpoch;
    const generation = this.#generation;
    const assertCurrent = () => {
      if (!view || view.token !== token || !this.#ui2.owns(token) ||
          this.#ui2Summary !== view || this.#uiEpoch !== epoch || this.#generation !== generation)
        throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI resource owner retired.');
    };
    assertCurrent();
    if (typeof id !== 'string' || id.length > 256 || !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id))
      throw new ProjectError('NATIVE_UI_RESOURCE_INVALID', 'Expected a semantic UI resource ID.');
    if (this.#uiResourceBusy)
      throw new ProjectError('NATIVE_UI_RESOURCE_BUSY', 'One UI resource read may be in flight.');
    this.#uiResourceBusy = true;
    try {
      const resource = await read(view!, assertCurrent);
      assertCurrent();
      return resource;
    } finally {
      this.#uiResourceBusy = false;
    }
  }
  async ui2Command(token: string, command: NativeUiCommandV2) {
    const generation = this.#generation;
    if(command.op === 'patch') {
      const state = this.#require().uiCatalog?.stateDocuments?.find(row => row.id === this.#uiBindings?.document);
      if(command.text !== undefined || state?.bindings.some(row => row.node === command.id))
        throw new ProjectError('NATIVE_UI_STATE_AUTHORITATIVE', 'Change UI2 bound state through components and static text through source.');
    } else if(command.op === 'patch_batch' || command.op === 'patch_document') {
      throw new ProjectError('NATIVE_UI_STATE_AUTHORITATIVE', 'UI2 document state commits are runtime-owned.');
    }
    const reply = await this.#ui2.request(token, command);
    if(generation !== this.#generation || !this.#ui2.owns(token))
      throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI2 owner changed before command delivery.');
    const activated = reply.routed?.activated;
    const action = activated && this.#uiBindings?.token === token ? this.#uiBindings.actions.get(activated) : undefined;
    if(action) await this.queueInputAsync({action,value:1,source:command.op==='input' && command.event.type==='key_up'?'keyboard':'pointer'});
    return reply;
  }
  async uiPatch(
    token: string,
    node: string,
    fields: import('../contracts/native-ui-protocol.ts').NativeUiStatePatch,
  ) {
    const binding = this.#uiBindings;
    const stateDocument =
      binding?.token === token
        ? this.#require().uiCatalog?.stateDocuments?.find(
            (document) => document.id === binding.document,
          )
        : undefined;
    if (
      stateDocument &&
      (fields?.text !== undefined ||
        stateDocument.bindings.some((item) => item.node === node))
    )
      throw new ProjectError(
        'NATIVE_UI_STATE_AUTHORITATIVE',
        'Change bound UI through its component and static text through source to preserve the text budget.',
      );
    const reply = await this.#ui.patch(token, node, fields);
    if (reply.nodes.length)
      this.#publishUi({
        version: 'native-ui-publication/1',
        token,
        sequence: reply.sequence,
        focus: reply.focus,
        updates: reply.nodes.map((node) => ({
          node,
          sequence: reply.sequence,
        })),
      });
    return reply;
  }
  async #patchUiState(
    token: string,
    patches: readonly {
      node: string;
      fields: import('../contracts/native-ui-protocol.ts').NativeUiStatePatch;
    }[],
    generation: number,
    ignoreStale = false,
  ) {
    try {
      if (this.#ui2.owns(token)) {
        await this.#ui2.request(token, {op:'patch_document',patches:patches.map(row => ({id:row.node,...row.fields}))});
        if(generation !== this.#generation || this.#uiBindings?.token !== token)
          throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI2 owner changed during state projection.');
        return;
      }
      const reply = await this.#ui.patchDocument(token, patches);
      if (generation !== this.#generation || this.#uiBindings?.token !== token)
        throw new ProjectError(
          'NATIVE_UI_SESSION_STALE',
          'UI owner changed during state projection.',
        );
      if (reply.nodes.length)
        this.#publishUi({
          version: 'native-ui-publication/1',
          token,
          sequence: reply.sequence,
          focus: reply.focus,
          updates: reply.nodes.map((node) => ({
            node,
            sequence: reply.sequence,
          })),
        });
    } catch (error) {
      if (
        ignoreStale &&
        error instanceof ProjectError &&
        error.code === 'NATIVE_UI_SESSION_STALE'
      )
        return;
      throw error;
    }
  }
  async #initializeUiState(token: string, document: string, generation: number) {
    const session = this.#require();
    // Initial state is a full snapshot; subsequent commits remain in the same
    // bounded decoder until that initial publication establishes the baseline.
    session.takeUiStateChanges();
    const initial = session.uiStateSnapshot(document);
    const publication = { token, generation, session };
    this.#uiPublication = publication;
    let initialized = false;
    try {
      if (initial?.length) await this.#patchUiState(token, initial, generation);
      initialized = true;
    } finally {
      if (this.#uiPublication === publication) {
        this.#uiPublication = undefined;
        if (initialized) this.#publishUiState(session, generation);
      }
    }
  }
  #publishUiState(session: NativeSessionHost, generation: number) {
    const binding = this.#uiBindings;
    if (
      !binding ||
      session !== this.#session ||
      generation !== this.#generation ||
      this.#uiPublication ||
      this.#uiPublicationFailure?.token === binding.token
    )
      return;
    // The decoder already coalesces complete fields per admitted node. Leave
    // its bounded journal undrained while a consumer owns the previous batch.
    const change = session.takeUiStateChanges();
    if (!change) return;
    const patches = change.changes
      .filter((row) => row.document === binding.document)
      .map((row) => ({ node: row.node, fields: row.fields }));
    if (!patches.length) return;
    const publication = { token: binding.token, generation, session };
    this.#uiPublication = publication;
    void this.#patchUiState(binding.token, patches, generation, true).then(
      () => {
        if (this.#uiPublication !== publication) return;
        this.#uiPublication = undefined;
        this.#publishUiState(session, generation);
      },
      (error: unknown) => {
        if (this.#uiPublication !== publication || session !== this.#session || generation !== this.#generation) return;
        this.#uiPublication = undefined;
        this.#uiPublicationFailure = {
          token: binding.token,
          code: error instanceof ProjectError ? error.code : 'NATIVE_UI_STATE_DELIVERY_FAILED',
          message: error instanceof Error ? error.message : String(error),
        };
        this.#emit();
      },
    );
  }
  uiSnapshot(token: string) {
    return this.#ui.snapshot(token);
  }
  async uiInput(token: string, event: NativeUiInputEvent) {
    const generation = this.#generation;
    const reply = await this.#ui.input(token, event);
    if (generation !== this.#generation || !this.#ui.owns(token))
      throw new ProjectError(
        'NATIVE_UI_SESSION_STALE',
        'UI owner changed before activation dispatch.',
      );
    const action =
      this.#uiBindings?.token === token && reply.routed.activated
        ? this.#uiBindings.actions.get(reply.routed.activated)
        : undefined;
    if (action)
      await this.queueInputAsync({
        action,
        value: 1,
        source: event.type === 'key_up' ? 'keyboard' : 'pointer',
      });
    return reply;
  }
  uiResize(token: string, size: [number, number]) {
    return this.#ui.resize(token, size);
  }
  uiScroll(token: string, node: string, offset: number) {
    return this.#ui.scroll(token, node, offset);
  }
  closeUi(token: string) {
    if (this.#uiBindings?.token === token) {
      this.#uiBindings = undefined;
      this.#uiPublication = undefined;
      this.#uiPublicationFailure = undefined;
    }
    if(this.#ui2.owns(token)) {
      this.#ui2Summary = undefined;
      return this.#ui2.closeToken(token);
    }
    return this.#ui.closeToken(token);
  }

  ownsInputSession(sessionId: unknown, generation: unknown): boolean {
    return (
      this.#session?.identity?.session === sessionId &&
      this.#generation === generation
    );
  }
  #sdkAccessDiagnostic(): NativeSdkAccessDiagnostic {
    const identity = this.#session?.identity;
    const sample = this.#sdkAccessSample;
    const base = {
      version: 'native-sdk-access-diagnostics/1' as const,
      qualification: 'NOT_EVALUATED' as const,
    };
    if (!identity) return { ...base, status: 'NO_SESSION' };
    if (
      !sample ||
      sample.session !== identity.session ||
      sample.revision !== identity.revision
    )
      return { ...base, status: 'NOT_SAMPLED' };
    return { ...base, status: 'OBSERVED', sample: structuredClone(sample) };
  }

  #sdkSpatialDiagnostic(): NativeSdkSpatialDiagnostic {
    const identity = this.#session?.identity;
    const sample = this.#sdkSpatialSample;
    const base = {
      version: 'native-sdk-spatial-diagnostics/1' as const,
      qualification: 'NOT_EVALUATED' as const,
    };
    if (!identity) return { ...base, status: 'NO_SESSION' };
    if (
      !sample ||
      sample.session !== identity.session ||
      sample.revision !== identity.revision
    )
      return { ...base, status: 'NOT_SAMPLED' };
    return { ...base, status: 'OBSERVED', sample: structuredClone(sample) };
  }

  #worldWorkDiagnostic(): NativeWorldWorkDiagnostic {
    const identity = this.#session?.identity;
    const sample = this.#worldWorkSample;
    const base = {
      version: 'native-world-work-diagnostics/1' as const,
      qualification: 'NOT_EVALUATED' as const,
    };
    if (!identity) return { ...base, status: 'NO_SESSION' };
    if (
      !sample ||
      sample.session !== identity.session ||
      sample.revision !== identity.revision
    )
      return { ...base, status: 'NOT_SAMPLED' };
    return { ...base, status: 'OBSERVED', sample: structuredClone(sample) };
  }

  #spatialWorkDiagnostic(): NativeSpatialWorkDiagnostic {
    const identity = this.#session?.identity;
    const sample = this.#spatialWorkSample;
    const base = {
      version: 'native-spatial-work-diagnostics/1' as const,
      qualification: 'NOT_EVALUATED' as const,
    };
    if (!identity) return { ...base, status: 'NO_SESSION' };
    if (
      !sample ||
      sample.session !== identity.session ||
      sample.revision !== identity.revision
    )
      return { ...base, status: 'NOT_SAMPLED' };
    return { ...base, status: 'OBSERVED', sample: structuredClone(sample) };
  }

  summary(): RuntimeSessionSummary {
    const identity = this.#session?.identity;
    const diagnostic =
      this.#failure ??
      this.#session?.renderDiagnostic ??
      this.#uiPublicationFailure ??
      (this.#scheduleOverload ? {
        code: 'HOST_SCHEDULE_OVERLOAD_DEBT',
        message: '模拟欠账超过 100ms，已暂停。单步清偿后可恢复，或显式重启；已接受输入仍保留。',
      } : undefined) ??
      (this.#overloaded
        ? {
            code: 'NATIVE_ADVANCE_OVER_BUDGET',
            message:
              '原生运行往返超过60Hz时间预算；Tick仍按序执行，未跳过权威工作。',
          }
        : undefined);
    return {
      status: this.#status,
      ...(identity
        ? {
            sessionId: identity.session as `session:${string}`,
            executionRevision: identity.revision,
          }
        : {}),
      backend: 'game-runtime',
      uiStateDelivery: {
        version: 'studio-committed-ui-delivery/1',
        status: this.#uiPublicationFailure ? 'FAILED' : this.#uiPublication ? 'PENDING' : 'IDLE',
        ...(this.#uiPublicationFailure ? { error: { ...this.#uiPublicationFailure } } : {}),
      },
      ...(this.#scheduleOverload ? { hostScheduleOverload: { version: 'engine-host-schedule/1' as const, ...this.#scheduleOverload } } : {}),
      nativeInput: this.#inputAudit.summary(),
      ...(this.#inputRecording ? { nativeInputRecording: this.#inputRecording.summary() } : {}),
      nativeInputPolicy: { ...(this.#execution?NATIVE_STUDIO_STREAM_INPUT_POLICY:NATIVE_STUDIO_INPUT_POLICY) },
      nativeReleaseControl: {
        version: 'native-release-control/1',
        capacity: 256,
        pending: this.#releaseBarrier.size,
        deferred: this.#releaseDeferred,
        queued: this.#releaseQueued,
        cancelled: this.#releaseCancelled,
      },
      generation: this.#generation,
      sequence: this.#sequence,
      tick: identity?.tick ?? 0,
      ...(this.#session ? { activeScene: this.#session.scenePath } : {}),
      seed: this.#seed,
      durationMs: this.#duration,
      stateHash: null,
      nativeAudioSnapshot: this.#session?.audioSnapshot(),
      renderSnapshot: this.#session?.renderSnapshot(
        this.#generation,
        this.#sequence,
      ),
      diagnostics:
        this.#status === 'stopped' || !diagnostic
          ? []
          : this.#failure?.diagnostics?.map(row => ({ ...row })) ?? [
              {
                ...diagnostic,
                severity:
                  this.#failure || this.#session?.renderDiagnostic || this.#uiPublicationFailure
                    ? 'error'
                    : 'info',
                tick: identity?.tick ?? 0,
                phase: 'game-runtime',
                systemId: this.#failure?.systemId ?? null,
                objectId: null,
                moduleId: null,
                file: this.#failure?.file ?? '',
                line: 0,
                column: 0,
              },
            ],
    };
  }
  #emit(defer = false): void {
    this.#publication.flush();
    this.#sequence++;
    this.#publication.publish(this.summary(), defer);
  }
  #clearTimer(): void {
    this.#streamContinuous=false;
    if(this.#stream&&!this.#stream.retiring)void this.#session?.pauseRunLoop().catch(()=>{});
    this.#timer.stop();
  }
  #require(): NativeSessionHost {
    if (!this.#session)
      fail('WORKSPACE_RUNTIME_NOT_STARTED', '请先启动原生预览会话。');
    if (this.#status === 'failed')
      fail('NATIVE_LIFECYCLE_FAILED', 'Restart the failed native session.');
    return this.#session;
  }

  #closeRetiringHosts(): Promise<void>[] {
    return [...this.#retiringHosts].map(host => {
      try {
        return (this.#streams.get(host)?.retire()??host.close('retire-compiler')).then(() => {
          this.#streams.delete(host);
          if (this.#retiringHosts.delete(host) && this.#commitCollection) {
            try { this.#commitCollection.retired(host.commitLedger); }
            catch (error) { this.#commitCollectionError = String(error); }
          }
        });
      } catch (error) {
        return Promise.reject(error);
      }
    });
  }

  async stop(): Promise<void> {
    const debugSavePending=this.#debugSavePending;
    this.#debugSaveAbort?.abort();this.#debugSaveAbort=undefined;this.#debugSavePending=undefined;
    const debugLoadPreparing=this.#debugLoadPreparing;
    this.#debugLoadAbort?.abort();this.#debugLoadAbort=undefined;this.#debugLoadPreparing=undefined;
    // Wake the real suspended VM before joining its existing Tick/scheduler.
    const debugSession=this.#sourceDebug?this.#session:undefined;
    const debugRetirement=debugSession
      ? debugSession.scriptDebug({action:'abort'}).catch(async()=>{
          // The original failed-execution path may already have closed the
          // process. Confirm retirement instead of treating a missing control
          // channel as a reason to keep an otherwise retired owner alive.
          await debugSession.close('retire-compiler');
        }) : Promise.resolve();
    void debugRetirement.catch(()=>{});
    this.#sourceDebug=false;this.#sourceDebugRevision=undefined;
    this.#streamContinuous=false;
    const stream=this.#stream,maintenance=this.#streamMaintenance;
    // Retire input admission synchronously, while its consumer still owns all
    // accepted receipts. The captured owner accounts late commits after detach.
    const streamRetirement=stream?.retire();void streamRetirement?.catch(()=>{});
    let publicationFailure: { error: unknown } | undefined;
    try { this.#publication.flush(); }
    catch (error) { publicationFailure = { error }; }
    const retiring = this.#retiring;
    const closingUi = this.#closeUiSessions();
    this.#uiBindings = undefined;
    this.#generation++;
    this.#clearTimer();
    this.#abort?.abort();
    const opening = this.#opening,
      session = this.#session,
      preparingSession = this.#preparingSession,
      advancing = this.#advancing,
      busy = this.#busy;
    if (session) this.#retiringHosts.add(session);
    if (preparingSession) this.#retiringHosts.add(preparingSession);
    this.#session = undefined;
    this.#stream=undefined;
    this.#inputRecording = undefined;
    this.#preparingSession = undefined;
    const audit = this.#inputAudit;
    audit.stop();
    this.#inputs.clear();
    this.#inputSequences.clear();
    this.#inputCount = 0;
    this.#liveInputs.clear();
    this.#releaseCancelled += this.#releaseBarrier.size;
    this.#releaseBarrier.clear();
    this.#physicalActions.clear();
    this.#lastPersistence = undefined;
    this.#sdkAccessSample = undefined;
    this.#costEnabled = false;
    this.#decodeCostEnabled = false;
    // Retain only the selected protocol version for post-stop availability; samples are cleared.
    this.#systemCostSample = undefined;
    this.#sdkSpatialSample = undefined;
    this.#worldWorkSample = undefined;
    this.#spatialWorkSample = undefined;
    this.#lastSceneTransition = undefined;
    this.#activeSceneId = undefined;
    this.#restoreInputs = undefined;
    this.#status = 'stopped';
    this.#failure = undefined;
    this.#duration = null;
    this.#overloaded = false;
    this.#scheduleOverload = undefined;
    // Detached session references still own asynchronous retirement. Every
    // later stop/start must join it before opening another native host. Drain
    // all captured owners even if one close fails; fail-fast is not retirement.
    const retirement = Promise.allSettled([
      debugRetirement,
      debugSavePending?.then(()=>{},()=>{}),
      debugLoadPreparing?.then(host=>host.close('retire-compiler'),()=>{}),
      retiring,
      this.#timer.close().then(async () => {
        // The clock now shares the session request queue. Join its final
        // control/posted Tick before close decides between a full disposal
        // receipt and force retirement of an outstanding operation.
        const hosts = await Promise.allSettled(this.#closeRetiringHosts());
        const failed = hosts.find(result => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
      }),
      closingUi,
      opening?.catch(() => {}),
      advancing?.catch(() => {}),
      busy?.catch(() => {}),
      maintenance?.catch(()=>{}),
      streamRetirement,
    ]).then(results => {
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    });
    this.#retiring = retirement;
    try {
      this.#emit();
    } catch (error) {
      publicationFailure = { error };
    }
    try { await retirement; }
    catch (error) {
      // A rejected close has not released ownership. Keep the host for the
      // next explicit stop/restart, and never advertise confirmed retirement.
      if (this.#retiring === retirement)
        this.#recordFailure(new ProjectError('NATIVE_RETIREMENT_FAILED',
          '原生运行资源尚未确认关闭，请重试停止。'));
      throw error;
    }
    finally {
      if(stream)this.#retiredStreamWork=stream.work;
      if (this.#retiring === retirement) this.#retiring = undefined;
    }
    if (publicationFailure) throw publicationFailure.error;
    if (this.#inputAudit === audit) this.#emit();
  }

  async #readCosts(domain: string) {
    const base = { version: 'native-cost-report/1', domain, qualification: 'NOT_EVALUATED' };
    if (!['systems', 'resource-fingerprints', 'resource-decode'].includes(domain) ||
        (domain === 'resource-decode' && this.#costVersion !== 'native-cost-observation/2'))
      return { ...base, status: 'UNAVAILABLE', reason: 'NOT_IMPLEMENTED' };
    const session = this.#session, generation = this.#generation;
    const identity = session?.identity;
    if (!session || !identity) return { ...base, status: 'NO_SESSION' };
    if (!this.#costEnabled) return { ...base, status: 'DISABLED' };
    let sample: unknown;
    if (domain === 'systems') {
      const cost = this.#systemCostSample;
      if (cost?.session === identity.session && cost.revision === identity.revision)
        sample = structuredClone(cost);
    } else {
      const preparation = domain === 'resource-decode' ? await session.resourceDecodeCost() : await session.resourceCost();
      const current = session.identity;
      if (session !== this.#session || generation !== this.#generation ||
          current?.session !== identity.session || current?.revision !== identity.revision)
        fail('RUNTIME_SESSION_STALE', 'Native cost observation was superseded.');
      if (preparation) sample = { session: identity.session, executionRevision: identity.revision, preparation };
    }
    const report = { ...base, status: sample ? 'OBSERVED' : 'NOT_SAMPLED', generation, sample: sample ?? null };
    assertJsonReturnBudget(report, 1048576, {
      exceeded: () => new ProjectError('NATIVE_COST_REPORT_LIMIT', 'Selected cost report exceeds its byte budget.'),
      invalid: () => new ProjectError('NATIVE_COST_REPORT_INVALID', 'Selected cost report is not plain JSON.'),
    });
    return report;
  }

  #openNativeSession(args:Record<string,unknown>,sceneId:string|undefined,signal:AbortSignal,sourceDebug:boolean,debugProgress?:ScriptDebugProgressCandidate,debugWorld?:WorldCandidate){
    return NativeSessionHost.open(this.#root, this.#executable, {
      ...(sourceDebug?{worldDebug:args.worldDebug as typeof SCRIPT_DEBUG_WORLD|undefined,scriptDebug:SCRIPT_DEBUG_VERSION,saveEvolutionDebug:args.saveEvolution as typeof SAVE_EVOLUTION_SOURCE_DEBUG|undefined}:{}),
      ...(this.#execution?{runLoop:{version:this.#execution}}:{}),
      ...(this.#commitCollection ? { collectCommitLedger: true } : {}),
      observeSystemCost: this.#costEnabled,
      observeResourceCost: this.#costEnabled,
      observeResourceDecode: this.#decodeCostEnabled,
      compilerBackend: this.#compilerBackend,
      debugProgress,debugWorld,
      observe: true,
      observeSdkAccess: true,
      observeSdkSpatial: true,
      render: true,
      componentObservation: inspectGameRuntimeSelection(this.#root).version === 'game-project/10'
        ? 'presentation-audio2-components/1' : 'presentation-components/4',
      signal,
      seed: args.seed as number | undefined,
      scene: args.scene as string | undefined,
      sceneId,
      persistence: {
        root: join(this.#root, '.aigame/local/player-saves'),
        gameId: readProjectManifest(join(this.#root, 'project.aigame.json')).id,
      },
    });
  }

  async #start(args: Record<string, unknown>, sceneId?: string, sourceDebug=false, prepared?:{host:NativeSessionHost;sourceRevision:string;pauseAtBoundary?:boolean}): Promise<void> {
    if(prepared&&runtimeProjectRevision(this.#root)!==prepared.sourceRevision)fail('SCRIPT_DEBUG_SOURCE_CHANGED','Source changed before session handoff.');
    verifySourceHandoff(this.#root,args.source);
    const count = ticks(args.ticks);
    let recording: NativeInputRecording | undefined;
    if (args.recordInputs === true) {
      const manifestPath = sceneId === undefined
        ? 'scripts/runtime.json' : resolveNativeSceneManifest(this.#root, sceneId);
      if (prepareNativeProjectDefinition(this.#root, manifestPath, this.#compilerBackend).command.persistence !== undefined)
        fail('NATIVE_INPUT_LOG_PERSISTENCE_UNAVAILABLE', 'Native recording v1 does not replay persistence or external I/O.');
      if (resolve(this.#root, manifestPath) !== resolve(this.#root, 'scripts/runtime.json'))
        fail('NATIVE_INPUT_LOG_MANIFEST_UNAVAILABLE', 'Native recording v1 replays scripts/runtime.json only; selected scene manifests require a versioned replay recipe.');
      recording = new NativeInputRecording(runtimeProjectRevision(this.#root));
    }
    if (args.scene !== undefined && typeof args.scene !== 'string')
      fail('NATIVE_STUDIO_SCENE_SELECTION', 'Expected a project scene path.');
    if (
      args.seed !== undefined &&
      (!Number.isInteger(args.seed) ||
        Number(args.seed) < 0 ||
        Number(args.seed) > 0xffff_ffff)
    )
      fail('NATIVE_PROJECT_SEED', 'Expected u32 seed.');
    const stopping = this.stop();
    const generation = this.#generation;
    await stopping;
    if (generation !== this.#generation)
      fail('RUNTIME_SESSION_STALE', 'Native start was superseded.');
    verifySourceHandoff(this.#root,args.source);
    if(prepared&&runtimeProjectRevision(this.#root)!==prepared.sourceRevision)fail('SCRIPT_DEBUG_SOURCE_CHANGED','Source changed during session handoff.');
    this.#costVersion = args.costObservation as string | undefined;
    this.#sourceDebug=sourceDebug;
    this.#sourceDebugRevision=sourceDebug?runtimeProjectRevision(this.#root):undefined;
    this.#costEnabled = this.#costVersion !== undefined;
    this.#decodeCostEnabled = this.#costVersion === 'native-cost-observation/2';
    this.#inputAudit = new NativeStudioInputAudit();
    this.#retiredStreamWork=undefined;this.#lastStreamPersistence=undefined;
    this.#releaseDeferred = 0;
    this.#releaseQueued = 0;
    this.#releaseCancelled = 0;
    const abort = new AbortController();
    this.#abort = abort;
    const opening = prepared?Promise.resolve(prepared.host):this.#openNativeSession(args,sceneId,abort.signal,sourceDebug);
    this.#opening = opening;
    try {
      const session = await opening;
      if (generation !== this.#generation) {
        await session.close();
        fail('RUNTIME_SESSION_STALE', 'Native start was superseded.');
      }
      // Own the opened host before asynchronous metadata preparation. stop()
      // must release it without waiting for that unrelated file operation.
      this.#preparingSession = session;
      try {
        verifySourceHandoff(this.#root,args.source);
        if (recording && session.persistenceEnabled)
          fail('NATIVE_INPUT_LOG_PERSISTENCE_UNAVAILABLE', 'Native recording v1 does not replay persistence or external I/O.');
        if (session.persistenceEnabled) {
          const physicalActions = await readNativePhysicalActions(
            this.#root,
            (action) => session.inputType(action),
            (actions) => session.projectInputTypes(actions),
          );
          if (generation !== this.#generation)
            fail('RUNTIME_SESSION_STALE', 'Native start was superseded.');
          this.#physicalActions = physicalActions;
        }
      } catch (error) {
        await session.close();
        throw error;
      } finally {
        if (this.#preparingSession === session)
          this.#preparingSession = undefined;
      }
      this.#session = session;
      if(sourceDebug){
        session.installScriptDebugObserver(snapshot=>{
          if(this.#session!==session||this.#generation!==generation)return;
          if(snapshot.state==='paused'){
            this.#status='paused';this.#clearTimer();this.#emit();
          }
        });
        if(!prepared?.pauseAtBoundary)await session.scriptDebug({action:'step',stop:0});
      }
      this.#inputRecording = recording;
      if(this.#execution){this.#installStream(session,recording);await session.prepareRunLoop();}
      if(generation!==this.#generation)fail('RUNTIME_SESSION_STALE','Native start was superseded.');
      this.#activeSceneId = sceneId;
      this.#seed = session.seed;
      this.#failure = undefined;
      this.#status = prepared?.pauseAtBoundary||args.continuous === false ? 'paused' : 'running';
      if (!prepared?.pauseAtBoundary&&(args.continuous === false || args.ticks !== undefined)) await this.#advance(count);
      if (this.#status === 'running') await this.#startTimer();
    } catch (error) {
      if (generation === this.#generation) this.#recordFailure(error);
      throw error;
    } finally {
      if (this.#opening === opening) {
        this.#opening = undefined;
        this.#abort = undefined;
      }
    }
  }

  #setFailure(error: unknown): void {
    const diagnostics = nativeRuntimeCompileDiagnostics(error, this.#session?.tick ?? 0);
    this.#failure = {
      code: error instanceof ProjectError ? error.code : 'NATIVE_STUDIO_FAILED',
      message: error instanceof Error ? error.message : String(error),
      ...(diagnostics ? { diagnostics } : {}),
    };
    this.#status = 'failed';
    this.#clearTimer();
  }

  #recordFailure(error: unknown): void {
    this.#setFailure(error);
    this.#emit();
  }

  #installStream(session:NativeSessionHost,recording?:NativeInputRecording) {
    const owner=new NativeRuntimeStreamOwner(session,this.#inputAudit,recording,{
      commit:commit=>{
        if(this.#session!==session||this.#stream!==owner)return;
        this.#captureSamples(commit.summary);
        this.#publishUiState(session,this.#generation);
        this.#duration=commit.summary.timing?.records.at(-1)?.elapsed_ms??null;
        const failure=commit.summary.failure;
        if(failure){this.#failure={code:failure.code,message:failure.detail,file:failure.source??'',systemId:failure.system};
          this.#status='failed';this.#streamContinuous=false;}
        this.#emit();
        if(this.#releaseBarrier.size&&!owner.maintaining)void this.#flushStreamReleases().catch(error=>this.#recordFailure(error));
      },
      paused:value=>{
        if(this.#session!==session||this.#stream!==owner||owner.retiring)return;
        const pause=value as {status?:string;debt_ns?:number};
        if(pause?.status==='persistence')void this.#serviceStreamPersistence().catch(()=>{});
        else if(pause?.status==='overloaded'){
          if(!Number.isSafeInteger(pause.debt_ns)||pause.debt_ns!<0)throw new ProjectError('NATIVE_STREAM_PAUSE','Invalid overload boundary.');
          this.#streamContinuous=false;this.#status='paused';this.#overloaded=true;
          this.#scheduleOverload={initialDebtNs:pause.debt_ns!,tick:session.tick};this.#emit();
        }
      },
      failed:error=>{if(this.#session===session&&this.#stream===owner&&!owner.retiring)this.#recordFailure(error);},
    });
    this.#stream=owner;this.#streams.set(session,owner);
  }
  async #pauseStream() {
    const session=this.#require(),owner=this.#stream!;
    this.#streamContinuous=false;
    await this.#streamMaintenance;await owner.joinAdmissions();
    await session.pauseRunLoop();
    await this.#streamMaintenance;
    if(this.#session!==session||this.#stream!==owner||owner.retiring)
      fail('RUNTIME_SESSION_STALE','Native pause was superseded.');
    this.#status='paused';this.#emit();
  }
  #serviceStreamPersistence():Promise<void> {
    if(this.#streamMaintenance)return this.#streamMaintenance;
    const session=this.#require(),owner=this.#stream!;
    const operation=(async()=>{
      const report=await owner.servicePersistence();
      if(this.#session!==session||this.#stream!==owner||owner.retiring)return;
      this.#lastStreamPersistence=report;
      if(report.status==='replaced'){
        const cancelledFrames=new Map<number,NativeInput[]>();
        for(const row of report.cancelled){const frame=cancelledFrames.get(row.tick)??[];frame.push(row.input);cancelledFrames.set(row.tick,frame);}
        const cancelled=[...cancelledFrames].sort(([a],[b])=>a-b).map(([tick,frame])=>({tick,frame}));
        this.#activeSceneId=session.selectedSceneId;this.#seed=session.seed;
        const switched=report.persistence.find(row=>row.status==='switched');
        if(switched)this.#lastSceneTransition={receipt:'native-scene-transition/1',status:'switched',scene:switched.scene!,
          originGeneration:this.#generation,generation:this.#generation+1};
        this.#generation++;
        await this.#closeUiSessions();this.#uiBindings=undefined;
        await session.prepareRunLoop();
        const synchronized:NativeInput[]=[];
        for(const action of new Set([...this.#physicalActions,...this.#liveInputs.keys()])){
          const kind=session.inputType(action);if(kind!=='number'&&kind!=='boolean')continue;
          const live=this.#liveInputs.get(action),boolean=kind==='boolean';
          synchronized.push(live&&typeof live.value===kind?structuredClone(live):{action,phase:boolean?'released':'value',value:boolean?false:0});
        }
        this.#restoreInputs={cancelled,synchronized:structuredClone(synchronized)};
        for(const input of synchronized){
          if(this.#session!==session||owner.retiring)return;
          await owner.input(input,'restore-sync',input.value as number|boolean,input.value===0||input.value===false);
        }
        this.#liveInputs=new Map(synchronized.map(i=>[i.action,structuredClone(i)]));
        this.#releaseCancelled+=this.#releaseBarrier.size;this.#releaseBarrier.clear();
        this.#scheduleOverload=undefined;
      }
      await this.#flushStreamReleases();
      if(this.#session!==session||owner.retiring)return;
      this.#emit();
      if(this.#streamContinuous)await session.resumeRunLoop();
    })();
    this.#streamMaintenance=operation;
    void operation.catch(error=>{if(this.#session===session&&!owner.retiring)this.#recordFailure(error);})
      .finally(()=>{if(this.#streamMaintenance===operation)this.#streamMaintenance=undefined;});
    return operation;
  }
  async #advanceStream(count:number) {
    if(this.#advancing||this.#busy)fail('RUNTIME_SESSION_BUSY','Native advance is already in flight.');
    const session=this.#require(),owner=this.#stream!,wasRunning=this.#status==='running';
    const operation=(async()=>{
      await this.#pauseStream();await this.#flushStreamReleases();
      for(let n=0;n<count;n++){
        const generation=this.#generation;
        let commit=await session.stepRunLoop();
        if(!commit){await this.#serviceStreamPersistence();if(generation!==this.#generation)break;commit=await session.stepRunLoop();}
        if(!commit)throw new ProjectError('NATIVE_STREAM_STEP','Manual Tick made no progress after persistence.');
        if(commit.summary.persistence_yield)await this.#serviceStreamPersistence();
        if(this.#session!==session||owner.retiring||this.#status==='failed'||generation!==this.#generation)break;
      }
    })();
    this.#advancing=operation;
    try{await operation;if(wasRunning&&this.#session===session&&!owner.retiring&&this.#status!=='failed')this.#status='running';}
    catch(error){if(this.#session===session&&!owner.retiring)this.#recordFailure(error);throw error;}
    finally{if(this.#advancing===operation)this.#advancing=undefined;}
  }
  async #flushStreamReleases() {
    const owner=this.#stream;if(!owner||owner.retiring||owner.maintaining||this.#releaseBatch)return;
    this.#releaseBatch=true;
    try{for(const [action,source]of this.#releaseBarrier){
      const boolean=this.#require().inputType(action)==='boolean';
      await owner.input({action,phase:boolean?'released':'value',value:boolean?false:0},source,0,true);
      if(this.#stream!==owner||owner.retiring)return;
      this.#releaseBarrier.delete(action);this.#releaseQueued++;
    }}finally{this.#releaseBatch=false;}
  }
  async #observeStream(components:Parameters<NativeSessionHost['observeNative']>[0]) {
    const keys=copyNativeObservationKeys(components);
    const session=this.#require(),owner=this.#stream!,resume=this.#streamContinuous;
    await this.#pauseStream();
    try{return await owner.observe(keys);}
    finally{
      if(this.#session===session&&!owner.retiring){
        await this.#flushStreamReleases();
        if(resume&&this.#status!=='failed'){this.#status='running';await this.#startTimer();}
      }
    }
  }

  async queueInputAsync(args:Record<string,unknown>):Promise<ReturnType<NativeStudioRuntime['queueInput']>> {
    if(!this.#execution)return this.queueInput(args);
    const audit=this.#inputAudit,owner=this.#stream;
    let admitted=false;
    try{
      argumentsFor('runtime.input',args);const session=this.#require();
      if(!owner||owner.retiring)fail('NATIVE_LIFECYCLE_CLOSED','Input owner is retiring.');
      const action=typeof args.action==='string'?args.action:'',value=args.value??1,source=args.source??'automation';
      const kind=session.inputType(action);
      if(typeof source!=='string'||!['keyboard','pointer','gamepad','replay','automation'].includes(source))
        fail('WORKSPACE_RUNTIME_INPUT_SOURCE_INVALID','Invalid input source.');
      if((kind!=='number'&&kind!=='boolean')||typeof value!=='number'||!Number.isFinite(value)||
        (Number.isInteger(value)&&!Number.isSafeInteger(value))||(kind==='boolean'&&value!==0&&value!==1))
        fail('NATIVE_INPUT_DECLARATION','Input must match a declared number or boolean action.');
      if(args.tick!==undefined&&(!Number.isSafeInteger(args.tick)||Number(args.tick)<0))
        fail('NATIVE_INPUT_TICK','Expected a nonnegative safe target Tick.');
      const physical=args.tick===undefined&&['keyboard','pointer','gamepad'].includes(source);
      const release=physical&&value===0&&(this.#releaseBarrier.has(action)||Boolean(this.#liveInputs.get(action)?.value));
      const input:NativeInput={action,phase:kind==='boolean'?(value?'pressed':'released'):'value',value:kind==='boolean'?Boolean(value):value};
      if(release&&(owner.maintaining||this.#releaseBarrier.size)){
        if(!this.#releaseBarrier.has(action)){this.#releaseBarrier.set(action,source as Source);this.#releaseDeferred++;}
        this.#liveInputs.set(action,input);
        throw new ProjectError('NATIVE_INPUT_QUEUE_LIMIT','Physical release retained until the cold boundary completes.',{
          policyVersion:NATIVE_STUDIO_STREAM_INPUT_POLICY.version,
          releaseControl:{version:'native-release-control/1',status:'deferred',action,pending:this.#releaseBarrier.size}});
      }
      if(this.#releaseBarrier.size)fail('NATIVE_INPUT_RELEASE_PENDING','Earlier physical releases must drain before new input.');
      const {receipt,sequence}=await owner.input(input,source,value,release,args.tick as number|undefined);
      admitted=true;
      if(release)this.#releaseQueued++;
      if(physical&&this.#stream===owner)this.#liveInputs.set(action,structuredClone(input));
      if(this.#stream===owner)this.#emit();
      return{tick:receipt.tick,action,value,source:source as Source,auditId:audit.id,inputSequence:sequence};
    }catch(error){
      if(admitted&&this.#stream===owner)this.#setFailure(error);
      if(!admitted&&!owner?.work.unconfirmedAdmissions)audit.reject(error instanceof ProjectError?error.code:'NATIVE_INPUT_REJECTED');
      if(this.#stream===owner)this.#emit();throw error;
    }
  }

  async #switchScene(args: Record<string, unknown>) {
    const previous = this.#require();
    const before = this.summary();
    if (
      args.sessionId !== before.sessionId ||
      args.generation !== before.generation ||
      args.expectedTick !== before.tick
    )
      fail('RUNTIME_CHECKPOINT_CONFLICT', 'Native scene identity conflict.');
    if (this.#status !== 'paused')
      fail('RUNTIME_SESSION_NOT_PAUSED', 'Pause before switching scenes.');
    if (this.#busy || this.#opening)
      fail('RUNTIME_SESSION_BUSY', 'Native operation is in flight.');
    if (
      typeof args.sceneId !== 'string' ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(args.sceneId) ||
      args.sceneId.length > 256
    )
      fail('NATIVE_SCENE_UNKNOWN', 'Expected a semantic scene ID.');
    const scene = args.sceneId;
    const generation = this.#generation;
    const abort = new AbortController();
    this.#abort = abort;
    this.#endTick = previous.tick;
    const opening = NativeSessionHost.open(this.#root, this.#executable, {
      ...(this.#execution?{runLoop:{version:this.#execution}}:{}),
      ...(this.#commitCollection ? { collectCommitLedger: true } : {}),
      observeSystemCost: this.#costEnabled,
      observeResourceCost: this.#costEnabled,
      observeResourceDecode: this.#decodeCostEnabled,
      compilerBackend: this.#compilerBackend,
      sceneId: scene,
      observe: true,
      observeSdkAccess: true,
      observeSdkSpatial: true,
      render: true,
      componentObservation: inspectGameRuntimeSelection(this.#root).version === 'game-project/10'
        ? 'presentation-audio2-components/1' : 'presentation-components/4',
      signal: abort.signal,
      persistence: {
        root: join(this.#root, '.aigame/local/player-saves'),
        gameId: readProjectManifest(join(this.#root, 'project.aigame.json')).id,
      },
    });
    this.#opening = opening;
    this.#busy = opening;
    const receipt = (
      status: NativeSceneTransition['status'],
      code?: string,
    ): NativeSceneTransition => ({
      receipt: 'native-scene-transition/1',
      status,
      scene,
      originGeneration: generation,
      generation: this.#generation,
      ...(code ? { code } : {}),
    });
    try {
      const next = await opening;
      if (generation !== this.#generation) {
        await next.close();
        return {
          transition: receipt('cancelled', 'RUNTIME_SESSION_STALE'),
          summary: this.summary(),
        };
      }
      if(this.#stream){
        const previousOwner=this.#stream,cancelled=previousOwner.queuedFrames();
        this.#preparingSession=next;
        const synchronized=[...this.#liveInputs.values()].filter(input=>next.inputType(input.action)===previous.inputType(input.action));
        try{
          await previousOwner.retire();
          if(generation!==this.#generation){await next.close('retire-compiler');return{transition:receipt('cancelled','RUNTIME_SESSION_STALE'),summary:this.summary()};}
          this.#streams.delete(previous);this.#inputRecording?.invalidate('WORLD_REPLACED');
          this.#session=next;this.#generation++;this.#seed=next.seed;this.#activeSceneId=scene;
          this.#installStream(next,this.#inputRecording);const nextOwner=this.#stream;
          await next.prepareRunLoop();
          for(const input of synchronized){
            if(this.#session!==next||nextOwner.retiring)fail('RUNTIME_SESSION_STALE','Scene switch was superseded.');
            await nextOwner.input(input,'restore-sync',input.value as number|boolean,input.value===0||input.value===false);
          }
          if(this.#session!==next||nextOwner.retiring)fail('RUNTIME_SESSION_STALE','Scene switch was superseded.');
          this.#liveInputs=new Map(synchronized.map(input=>[input.action,structuredClone(input)]));
          this.#restoreInputs={cancelled,synchronized};this.#lastStreamPersistence=undefined;
          this.#releaseCancelled+=this.#releaseBarrier.size;this.#releaseBarrier.clear();
          this.#failure=undefined;this.#duration=null;this.#overloaded=false;this.#scheduleOverload=undefined;
          await this.#closeUiSessions();this.#uiBindings=undefined;
          const transition=receipt('switched');this.#lastSceneTransition=transition;this.#emit();
          return{transition,summary:this.summary()};
        }catch(error){
          if(this.#session!==next)await next.close('retire-compiler');
          else if(!this.#stream?.retiring)this.#recordFailure(error);
          throw error;
        }finally{if(this.#preparingSession===next)this.#preparingSession=undefined;}
      }
      const cancelled = [...this.#inputs]
        .sort(([a], [b]) => a - b)
        .map(([tick, frame]) => ({ tick, frame: structuredClone(frame) }));
      const synchronized = [...this.#liveInputs.values()].filter(
        (input) =>
          next.inputType(input.action) === previous.inputType(input.action),
      );
      this.#inputs.clear();
      this.#inputSequences.clear();
      this.#inputAudit.cancelOutstanding('world-replaced');
      this.#releaseCancelled += this.#releaseBarrier.size;
      this.#releaseBarrier.clear();
      this.#inputCount = synchronized.length;
      if (synchronized.length) {
        this.#inputs.set(0, structuredClone(synchronized));
        this.#inputSequences.set(
          0,
          synchronized.map((input) =>
            this.#inputAudit.accept(
              0,
              input.action,
              input.value as number | boolean,
              'restore-sync',
            ),
          ),
        );
      }
      this.#liveInputs = new Map(
        synchronized.map((input) => [input.action, structuredClone(input)]),
      );
      this.#restoreInputs = {
        cancelled,
        synchronized: structuredClone(synchronized),
      };
      this.#session = next;
      this.#inputRecording?.invalidate('WORLD_REPLACED');
      const retiringUi = this.#closeUiSessions();
      this.#uiBindings = undefined;
      this.#activeSceneId = scene;
      this.#generation++;
      this.#seed = next.seed;
      this.#endTick = 0;
      this.#lastPersistence = undefined;
      this.#failure = undefined;
      this.#duration = null;
      this.#overloaded = false;
      this.#scheduleOverload = undefined;
      this.#timer.reset();
      let committed = receipt('switched');
      this.#lastSceneTransition = committed;
      this.#emit();
      try {
        await Promise.all([previous.close(), retiringUi]);
      } catch {
        committed = { ...committed, code: 'NATIVE_SCENE_RETIRE_FAILED' };
        if (this.#session === next) this.#lastSceneTransition = committed;
      }
      return { transition: committed, summary: this.summary() };
    } catch (error) {
      const transition = receipt(
        generation === this.#generation ? 'failed' : 'cancelled',
        error instanceof ProjectError ? error.code : 'NATIVE_SCENE_OPEN_FAILED',
      );
      if (generation === this.#generation)
        this.#lastSceneTransition = transition;
      return { transition, summary: this.summary() };
    } finally {
      if (this.#opening === opening) {
        this.#opening = undefined;
        this.#abort = undefined;
      }
      if (this.#busy === opening) this.#busy = undefined;
    }
  }

  async #advance(count: number, scheduled = false): Promise<void> {
    if(this.#stream)return this.#advanceStream(count);
    if (this.#advancing)
      fail('RUNTIME_SESSION_BUSY', 'Native advance is already in flight.');
    // Own admission, commit accounting and release batches through completion.
    // The separate one-slot owner retains an already committed publication.
    if (!scheduled) this.#timer.stop();
    const advancing = this.#advanceAdmitted(count, scheduled);
    this.#advancing = advancing;
    try {
      await advancing;
      if (!scheduled && this.#status !== 'failed') await this.#timer.manual(count);
    }
    finally { if (this.#advancing === advancing) this.#advancing = undefined; }
  }

  async #advanceAdmitted(count: number, scheduled: boolean): Promise<void> {
    if (this.#releaseBatch)
      fail(
        'RUNTIME_SESSION_BUSY',
        'Native release batch is already in flight.',
      );
    if (!this.#releaseBarrier.size || count === 1)
      return this.#advanceChunk(count, scheduled);
    const session = this.#require();
    if (this.#busy)
      fail('RUNTIME_SESSION_BUSY', 'Native advance is already in flight.');
    // Only a pending release splits a requested batch. Execute every requested
    // Tick, giving the release the first free frame after older accepted work.
    this.#releaseBatch = true;
    try {
      const ownerGeneration = this.#generation;
      for (let index = 0; index < count; index++) {
        await this.#advanceChunk(1, scheduled);
        if (
          this.#status === 'failed' ||
          this.#session !== session ||
          this.#generation !== ownerGeneration
        )
          break;
      }
    } finally {
      this.#releaseBatch = false;
    }
  }

  async #advanceChunk(count: number, scheduled: boolean): Promise<void> {
    const session = this.#require();
    if (this.#busy)
      fail('RUNTIME_SESSION_BUSY', 'Native advance is already in flight.');
    this.#flushReleaseBarrier();
    let generation = this.#generation;
    const first = session.tick;
    this.#endTick = first + count;
    const started = performance.now();
    const frames = Array.from(
      { length: count },
      (_, i) => this.#inputs.get(first + i) ?? [],
    );
    const audit = this.#inputAudit;
    const recording = this.#inputRecording;
    const sequences = frames.map(
      (_, i) => this.#inputSequences.get(first + i) ?? [],
    );
    const pending = session.persistenceEnabled
      ? session.advancePersistent(frames, scheduled ? SESSION_SCHEDULE : undefined)
      : session.advanceSummary(frames, undefined, undefined,
        scheduled && !sequences.some(ids => ids.length > 0) ? 'next-publication/1' : undefined,
        scheduled ? SESSION_SCHEDULE : undefined);
    this.#busy = pending;
    let accounted = false;
    let publicationFailure: { error: unknown } | undefined;
    try {
      // advance* posts synchronously. Drain only after the next admitted RPC
      // starts, but retain that RPC even if the previous consumer throws.
      try { this.#publication.flush(); }
      catch (error) { publicationFailure = { error }; this.#setFailure(error); }
      sequences.forEach((ids, i) => audit.submit(ids, first + i));
      if (!publicationFailure && sequences.some((ids) => ids.length > 0)) {
        try { this.#emit(); }
        catch (error) { publicationFailure = { error }; this.#setFailure(error); }
      }
      const result = await pending;
      const automatic =
        result.receipt === 'native-persistent-advance/1' ? result : undefined;
      const committedEnd = automatic
        ? first + automatic.committedFrames
        : 'next_tick' in result
          ? result.next_tick
          : first;
      recording?.commit(first, frames, Math.max(0, committedEnd - first));
      sequences.forEach((ids, i) => {
        if (first + i < committedEnd) audit.apply(ids, first + i);
        else audit.returnUncommitted(ids, first + i);
      });
      accounted = true;
      if (generation !== this.#generation)
        fail('RUNTIME_SESSION_STALE', 'Native advance was superseded.');
      const last = automatic ? automatic.segments.at(-1) : result;
      this.#captureSamples(last as NativeAdvanceSummary | undefined);
      for (let tick = first; tick < committedEnd; tick++) {
        this.#inputCount -= this.#inputs.get(tick)?.length ?? 0;
        this.#inputs.delete(tick);
        this.#inputSequences.delete(tick);
      }
      if (automatic) {
        this.#lastPersistence = automatic;
        if (automatic.status === 'replaced') {
          recording?.invalidate('WORLD_REPLACED');
          const switched = automatic.persistence.find(
            (receipt) => receipt.status === 'switched',
          );
          if (switched) {
            this.#activeSceneId = session.selectedSceneId;
            this.#seed = session.seed;
            this.#lastSceneTransition = {
              receipt: 'native-scene-transition/1',
              status: 'switched',
              scene: switched.scene!,
              originGeneration: this.#generation,
              generation: this.#generation + 1,
            };
          }
          const cancelled = [...this.#inputs]
            .sort(([a], [b]) => a - b)
            .map(([tick, frame]) => ({ tick, frame: structuredClone(frame) }));
          this.#inputs.clear();
          this.#inputSequences.clear();
          audit.cancelOutstanding('world-replaced');
          this.#releaseCancelled += this.#releaseBarrier.size;
          this.#releaseBarrier.clear();
          this.#inputCount = 0;
          const synchronized: NativeInput[] = [];
          for (const action of new Set([
            ...this.#physicalActions,
            ...this.#liveInputs.keys(),
          ])) {
            const kind = session.inputType(action);
            if (kind !== 'number' && kind !== 'boolean') continue;
            const live = this.#liveInputs.get(action);
            const boolean = kind === 'boolean';
            synchronized.push(
              live && typeof live.value === kind
                ? structuredClone(live)
                : {
                    action,
                    phase: boolean ? 'released' : 'value',
                    value: boolean ? false : 0,
                  },
            );
          }
          this.#liveInputs = new Map(
            synchronized.map((input) => [input.action, structuredClone(input)]),
          );
          if (synchronized.length) {
            this.#inputs.set(session.tick, synchronized);
            this.#inputSequences.set(
              session.tick,
              synchronized.map((input) =>
                audit.accept(
                  session.tick,
                  input.action,
                  input.value as number | boolean,
                  'restore-sync',
                ),
              ),
            );
            this.#inputCount = synchronized.length;
          }
          this.#restoreInputs = {
            cancelled,
            synchronized: structuredClone(synchronized),
          };
          this.#endTick = session.tick;
          void this.#closeUiSessions().catch(() => {});
          this.#uiBindings = undefined;
          this.#generation++;
          generation = this.#generation;
          this.#timer.reset();
          this.#scheduleOverload = undefined;
          if (this.#status === 'running') void this.#startTimer().catch(() => {});
        }
      }
      this.#publishUiState(session, generation);
      this.#duration = performance.now() - started;
      // A scheduled request includes intentional native deadline waiting.
      // Its wall duration is still reported, but is not a work-overrun sample.
      // Shared HostSchedule independently enforces the unchanged debt budget.
      this.#overloaded = !scheduled && this.#duration > (count * 1000) / 60;
      const failure = automatic
        ? automatic.segments.find((segment) => segment.failure)?.failure
        : 'failure' in result
          ? result.failure
          : null;
      if (failure) {
        this.#failure = {
          code: failure.code,
          message: failure.detail,
          file: failure.source ?? '',
          systemId: failure.system,
        };
        this.#status = 'failed';
        this.#clearTimer();
      }
      if (publicationFailure) throw publicationFailure.error;
      if (session.presentationFailure) throw session.presentationFailure;
      // Input effects must not wait for admission of the following Tick.
      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));
    } catch (error) {
      if (scheduled && sessionScheduleDebt(error) !== undefined && !accounted) {
        sequences.forEach((ids, i) => audit.returnUncommitted(ids, first + i));
        throw error;
      }
      if (!accounted) for (const ids of sequences)
        audit.uncertain(ids, 'advance-outcome-unavailable');
      if (generation === this.#generation) this.#recordFailure(error);
      throw error;
    } finally {
      if (this.#busy === pending) this.#busy = undefined;
    }
  }

  #captureSamples(last: NativeAdvanceSummary | undefined) {
  if (this.#costEnabled) {
    this.#systemCostSample = last && 'system_cost' in last && last.system_cost ? {
      session: last.session, revision: last.revision, sequence: last.sequence,
      startTick: last.start_tick, committedThroughTick: last.next_tick,
      failedTick: last.failure !== null, data: structuredClone(last.system_cost),
    } : undefined;
  }
  if (last && 'spatial_work' in last && last.spatial_work) {
    this.#spatialWorkSample = {
      session: last.session,
      revision: last.revision,
      sequence: last.sequence,
      sampledTick: last.next_tick,
      failedTick: last.failure !== null,
      counters: { ...last.spatial_work },
    };
  }
  if (last && 'world_work' in last && last.world_work) {
    this.#worldWorkSample = {
      session: last.session,
      revision: last.revision,
      sequence: last.sequence,
      sampledTick: last.next_tick,
      failedTick: last.failure !== null,
      counters: { ...last.world_work },
    };
  }
  if (last && 'sdk_access_work' in last && last.sdk_access_work) {
    this.#sdkAccessSample = {
      session: last.session,
      revision: last.revision,
      sequence: last.sequence,
      sampledTick: last.next_tick,
      failedTick: last.failure !== null,
      counters: { ...last.sdk_access_work },
    };
  }
  if (last && 'sdk_spatial_work' in last && last.sdk_spatial_work) {
    this.#sdkSpatialSample = {
      session: last.session,
      revision: last.revision,
      sequence: last.sequence,
      sampledTick: last.next_tick,
      failedTick: last.failure !== null,
      counters: { ...last.sdk_spatial_work },
    };
  }
  }

  async #startTimer(): Promise<void> {
    if(this.#stream){
      this.#streamContinuous=true;
      await this.#streamMaintenance;
      await this.#require().resumeRunLoop();
      this.#scheduleOverload=undefined;return;
    }
    await this.#timer.start();
    this.#scheduleOverload = undefined;
  }

  queueInput(args: Record<string, unknown>): {
    tick: number;
    action: string;
    value: number;
    source: Source;
    auditId: string;
    inputSequence: number;
  } {
    if(this.#execution)fail('WORKSPACE_ASYNC_REQUIRED','Native input requires asynchronous admission.');
    try {
      return this.#queueInput(args);
    } catch (error) {
      this.#inputAudit.reject(
        error instanceof ProjectError ? error.code : 'NATIVE_INPUT_REJECTED',
      );
      this.#emit();
      throw error;
    }
  }

  #flushReleaseBarrier(): void {
    if (this.#busy || this.#inputCount || !this.#releaseBarrier.size) return;
    const session = this.#require();
    const frame: NativeInput[] = [];
    const sequences: number[] = [];
    for (const [action, source] of [...this.#releaseBarrier].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      const boolean = session.inputType(action) === 'boolean';
      frame.push({
        action,
        phase: boolean ? 'released' : 'value',
        value: boolean ? false : 0,
      });
      sequences.push(
        this.#inputAudit.accept(
          session.tick,
          action,
          boolean ? false : 0,
          source,
        ),
      );
    }
    this.#inputs.set(session.tick, frame);
    this.#inputSequences.set(session.tick, sequences);
    this.#inputCount = frame.length;
    this.#releaseQueued += frame.length;
    this.#releaseBarrier.clear();
  }

  #queueInput(args: Record<string, unknown>) {
    argumentsFor('runtime.input', args);
    const session = this.#require();
    const action = typeof args.action === 'string' ? args.action : '';
    const value = args.value ?? 1;
    const kind = session.inputType(action);
    const source = args.source ?? 'automation';
    if (
      typeof source !== 'string' ||
      !['keyboard', 'pointer', 'gamepad', 'replay', 'automation'].includes(
        source,
      )
    )
      fail('WORKSPACE_RUNTIME_INPUT_SOURCE_INVALID', 'Invalid input source.');
    if (
      (kind !== 'number' && kind !== 'boolean') ||
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
      (kind === 'boolean' && value !== 0 && value !== 1)
    )
      fail(
        'NATIVE_INPUT_DECLARATION',
        'Input must match a declared number or boolean action.',
      );
    const next = this.#busy ? this.#endTick : session.tick,
      target = args.tick ?? next;
    if (
      !Number.isSafeInteger(target) ||
      Number(target) < next ||
      Number(target) >= next + NATIVE_STUDIO_INPUT_POLICY.futureTicks
    )
      fail(
        'NATIVE_INPUT_TICK',
        'Input targets an unsent Tick within the next 64 Ticks.',
      );
    const tick = Number(target),
      frame = this.#inputs.get(tick) ?? [];
    const physical =
      args.tick === undefined &&
      ['keyboard', 'pointer', 'gamepad'].includes(source);
    const release =
      physical &&
      value === 0 &&
      (this.#releaseBarrier.has(action) ||
        Boolean(this.#liveInputs.get(action)?.value));
    const full =
      frame.length >= NATIVE_STUDIO_INPUT_POLICY.perTick ||
      this.#inputCount >= NATIVE_STUDIO_INPUT_POLICY.capacity;
    if (release && (full || this.#releaseBarrier.size > 0)) {
      if (!this.#releaseBarrier.has(action)) {
        // Project admission limits declared actions to 256; each action has
        // at most one control entry, even across repeated release attempts.
        if (this.#releaseBarrier.size >= 256)
          fail(
            'NATIVE_INPUT_RELEASE_LIMIT',
            'Physical release control capacity exceeded.',
          );
        this.#releaseBarrier.set(action, source as Source);
        this.#releaseDeferred++;
      }
      this.#liveInputs.set(action, {
        action,
        phase: kind === 'boolean' ? 'released' : 'value',
        value: kind === 'boolean' ? false : 0,
      });
      throw new ProjectError(
        'NATIVE_INPUT_QUEUE_LIMIT',
        'Input not accepted; physical release retained by host control barrier.',
        {
          policyVersion: NATIVE_STUDIO_INPUT_POLICY.version,
          releaseControl: {
            version: 'native-release-control/1',
            status: 'deferred',
            action,
            pending: this.#releaseBarrier.size,
          },
        },
      );
    }
    if (this.#releaseBarrier.size)
      fail(
        'NATIVE_INPUT_RELEASE_PENDING',
        'Earlier physical releases must drain before new input.',
      );
    if (
      frame.length >= NATIVE_STUDIO_INPUT_POLICY.perTick ||
      this.#inputCount >= NATIVE_STUDIO_INPUT_POLICY.capacity
    )
      throw new ProjectError(
        'NATIVE_INPUT_QUEUE_LIMIT',
        'Input queue capacity exceeded.',
        {
          policyVersion: NATIVE_STUDIO_INPUT_POLICY.version,
          capacity: NATIVE_STUDIO_INPUT_POLICY.capacity,
          perTick: NATIVE_STUDIO_INPUT_POLICY.perTick,
          outstanding: this.#inputCount,
          frameInputs: frame.length,
          targetTick: tick,
        },
      );
    const inputSequence = this.#inputAudit.accept(tick, action, value, source);
    frame.push({
      action,
      phase: kind === 'boolean' ? (value ? 'pressed' : 'released') : 'value',
      value: kind === 'boolean' ? Boolean(value) : value,
    });
    this.#inputs.set(tick, frame);
    const sequences = this.#inputSequences.get(tick) ?? [];
    sequences.push(inputSequence);
    this.#inputSequences.set(tick, sequences);
    this.#inputCount++;
    if (
      args.tick === undefined &&
      ['keyboard', 'pointer', 'gamepad'].includes(source)
    )
      this.#liveInputs.set(action, structuredClone(frame.at(-1)!));
    this.#emit();
    return {
      tick,
      action,
      value,
      source: source as Source,
      auditId: this.#inputAudit.id,
      inputSequence,
    };
  }

  sync(command: string, args: Record<string, unknown>): unknown {
    if (command === 'runtime.input') return this.queueInput(args);
    argumentsFor(command, args);
    if (command === 'runtime.pause') {
      if(this.#execution)fail('WORKSPACE_ASYNC_REQUIRED','Native pause requires a confirmed asynchronous boundary.');
      this.#require();
      this.#clearTimer();
      this.#status = 'paused';
      this.#emit();
      return this.summary();
    }
    if (
      [
        'runtime.read_trace',
        'runtime.start',
        'runtime.restart',
        'runtime.stop',
        'runtime.resume',
        'runtime.step_tick',
        'runtime.advance_ticks',
      ].includes(command)
    )
      fail(
        'WORKSPACE_ASYNC_REQUIRED',
        'Use executeAsync for native lifecycle commands.',
      );
    fail(
      'NATIVE_STUDIO_COMMAND_UNSUPPORTED',
      `${command} is not yet supported by the native runtime.`,
    );
  }

  async #saveDebugProgress(args:Record<string,unknown>,old:NativeSessionHost,view:ScriptDebugView,world=false):Promise<ScriptProgressSaveResult|WorldSaveResult>{
    if(args.version!==(world?WORLD_SAVE:SCRIPT_DEBUG_SAVE)||world&&view.worldDebug!==SCRIPT_DEBUG_WORLD||args.write!=='replace'||typeof args.slot!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(args.slot)||!view.saveEvolution)
      fail('SCRIPT_DEBUG_SAVE_SELECTION','Select committed progress saving, a valid slot and explicit replacement.');
    if(view.snapshot.state!=='paused'&&!(view.snapshot.state==='ready'&&this.#status==='paused'))fail('SCRIPT_DEBUG_SAVE_STATE','Pause before saving committed progress.');
    if(world&&(view.snapshot.state!=='ready'||this.#status!=='paused'))fail('SCRIPT_DEBUG_WORLD_BOUNDARY','Explicitly complete the current Tick before saving World.');
    const revision=this.#sourceDebugRevision!,generation=this.#generation,abort=new AbortController(),sceneKey=this.#activeSceneId;
    const check=()=>{
      if(abort.signal.aborted||this.#generation!==generation||this.#session!==old||!this.#sourceDebug)fail('SCRIPT_DEBUG_SAVE_CANCELLED','Save preparation was superseded.');
      if(runtimeProjectRevision(this.#root)!==revision)fail('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed before save commit.');
      verifySourceHandoff(this.#root,args.source);
    };
    check();this.#debugSaveAbort=abort;
    const pending=(async()=>{
      const capture=world?await old.captureDebugWorld(view.snapshot.stop):await old.captureDebugProgress(view.snapshot.stop);check();
      if(capture.session!==view.snapshot.session||capture.revision!==view.snapshot.revision||capture.stop!==view.snapshot.stop)fail('SCRIPT_DEBUG_STALE_STOP','Capture belongs to another stop.');
      const admit=async(prepared:ScriptProgressSavePrepared|WorldPrepared)=>{
        check();const current=await old.scriptDebug({action:'read'});check();
        if(current.snapshot.session!==view.snapshot.session||current.snapshot.revision!==view.snapshot.revision||current.snapshot.stop!==view.snapshot.stop||current.snapshot.state!==view.snapshot.state)fail('SCRIPT_DEBUG_STALE_STOP','Stop changed before save commit.');
        if(prepared.capturedTick!==('tick'in capture?capture.tick:capture.committedTick)||prepared.identity.release!==view.saveEvolution!.release||prepared.identity.scene_key!==(sceneKey??null))fail('SCRIPT_DEBUG_SAVE_RESPONSE','Application prepared another capture or target.');
      };
      return world?saveDebugWorldSource(this.#root,args.slot as string,sceneKey,view.projectRevision,capture as WorldCapture,this.#compilerBackend,abort.signal,admit):saveDebugProgressSource(this.#root,args.slot as string,sceneKey,view.projectRevision,capture as ScriptProgressCapture,this.#compilerBackend,abort.signal,admit);
    })();
    this.#debugSavePending=pending;
    try{return {receipt:await pending,sessionActive:this.#session===old&&this.#generation===generation} as ScriptProgressSaveResult|WorldSaveResult;}
    finally{if(this.#debugSavePending===pending)this.#debugSavePending=undefined;if(this.#debugSaveAbort===abort)this.#debugSaveAbort=undefined;}
  }

  async #loadDebugProgress(args:Record<string,unknown>,old:NativeSessionHost,view:ScriptDebugView,world=false):Promise<ScriptDebugView>{
    if((world?args.version!==WORLD_LOAD||view.worldDebug!==SCRIPT_DEBUG_WORLD:(args.version!==SCRIPT_DEBUG_PROGRESS_LOAD&&args.version!==SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT&&args.version!==SCRIPT_DEBUG_PROGRESS_LOAD_WORLD))||!validDebugProgressSlot(args.slot)||!view.saveEvolution)
      fail('SCRIPT_DEBUG_PROGRESS_SELECTION','Select a current evolution debug session and ordinary-preview save slot.');
    if(view.snapshot.state!=='paused'&&!(view.snapshot.state==='ready'&&this.#status==='paused'))
      fail('SCRIPT_DEBUG_LOAD_STATE','Pause at a source statement before loading progress.');
    verifySourceHandoff(this.#root,args.source);
    const revision=this.#sourceDebugRevision!,generation=this.#generation,abort=new AbortController();
    this.#debugLoadAbort=abort;
    let candidate:ScriptDebugProgressCandidate|WorldCandidate|undefined,host:NativeSessionHost|undefined;
    const check=()=>{
      if(abort.signal.aborted||this.#generation!==generation||this.#session!==old||!this.#sourceDebug)
        fail('SCRIPT_DEBUG_LOAD_CANCELLED','Debug progress load was superseded.');
      if(runtimeProjectRevision(this.#root)!==revision)fail('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed during progress preparation.');
      verifySourceHandoff(this.#root,args.source);
    };
    const preparing=(async()=>{try{
      candidate=world?await prepareDebugWorldSource(this.#root,args.slot as string,revision,this.#compilerBackend,abort.signal):await prepareDebugProgressSource(this.#root,args.slot as string,revision,this.#compilerBackend,abort.signal,args.version as string);check();
      host=await this.#openNativeSession({saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG,worldDebug:view.worldDebug},('identity'in candidate?candidate.identity:candidate.to).scene_key??undefined,abort.signal,true,'identity'in candidate?undefined:candidate,'identity'in candidate?candidate:undefined);
      check();
      // Complete input metadata admission while the old stop still owns its stack.
      if(host.persistenceEnabled)await readNativePhysicalActions(this.#root,a=>host!.inputType(a),a=>host!.projectInputTypes(a));
      check();return host;
    }catch(error){if(host)await host.close('retire-compiler');throw error;}})();
    this.#debugLoadPreparing=preparing;
    try{
      await preparing;check();
      const current=await old.scriptDebug({action:'read'});check();
      if(current.snapshot.session!==view.snapshot.session||current.snapshot.revision!==view.snapshot.revision||current.snapshot.stop!==view.snapshot.stop||current.snapshot.state!==view.snapshot.state)
        fail('SCRIPT_DEBUG_STALE_STOP','The old stop changed before handoff.');
      // The candidate is fully ready. Transfer its ownership into the ordinary
      // start/retirement path; an external stop still invalidates that generation.
      this.#debugLoadAbort=undefined;this.#debugLoadPreparing=undefined;
      await this.#start({continuous:true,saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG,worldDebug:view.worldDebug,source:args.source},('identity'in candidate!?candidate!.identity:candidate!.to).scene_key??undefined,true,{host:host!,sourceRevision:revision,pauseAtBoundary:world});
      if(this.#session!==host)fail('SCRIPT_DEBUG_LOAD_CANCELLED','New debug session was stopped.');
      return await host!.scriptDebug({action:'read'});
    }finally{
      if(this.#debugLoadPreparing===preparing)this.#debugLoadPreparing=undefined;
      if(this.#debugLoadAbort===abort)this.#debugLoadAbort=undefined;
      if(host&&this.#session!==host)await host.close('retire-compiler');
    }
  }

  async #scriptDebug(command:string,args:Record<string,unknown>):Promise<ScriptDebugView|ScriptProgressSaveResult|WorldSaveResult>{
    if(command==='runtime.script_debug.read')return this.#scriptDebugAdmitted(command,args);
    if(this.#sourceDebugMutation)fail('SCRIPT_DEBUG_BUSY','Another source-debug control is being admitted.');
    this.#sourceDebugMutation=true;
    try{return await this.#scriptDebugAdmitted(command,args);}
    finally{this.#sourceDebugMutation=false;}
  }
  async #scriptDebugAdmitted(command:string,args:Record<string,unknown>):Promise<ScriptDebugView|ScriptProgressSaveResult|WorldSaveResult>{
    const action=command.slice('runtime.script_debug.'.length);
    const allowed=(action==='save_progress'||action==='save_world')?['version','session','revision','stop','slot','source','write']:(action==='load_progress'||action==='load_world')?['version','session','revision','stop','slot','source']:action==='start'?['source','seed','scene','saveEvolution','worldDebug']:action==='configure'?['session','revision','stop','configuration']:action==='read'?[]:['session','revision','stop'];
    if(Object.keys(args).some(key=>!allowed.includes(key)))fail('SCRIPT_DEBUG_ARGUMENTS','Unexpected source-debug argument.');
    if(action==='start'){
      validateSaveEvolutionDebugSelection(args.saveEvolution,SCRIPT_DEBUG_VERSION);
      await this.#start({...args,continuous:true},undefined,true);
    }
    if(!this.#sourceDebug||!this.#session)fail('SCRIPT_DEBUG_SELECTION','Start an explicitly selected source-debug session.');
    const session=this.#session;
    const view=await session.scriptDebug({action:'read'});
    if(action==='start'||action==='read')return view;
    if(args.session!==view.snapshot.session||args.revision!==view.snapshot.revision||args.stop!==view.snapshot.stop)
      fail('SCRIPT_DEBUG_STALE_STOP','Source-debug session or stop changed.');
    if(runtimeProjectRevision(this.#root)!==this.#sourceDebugRevision)
      fail('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed; recompile and restart before continuing.');
    if(action==='commit_tick'){
      if(view.worldDebug!==SCRIPT_DEBUG_WORLD)fail('SCRIPT_DEBUG_WORLD_SELECTION','Select World debugging.');
      await session.scriptDebug({action:'commit_tick',stop:args.stop});
      await this.#advancing;
      if(this.#session!==session)fail('SCRIPT_DEBUG_LOAD_CANCELLED','World session stopped.');
      if(this.#status!=='failed')this.#status='paused';
      this.#clearTimer();this.#emit();return session.scriptDebug({action:'read'});
    }
    if(action==='save_world')return this.#saveDebugProgress(args,session,view,true);
    if(action==='load_world')return this.#loadDebugProgress(args,session,view,true);
    if(action==='save_progress')return this.#saveDebugProgress(args,session,view);
    if(action==='load_progress')return this.#loadDebugProgress(args,session,view);
    if(action==='configure')return session.scriptDebug({action,configuration:args.configuration});
    if(view.snapshot.state==='failed')fail('SCRIPT_DEBUG_TERMINAL','Restart the source session.');
    this.#status='running';this.#emit();
    let result:ScriptDebugView;
    try{result=await session.scriptDebug({action,stop:args.stop});}
    catch(error){this.#status='paused';this.#emit();throw error;}
    // The same Tick may stop again before it commits. Resume its existing pump
    // only after that Tick and its queued pause control have completed.
    const pending=this.#advancing;
    void Promise.resolve(pending).then(async()=>{
      if(this.#session===session&&this.#sourceDebug&&this.#status==='running')await this.#startTimer();
    }).catch(error=>{if(this.#session===session)this.#recordFailure(error);});
    return result;
  }

  async execute(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    if((WORLD_COMMANDS as readonly string[]).includes(command)||command===SCRIPT_DEBUG_SAVE_COMMAND||command===SCRIPT_DEBUG_PROGRESS_COMMAND||(SCRIPT_DEBUG_COMMANDS as readonly string[]).includes(command))return this.#scriptDebug(command,args);
    if(this.#sourceDebug&&(!['runtime.read_state','runtime.read_trace','runtime.stop','runtime.start','runtime.restart'].includes(command)||command==='runtime.read_trace'&&Array.isArray(args.components)&&args.components.length>0))
      fail('SCRIPT_DEBUG_COMMAND','Use source-debug controls; stop before other runtime operations.');
    if ((NATIVE_UI_COMMANDS as readonly string[]).includes(command))
      return executeNativeUiCommand(this, command, args);
    if (command === 'runtime.input') return this.queueInputAsync(args);
    argumentsFor(command, args);
    switch (command) {
      case 'runtime.export_input_log': {
        const session = this.#require();
        const current = this.summary();
        if (args.sessionId !== current.sessionId || args.generation !== current.generation || args.expectedTick !== current.tick)
          fail('RUNTIME_CHECKPOINT_CONFLICT', 'Native input-log identity or Tick conflict.');
        if (this.#status !== 'paused' || this.#busy || this.#advancing || this.#opening || this.#inputCount !== 0 || this.#stream?.pendingInputs || this.#stream?.admitting || this.#streamMaintenance)
          fail('NATIVE_INPUT_LOG_NOT_QUIESCENT', 'Pause and commit queued inputs before exporting.');
        if (!this.#inputRecording)
          fail('NATIVE_INPUT_LOG_NOT_RECORDING', 'Start with recordInputs=true to record a complete recipe.');
        return this.#inputRecording.export(this.#root, session.scenePath, this.#seed, session.tick);
      }
      case 'runtime.read_costs':
        return this.#readCosts(args.domain as string);
      case 'runtime.read_state':
        return this.summary();
      case 'runtime.start':
        await this.#start(args);
        break;
      case 'runtime.switch_scene':
        return this.#switchScene(args);
      case 'runtime.restart':
        await this.#start(
          {
            ...args,
            seed: args.seed ?? (this.#session ? this.#seed : undefined),
          },
          this.#activeSceneId,
        );
        break;
      case 'runtime.stop':
        await this.stop();
        break;
      case 'runtime.pause': {
        if(this.#stream){await this.#pauseStream();return this.summary();}
        const session = this.#require();
        const generation = this.#generation;
        const advancing = this.#advancing;
        this.sync(command, args);
        await advancing;
        if (this.#session !== session || this.#generation !== generation)
          fail('RUNTIME_SESSION_STALE', 'Native pause was superseded.');
        this.#require();
        return this.summary();
      }
      case 'runtime.input':
        return this.sync(command, args);
      case 'runtime.read_trace': {
        const session = this.#session;
        if (!session)
          return {
            ...this.summary(),
            inputAudit: this.#inputAudit.report(),
            ...(this.#retiredStreamWork?{nativeStream:this.#retiredStreamWork}:{}),
            observation: null,
            sdkAccess: this.#sdkAccessDiagnostic(),
            sdkSpatial: this.#sdkSpatialDiagnostic(),
            worldWork: this.#worldWorkDiagnostic(),
            spatialWork: this.#spatialWorkDiagnostic(),
          };
        const components = (args.components ?? []) as Array<{
          object: string;
          component: string;
        }>;
        // Status-only polling must remain available while a slow native Tick
        // owns the execution queue. Values require the queued committed query.
        const nativeObservation =
          components.length === 0
            ? await session.observe([])
            : this.#stream ? await this.#observeStream(components) : await session.observeNative(components);
        const observation = {
          session: nativeObservation.session,
          revision: nativeObservation.revision,
          tick: nativeObservation.tick,
          failed: nativeObservation.failed,
          components: nativeObservation.components,
        };
        if (session !== this.#session)
          fail('RUNTIME_SESSION_STALE', 'Native observation was superseded.');
        const summary = this.summary();
        return {
          hostPid: session.pid,
          renderWork: session.renderWork,
          sdkAccess: this.#sdkAccessDiagnostic(),
          sdkSpatial: this.#sdkSpatialDiagnostic(),
          worldWork: this.#worldWorkDiagnostic(),
          spatialWork: this.#spatialWorkDiagnostic(),
          ...summary,
          summary,
          pendingInputs: this.#stream?.pendingInputs??this.#inputCount,
          ...(this.#stream?{nativeStream:this.#stream.work,streamPersistence:this.#lastStreamPersistence}:{}),
          inputAudit: this.#inputAudit.report(),
          persistence: this.#lastPersistence,
          sceneTransition: this.#lastSceneTransition,
          restoreInputs: this.#restoreInputs,
          observation,
        };
      }
      case 'runtime.step_tick': {
        if (!this.#session)
          await this.#start({ ...args, ticks: 1, continuous: false });
        else {
          if (
            (args.scene !== undefined &&
              args.scene !== this.#session.scenePath) ||
            (args.seed !== undefined && args.seed !== this.#seed)
          )
            fail(
              'NATIVE_STUDIO_ARGUMENT_UNSUPPORTED',
              'Restart to change native scene or seed.',
            );
          if(this.#stream)await this.#pauseStream();else this.sync('runtime.pause', {});
          await this.#advance(1);
        }
        break;
      }
      case 'runtime.resume': {
        this.#require();
        if (this.#busy || this.#streamMaintenance)
          fail('RUNTIME_SESSION_BUSY', 'Native advance is already in flight.');
        const count = ticks(args.ticks);
        this.#status = args.continuous === false ? 'paused' : 'running';
        if (args.continuous === false || args.ticks !== undefined) await this.#advance(count);
        if (this.#status === 'running') await this.#startTimer();
        break;
      }
      case 'runtime.advance_ticks': {
        const summary = this.summary();
        if (
          args.sessionId !== summary.sessionId ||
          args.generation !== summary.generation ||
          args.expectedTick !== summary.tick
        )
          fail(
            'RUNTIME_CHECKPOINT_CONFLICT',
            'Native session, generation or Tick conflict.',
          );
        if (this.#status !== 'paused')
          fail(
            'RUNTIME_SESSION_NOT_PAUSED',
            'Pause before bounded advancement.',
          );
        await this.#advance(ticks(args.ticks));
        break;
      }
      default:
        fail(
          'NATIVE_STUDIO_COMMAND_UNSUPPORTED',
          `${command} is not yet supported by the native runtime.`,
        );
    }
    return this.summary();
  }
}
