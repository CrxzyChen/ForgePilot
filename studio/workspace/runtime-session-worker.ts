import {ScriptDebugTransport} from '../runtime-host/adapters/script-debug-transport.ts';
import type {ScriptDebugConfiguration} from '../contracts/script-debug.ts';
import { NativeAudioDeliveryEncoder } from '../presentation/native-audio-delivery-bridge.ts';
import { NativeUiStateEncoder } from '../presentation/native-ui-state-bridge.ts';
import { parentPort, workerData } from 'node:worker_threads';
import {
  NativeRuntimeClient,
  type NativeSessionClient,
} from '../runtime-host/adapters/native-runtime-client.ts';
import {NativeRunLoopSessionClient} from '../runtime-host/adapters/native-run-loop-session-client.ts';
import {NativeRunLoopDelivery,RUN_LOOP_DELIVERY_LIMITS} from '../runtime-host/native-run-loop-delivery.ts';
import type {NativeRunLoopAdmission} from '../runtime-host/native-project-session.ts';
import {RuntimePublicationCharge} from '../electron/runtime-publication-charge.ts';
import { WorkerNativeProcess } from '../runtime-host/worker-native-process.ts';
import { WorkerNativePipeProcess, type NativePipeWork } from '../runtime-host/worker-native-pipe-process.ts';
import { NativeProjectSession } from './project-session-service.ts';
import { PlayerSaveStore } from '../runtime-host/player-save-store.ts';
import { ProjectError } from '../contracts/project.ts';
import { NativeCompileError } from '../contracts/native-compile-error.ts';
import { resolveNativeSceneManifest } from '../compiler/native-scene-catalog.ts';
import { NativeRenderEncoder } from '../presentation/native-render-bridge.ts';
import {packNativeControllerRenderPatch} from '../presentation/native-controller-render-transport.ts';
import { NativeWorkerControllerLayoutEncoder, nativeWorkerRenderBuffer } from '../presentation/native-worker-controller-layout.ts';
import { NativeWorkerRenderFieldEncoder } from '../presentation/native-worker-render-fields.ts';
import type { NativeRenderPatchDelivery } from '../contracts/session-data.ts';
import { type NativeHostPresentation } from '../contracts/host-presentation.ts';

if (!parentPort) throw Error('Native session worker requires an owner.');
const port = parentPort;
let processIo: WorkerNativeProcess | WorkerNativePipeProcess | undefined;
let retiredPipeWork: NativePipeWork | undefined;
const pipeWork = () => processIo instanceof WorkerNativePipeProcess ? processIo.work : retiredPipeWork;
let client: NativeSessionClient | undefined;
let scriptDebugLane:ScriptDebugTransport|undefined;
let scriptDebugConfiguration:ScriptDebugConfiguration={breakpoints:[],watches:[]};
let session: NativeProjectSession | undefined;
let saveStore: PlayerSaveStore | undefined;
let renderEncoder = new NativeRenderEncoder();
const renderLayout = new NativeWorkerControllerLayoutEncoder();
const renderFields = new NativeWorkerRenderFieldEncoder();
let audioEncoder = new NativeAudioDeliveryEncoder();
let uiStateEncoder = new NativeUiStateEncoder();
let commitCutId = 0;
let streamRunning = false, streamTerminal = false, streamDisposing = false;
let streamPump: Promise<void> | undefined;
let streamControls: Promise<unknown> = Promise.resolve();
let delivery: NativeRunLoopDelivery | undefined;
const deliveryCharge = new RuntimePublicationCharge();
function streamControl<T>(operation: () => Promise<T>): Promise<T> {
  const result=streamControls.then(operation);streamControls=result.catch(()=>{});return result;
}
function streamBoundary(reason: 'paused'|'step'|'closed'|'automatic') {
  port.postMessage({kind:'run-loop-boundary',through:delivery!.issued,reason,pause:session?.runLoopPause});
}
async function failStream(error: unknown) {
  if(streamTerminal)return;
  streamTerminal=true;streamRunning=false;
  const failure=error instanceof ProjectError?error:new ProjectError('NATIVE_RUN_STREAM_FAILED',String(error));
  delivery?.abandon(failure);
  await client?.dispose();
  try{await session?.close();}catch{/* The failed ledger remains available. */}
  port.postMessage({kind:'run-loop-failed',error:{code:failure.code,message:failure.message},commitLedger:session?.commitLedger,
    delivery:{status:'unconfirmed',through:delivery?.issued??0}});
}
function publishCommit(commit: NativeRunLoopAdmission) {
  if(streamTerminal)throw new ProjectError('NATIVE_RUN_STREAM_CLOSED','Commit delivery is closed.');
  postReply({kind:'run-loop-commit',id:0,serial:commit.serial,value:commit,tick:session!.tick,presentation:presentation()});
}
function startStreamPump() {
  if(streamPump)return;
  const pending=(async()=>{
    while(streamRunning&&!streamTerminal){
      const commit=await session!.takeRunLoopCommit();
      if(!commit){const automatic=streamRunning;streamRunning=false;if(automatic)streamBoundary('automatic');break;}
      publishCommit(commit);
      if(commit.summary.failure){streamRunning=false;streamBoundary('automatic');break;}
    }
  })();
  streamPump=pending;
  void pending.catch(error=>{
    if(streamDisposing && (error as {code?:string})?.code==='NATIVE_LIFECYCLE_CLOSED')return;
    return failStream(error);
  }).finally(()=>{if(streamPump===pending)streamPump=undefined;});
}
function metadata() {
  return session
    ? {
        pid: session.pid,
        scenePath: session.scenePath,
        uiCatalog: session.uiCatalog,
        seed: session.seed,
        inputActions: session.inputDeclarations(),
        persistenceEnabled: session.persistenceEnabled,
        sceneId: session.selectedSceneId,
      }
    : undefined;
}
function presentation(): NativeHostPresentation | undefined {
  if (!session || !workerData.options.render) return undefined;
  return {
    identity: session.observe([]),
    uiState: uiStateEncoder.encode(
      session.observe([]),
      session.uiStateWork ? session.uiCatalog?.stateDocuments : undefined,
      session.takeUiStateChanges(),
    ),
    uiStateWork: uiStateEncoder.work,
    render: packNativeControllerRenderPatch(renderEncoder.encode(session.renderSnapshot(0, 0)?.payload)),
    audio: audioEncoder.encode(session.audioSnapshot()),
    audioWork: audioEncoder.work,
    diagnostic: session.renderDiagnostic,
    work: session.renderWork,
  };
}
function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}, observeCommit=true) {
  const work = pipeWork();
  if (work) message = { ...message, pipeWork: work };
  if (observeCommit && workerData.options.collectCommitLedger === true && session) {
    const frontier = session.commitFrontier();
    if (frontier) message = { ...message, commitObservation: {
      // Async native replies can follow a later query's reply. Number actual
      // publication cuts, never request submission IDs.
      ...frontier, version: 'studio-commit-observation/1', cutId: ++commitCutId,
    } };
  }
  if (message.presentation) message = { ...message, presentation: { ...message.presentation,
    render: renderFields.encode(renderLayout.encode(message.presentation.render as NativeRenderPatchDelivery | null | undefined), message.presentation.identity),
  } };
  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);
  if(message.kind==='run-loop-commit'){
    try{
      const bytes=deliveryCharge.measure(message,RUN_LOOP_DELIVERY_LIMITS.message).bytes;
      delivery!.issue(message.serial as number,bytes);
      port.postMessage(message,buffer?[buffer]:[]);
    }catch(error){void failStream(error);throw error;}
    return;
  }
  // Each encoded buffer is newly allocated and has no other live consumer.
  port.postMessage(message, buffer ? [buffer] : []);
}
const replyError = (id: number, error: unknown) => {
  const e = error as { code?: string; message?: string; details?: unknown };
  port.postMessage({
    kind: 'reply',
    id,
    ...(pipeWork() ? { pipeWork: pipeWork() } : {}),
    error: {
      code: e.code ?? 'NATIVE_HOST_FAILED',
      message: e.message ?? String(error),
      details: error instanceof NativeCompileError ? error.diagnosticDetails : e.details,
    },
  });
};
port.on('message', async (message) => {
  if(message.kind==='run-loop-ack'){
    try{if(!delivery)throw Error('Unexpected run-loop credit.');delivery.acknowledge(message.through);}
    catch(error){void failStream(error);}return;
  }
  if (message.kind === 'reopen') {
    await openSession();
    return;
  }
  if (message.kind === 'native-pid') {
    processIo!.pid = message.pid;
    return;
  }
  if (message.kind === 'native-data') {
    (message.stream === 'stdout' ? processIo!.stdout : processIo!.stderr).emit(
      'data',
      Buffer.from(
        message.data.buffer,
        message.data.byteOffset,
        message.data.byteLength,
      ),
    );
    port.postMessage({
      kind: 'native-data-ack',
      bytes: message.data.byteLength,
    });
    return;
  }
  if (message.kind === 'native-error') {
    processIo!.emit('error', Error(message.message));
    return;
  }
  if (message.kind === 'native-stdin-error') {
    processIo!.stdin.emit('error', Error(message.message));
    return;
  }
  if (message.kind === 'native-close') {
    if (processIo instanceof WorkerNativePipeProcess) processIo.hostClosed(message.code, message.signal);
    else processIo!.emit('close', message.code, message.signal);
    return;
  }
  if (message.kind !== 'request') return;
  const { id, op, args } = message;
  try {
    if (!session) throw Error('Native host is not open.');
    const committedTick = session.tick;
    let value: unknown;
    let ownedFrame: string | undefined;
    switch (op) {
      case 'captureDebugWorld': {value=await session.captureDebugWorld(args[0]);break;}
      case 'captureDebugProgress': {
        if(!scriptDebugLane||!session.scriptDebugEvolution)throw new ProjectError('SCRIPT_DEBUG_SELECTION','Select evolution source debugging.');
        const identity=session.observe([]);value=await scriptDebugLane.requestProgress({session:identity.session,revision:identity.revision,stop:args[0]});break;
      }
      case 'scriptDebug': {
        if(!scriptDebugLane||!session.scriptDebugMaps)throw new ProjectError('SCRIPT_DEBUG_UNSELECTED','Select source debugging first.');
        const identity=session.observe([]);
        const snapshot=await scriptDebugLane.request({...args[0],session:identity.session,revision:identity.revision});
        if(args[0].action==='configure')scriptDebugConfiguration=structuredClone(args[0].configuration);
        value={snapshot,modules:session.scriptDebugMaps,configuration:scriptDebugConfiguration,projectRevision:session.scriptDebugProjectRevision,...(session.readonlyWorldMode?{worldDebug:session.readonlyWorldMode}:{}),...(session.worldLoad?{worldLoad:session.worldLoad}:{}),...(session.scriptDebugEvolution?{saveEvolution:session.scriptDebugEvolution}:{}),...(session.scriptDebugProgress?{progressLoad:session.scriptDebugProgress}:{})};
        break;
      }
      case 'projectInputTypes':
        value = session.projectInputTypes(args[0]);
        break;
      case 'resourceCost':
        value = session.resourceCost;
        break;
      case 'resourceDecodeCost':
        value = session.resourceDecodeCost;
        break;
      case 'sourceWork':
        value = session.sourceWork;
        break;
      case 'dispose':
        await streamControl(async()=>{
          streamRunning=false;streamDisposing=true;
          await session!.close(publishCommit);
          await streamPump?.catch(error=>{if((error as {code?:string})?.code!=='NATIVE_LIFECYCLE_CLOSED')throw error;});
          if(delivery){streamBoundary('closed');await delivery.drained();}
        });
        retiredPipeWork = pipeWork();
        value = {
          transport: session.transportResidency,
          observation: session.observationWork,
          ...(processIo instanceof WorkerNativePipeProcess ? { pipeResidency: processIo.residency } : {}),
          ...(workerData.options.collectCommitLedger === true ? { commitLedger: session.commitLedger } : {}),
          ...(delivery ? {runLoopRetirement:session.runLoopRetirement,deliveryResidency:delivery.residency} : {}),
        };
        session = undefined;
        saveStore = undefined;
        client = undefined;
        scriptDebugLane=undefined;scriptDebugConfiguration={breakpoints:[],watches:[]};
        processIo = undefined;
        renderEncoder = new NativeRenderEncoder();
        renderLayout.clear();
        renderFields.clear();
        audioEncoder = new NativeAudioDeliveryEncoder();
        uiStateEncoder = new NativeUiStateEncoder();
        delivery=undefined;
        break;
      case 'runLoopResume':
        value=await streamControl(async()=>{const result=await session!.resumeRunLoop();streamRunning=true;startStreamPump();return result;});
        break;
      case 'runLoopPrepare':
        value=await streamControl(()=>session!.prepareRunLoop());
        break;
      case 'runLoopPersistence':
        value=await streamControl(async()=>{
          streamRunning=false;
          await session!.pauseRunLoop(publishCommit);await streamPump;streamBoundary('paused');
          return session!.serviceRunLoopPersistence(saveStore);
        });
        break;
      case 'runLoopPause':
        value=await streamControl(async()=>{
          streamRunning=false;
          const result=await session!.pauseRunLoop(publishCommit);await streamPump;streamBoundary('paused');return result.boundary;
        });
        break;
      case 'runLoopStep':
        value=await streamControl(async()=>{
          const result=await session!.stepRunLoop();if(result)publishCommit(result);streamBoundary('step');return result;
        });
        break;
      case 'runLoopInput':
        value=await session.queueRunLoopInput(args[0],args[1],args[2]);
        break;
      case 'runLoopCancelInputs':
        value=await session.cancelRunLoopInputs();
        break;
      case 'runLoopState':
        if(!delivery)throw new ProjectError('NATIVE_RUN_LOOP_SELECTION','Run loop is not installed.');
        value={native:client!.work,delivery:delivery.residency,pause:session.runLoopPause};
        break;
      case 'scheduleControl':
        value = await session.scheduleControl(args[0]);
        break;
      case 'commitFrontier':
        value = session.commitFrontier();
        break;
      case 'advance':
        ownedFrame = (
          await session.advanceForHost(args[0], true, args[1], args[2])
        ).nativeFrame;
        break;
      case 'advanceSummary': {
        // Apply and validate every committed delta inside the owning worker.
        // Control-only consumers do not need a second copy of that graph.
        value = (await session.advanceForHost(args[0], false, args[1], args[2], args[3]))
          .summary;
        break;
      }
      case 'checkpoint':
        ownedFrame = await session.checkpointForHost();
        break;
      case 'advancePersistent':
        value = await session.advancePersistent(args[0], saveStore, args[1]);
        break;
      case 'savePersistent':
      case 'loadPersistent':
        if (!saveStore)
          throw new ProjectError(
            'NATIVE_SAVE_NOT_CONFIGURED',
            'The host has not configured save storage.',
          );
        value = await (op === 'savePersistent'
          ? session.savePersistent(saveStore, args[0])
          : session.loadPersistent(saveStore, args[0]));
        break;
      case 'restore': {
        // The received argument belongs exclusively to this worker. Move it into
        // the session queue rather than cloning the entire checkpoint again.
        const pending = session.restoreTransferredCheckpoint(args[0]);
        args[0] = undefined;
        await pending;
        break;
      }
      case 'observe':
        value = session.observe(args[0]);
        break;
      case 'observeNative':
        value = await session.observeNative(args[0], args[1]);
        break;
      case 'observeObjectsNative':
        value = await session.observeObjectsNative(args[0], args[1]);
        break;
      case 'observeAnimationPosesNative':
        value = await session.observeAnimationPosesNative(args[0], args[1]);
        break;
      case 'objectPresentation':
        value = session.objectPresentation(args[0]);
        break;
      default:
        throw Error('Unsupported native host operation.');
    }
    const framed = op === 'advance' || op === 'checkpoint';
    const nativeFrame = framed
      ? (ownedFrame ?? client!.takeReplyFrame(value))
      : undefined;
    if (framed && nativeFrame === undefined)
      throw Error('Validated native reply frame is missing.');
    postReply({
      kind: 'reply',
      id,
      value: framed ? undefined : value,
      nativeFrame,
      tick: session?.tick ?? committedTick,
      metadata:
        (op === 'advancePersistent' || op === 'runLoopPersistence') &&
        (value as { status?: string })?.status === 'replaced'
          ? metadata()
          : undefined,
      presentation: op === 'runLoopPersistence' && (value as {status?:string})?.status === 'replaced' ? presentation() :
        op === 'captureDebugWorld' || op === 'captureDebugProgress' || op === 'scriptDebug' || op === 'commitFrontier' || op === 'scheduleControl' || op.startsWith('runLoop') ? undefined : presentation(),
    },!op.startsWith('runLoop'));
  } catch (error) {
    replyError(id, error);
  }
});
async function openSession() {
  if (session || client) {
    replyError(0, Error('Session is already open'));
    return;
  }
  commitCutId = 0;
  streamRunning=false;streamTerminal=false;streamDisposing=false;streamPump=undefined;streamControls=Promise.resolve();
  delivery=workerData.options.runLoop ? new NativeRunLoopDelivery(error=>{void failStream(error);}) : undefined;
  renderLayout.clear();
  renderFields.clear();
  retiredPipeWork = undefined;
  processIo = process.platform === 'win32'
    ? new WorkerNativePipeProcess(message => port.postMessage(message),(workerData.options.runLoop||workerData.options.scriptDebug)?'native-worker-pipes/2':'native-worker-pipes/1')
    : new WorkerNativeProcess(message => port.postMessage(message));
  scriptDebugLane=workerData.options.scriptDebug?new ScriptDebugTransport(processIo):undefined;
  if(scriptDebugLane)scriptDebugLane.onSnapshot=value=>port.postMessage({kind:'script-debug',value});
  client = workerData.options.runLoop ? new NativeRunLoopSessionClient({
    projectRoot:workerData.root,executable:workerData.executable,transportFactory:()=>processIo!,
  }) : new NativeRuntimeClient({
    projectRoot: workerData.root,
    executable: workerData.executable,
    transport: scriptDebugLane??processIo,
    scriptDebug:workerData.options.scriptDebug,
  });
  try {
    const persistence = workerData.options.persistence;
    saveStore = persistence
      ? new PlayerSaveStore(persistence.root, persistence.gameId)
      : undefined;
    session = await NativeProjectSession.open(
      workerData.root,
      workerData.executable,
      {
        ...workerData.options,
        client,
        manifestPath:
          workerData.options.sceneId !== undefined
            ? resolveNativeSceneManifest(
                workerData.root,
                workerData.options.sceneId,
              )
            : workerData.options.manifestPath,
      },
    );
    delete workerData.options.debugProgress;delete workerData.options.debugWorld;
    if(scriptDebugLane){
      const identity=session.observe([]);
      await scriptDebugLane.request({action:'configure',session:identity.session,revision:identity.revision,modules:session.scriptDebugMaps,configuration:scriptDebugConfiguration});
    }
    postReply({
      kind: 'reply',
      id: 0,
      value: metadata(),
      tick: session?.tick ?? 0,
      presentation: presentation(),
    });
  } catch (error) {
    await client.dispose();
    replyError(0, error);
  }
}
await openSession();
