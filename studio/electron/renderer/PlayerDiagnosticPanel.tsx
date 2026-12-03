import {admitAnimationSourceReceipt} from './animation-resource-document.ts';
import type {AnimationUploadSourceTarget,AnimationUploadSourceVerification} from '../../contracts/native-player-animation-upload-source.ts';
import {admitFrameImageSourceReceipt} from './frame-image-resource-document.ts';
import type {FrameImageSourceTarget,FrameImageSourceVerification} from '../../contracts/native-player-frame-image-source.ts';
import {PlayerFrameUploadEvents} from './PlayerFrameUploadEvents.tsx';
import type {PlayerFrameUploadObservation} from '../../contracts/native-player-frame-uploads.ts';
import { PlayerControllerUploadEvents } from './PlayerControllerUploadEvents.tsx';
import { admitControllerSourceReceipt } from './controller-resource-document.ts';
import type { ControllerUploadSourceTarget, ControllerUploadSourceVerification } from '../../contracts/native-player-controller-upload-source.ts';
import type { PlayerControllerUploadObservation } from '../../contracts/native-player-controller-uploads.ts';
import { PlayerMeshUploadEvents } from './PlayerMeshUploadEvents.tsx';
import type { PlayerMeshUploadSnapshot } from '../../contracts/native-player-mesh-uploads.ts';
import type { MeshUploadSourceTarget, MeshUploadSourceVerification } from '../../contracts/native-player-mesh-upload-source.ts';
import { PlayerStaticUploadEvents } from './PlayerStaticUploadEvents.tsx';
import type { PlayerStaticUploadEvent, PlayerStaticUploadSnapshot } from '../../contracts/native-player-static-uploads.ts';
import type { StaticUploadSourceTarget, StaticUploadSourceVerification } from '../../contracts/native-player-static-upload-source.ts';
import type { PlayerControllerGpuSnapshot } from '../../contracts/native-player-controller-gpu.ts';
import { PlayerControllerGpu } from './PlayerControllerGpu.tsx';
import type { PlayerGpuObservation } from '../../contracts/native-player-gpu.ts';
import { memo, useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import type { PlayerDiagnosticService } from '../../workspace/player-diagnostic-service.ts';
import type { PlayerDecodeSnapshot } from '../../contracts/native-player-diagnostics.ts';
import type { AudioDeviceReply, AudioDeviceRequest } from '../../contracts/native-audio-device.ts';
import './player-diagnostic-panel.css';
import { PlayerRendererResources } from './PlayerRendererResources.tsx';
import type { PlayerRendererObservation } from '../../contracts/native-player-renderer.ts';
import type { PlayerUploadEvent, PlayerUploadSnapshot } from '../../contracts/native-player-uploads.ts';
import type { UploadSourceTarget, UploadSourceVerification } from '../../contracts/native-player-upload-source.ts';
import { PlayerUploadEvents } from './PlayerUploadEvents.tsx';

type Status = ReturnType<PlayerDiagnosticService['status']>;
type Sample = { owner: string; data: PlayerDecodeSnapshot };
const labels: Record<string, string> = { IDLE: '尚未启动', PREPARING: '正在准备项目', RUNNING: '诊断已连接', STOPPING: '正在关闭，仍保留会话', CLOSED: '已退出' };

/** Local snapshots only. The project host, not a tab, owns the Player lifetime. */
export type StaticUploadTabSnapshot = { projectRoot: string; sessionId: string; data: PlayerStaticUploadSnapshot };
export type MeshUploadTabSnapshot = { projectRoot: string; sessionId: string; data: PlayerMeshUploadSnapshot };
export type ControllerUploadTabSnapshot = {projectRoot:string;sessionId:string;data:PlayerControllerUploadObservation};
export type FrameUploadTabSnapshot={projectRoot:string;sessionId:string;data:PlayerFrameUploadObservation};
type Props = { onOpenAnimationSource?:(target:AnimationUploadSourceTarget,receipt:AnimationUploadSourceVerification,isCurrent:()=>boolean)=>Promise<void>; onOpenFrameImageResource?:(target:FrameImageSourceTarget,receipt:FrameImageSourceVerification,isCurrent:()=>boolean)=>Promise<void>; frameUploadCache?:{get:()=>FrameUploadTabSnapshot|null;set:(value:FrameUploadTabSnapshot|null)=>void}; controllerUploadCache?: {get:()=>ControllerUploadTabSnapshot|null;set:(value:ControllerUploadTabSnapshot|null)=>void}; onOpenControllerUploadSource?:(target:ControllerUploadSourceTarget,receipt:ControllerUploadSourceVerification,isCurrent:()=>boolean)=>Promise<void>; meshUploadCache?: { get: () => MeshUploadTabSnapshot | null; set: (value: MeshUploadTabSnapshot | null) => void }; onOpenMeshUploadSource?: (target: MeshUploadSourceTarget, isCurrent: () => boolean) => Promise<void>; staticUploadCache?: { get: () => StaticUploadTabSnapshot | null; set: (value: StaticUploadTabSnapshot | null) => void }; onOpenStaticUploadSource?: (target: StaticUploadSourceTarget, isCurrent: () => boolean) => Promise<void>; projectRoot: string; onOpenResource: (path: string) => void; onOpenUploadSource?: (target: UploadSourceTarget, isCurrent: () => boolean) => Promise<void> };
export const PlayerDiagnosticPanel = memo(function PlayerDiagnosticPanel(props: Props) {
  return <PlayerDiagnosticPanelBody key={props.projectRoot} {...props} />;
});
const frameFormat=(version:string|undefined)=>version==='native-player-diagnostic-session/15'?'native-player-frame-upload-events/2':version==='native-player-diagnostic-session/14'?'native-player-frame-upload-events/1':null;
const controllerFormat=(version:string|undefined)=>(version==='native-player-diagnostic-session/13'||(version==='native-player-diagnostic-session/14'||version==='native-player-diagnostic-session/15'))?'native-player-controller-upload-events/2':version==='native-player-diagnostic-session/12'?'native-player-controller-upload-events/1':null;
function PlayerDiagnosticPanelBody({ onOpenAnimationSource, onOpenFrameImageResource, frameUploadCache, controllerUploadCache, onOpenControllerUploadSource, projectRoot, onOpenResource, onOpenUploadSource, onOpenStaticUploadSource, staticUploadCache, meshUploadCache, onOpenMeshUploadSource }: Props) {
  const [status, setStatus] = useState<Status | null>(null);
  const [sample, setSample] = useState<Sample | null>(null);
  const [controller, setController] = useState<PlayerControllerGpuSnapshot | null>(null);
  const [gpu, setGpu] = useState<PlayerGpuObservation | null>(null);
  const [renderer, setRenderer] = useState<PlayerRendererObservation | null>(null);
  const [frameUploads,setFrameUploadsState]=useState<PlayerFrameUploadObservation|null>(null);
  const localFrameUploadCache=useRef<FrameUploadTabSnapshot|null>(null);
  const [controllerUploads,setControllerUploadsState]=useState<PlayerControllerUploadObservation|null>(null);
  const controllerVersion=useRef<string|undefined>(undefined);
  const localControllerUploadCache=useRef<ControllerUploadTabSnapshot|null>(null);
  const [meshUploads,setMeshUploadsState] = useState<PlayerMeshUploadSnapshot|null>(null);
  const localMeshUploadCache = useRef<MeshUploadTabSnapshot|null>(null);
  const [staticUploads, setStaticUploadsState] = useState<PlayerStaticUploadSnapshot | null>(null);
  const localStaticUploadCache = useRef<StaticUploadTabSnapshot | null>(null);
  const [uploads, setUploads] = useState<PlayerUploadSnapshot | null>(null);
  const [audio, setAudio] = useState<AudioDeviceReply | null | undefined>(undefined);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [confirmForce, setConfirmForce] = useState(false);
  const life = useRef(0), operation = useRef(0), statusRevision = useRef(0), flight = useRef(''), refreshingRef = useRef(false), owner = useRef<string | null>(null);
  const setStaticUploads = (data: PlayerStaticUploadSnapshot | null) => {
    const retained = data && owner.current ? { projectRoot, sessionId: owner.current, data } : null;
    if (staticUploadCache) staticUploadCache.set(retained);
    else localStaticUploadCache.current = retained;
    setStaticUploadsState(data);
  };
  const setMeshUploads = (data: PlayerMeshUploadSnapshot | null) => {
    const retained = data && owner.current ? { projectRoot, sessionId: owner.current, data } : null;
    if(meshUploadCache)meshUploadCache.set(retained);else localMeshUploadCache.current=retained;
    setMeshUploadsState(data);
  };
  const setControllerUploads=(data:PlayerControllerUploadObservation|null)=>{
    if(data&&data.format!==controllerFormat(controllerVersion.current))throw Error('PLAYER_CONTROLLER_UPLOAD_PROTOCOL');
    const retained=data&&owner.current?{projectRoot,sessionId:owner.current,data}:null;
    if(controllerUploadCache)controllerUploadCache.set(retained);else localControllerUploadCache.current=retained;
    setControllerUploadsState(data);
  };
  const setFrameUploads=(data:PlayerFrameUploadObservation|null)=>{
    if(data&&data.format!==frameFormat(controllerVersion.current))throw Error('PLAYER_FRAME_UPLOAD_PROTOCOL');
    const retained=data&&owner.current?{projectRoot,sessionId:owner.current,data}:null;
    if(frameUploadCache)frameUploadCache.set(retained);else localFrameUploadCache.current=retained;
    setFrameUploadsState(data);
  };
  const acceptStatus = (next: Status) => {
    if (owner.current !== next.sessionId) { setSample(null); setRenderer(null); setGpu(null); setController(null); setUploads(null); setAudio(undefined); setChoice(''); setConfirmForce(false); }
    const retained = staticUploadCache ? staticUploadCache.get() : localStaticUploadCache.current;
    if (retained && retained.projectRoot === projectRoot && retained.sessionId === next.sessionId && (next.version === 'native-player-diagnostic-session/10' || (next.version === 'native-player-diagnostic-session/11' || (next.version === 'native-player-diagnostic-session/12' || (next.version === 'native-player-diagnostic-session/13' || (next.version === 'native-player-diagnostic-session/14' || next.version === 'native-player-diagnostic-session/15'))))) && (next.state === 'RUNNING' || next.state === 'CLOSED')) setStaticUploadsState(retained.data);
    else setStaticUploads(null);
    const meshRetained = meshUploadCache ? meshUploadCache.get() : localMeshUploadCache.current;
    if(meshRetained && meshRetained.projectRoot === projectRoot && meshRetained.sessionId === next.sessionId && (next.version === 'native-player-diagnostic-session/11' || (next.version === 'native-player-diagnostic-session/12' || (next.version === 'native-player-diagnostic-session/13' || (next.version === 'native-player-diagnostic-session/14' || next.version === 'native-player-diagnostic-session/15')))) && (next.state === 'RUNNING' || next.state === 'CLOSED'))setMeshUploadsState(meshRetained.data);
    else setMeshUploads(null);
    const controllerRetained=controllerUploadCache?controllerUploadCache.get():localControllerUploadCache.current;
    if(controllerRetained&&controllerRetained.projectRoot===projectRoot&&controllerRetained.sessionId===next.sessionId&&controllerRetained.data.format===controllerFormat(next.version)&&(next.state==='RUNNING'||next.state==='CLOSED'))setControllerUploadsState(controllerRetained.data);
    else setControllerUploads(null);
    const frameRetained=frameUploadCache?frameUploadCache.get():localFrameUploadCache.current;
    if(frameRetained&&frameRetained.projectRoot===projectRoot&&frameRetained.sessionId===next.sessionId&&frameRetained.data.format===frameFormat(next.version)&&(next.state==='RUNNING'||next.state==='CLOSED'))setFrameUploadsState(frameRetained.data);
    else setFrameUploads(null);
    controllerVersion.current=next.version;
    statusRevision.current++; owner.current = next.sessionId; setStatus(next);
  };
  const call = async <T,>(command: string, args: Record<string, unknown> = {}): Promise<T> => {
    const result = await window.aiGameStudio.workspace.playerDiagnostic(projectRoot, `player.diagnostics.${command}`, args);
    if (!result.ok) throw Error(`${result.error.code}: ${result.error.message}`);
    return result.value as T;
  };
  const refresh = async () => {
    if (refreshingRef.current) return;
    const epoch = life.current, revision = statusRevision.current, sequence = operation.current;
    refreshingRef.current = true; setRefreshing(true);
    try { const next = await call<Status>('status'); if (life.current === epoch && operation.current === sequence && statusRevision.current === revision) acceptStatus(next); }
    catch (e) { if (life.current === epoch) setError(String(e)); }
    finally { if (life.current === epoch) { refreshingRef.current = false; setRefreshing(false); } }
  };
  useEffect(() => {
    const epoch = ++life.current;
    void Promise.resolve().then(() => { if (life.current === epoch) void refresh(); });
    return () => { life.current = epoch + 1; };
    // Each project mount captures its own IPC root; subsequent reads are explicit.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [projectRoot]);
  const run = async (kind: string, action: () => Promise<void>) => {
    if (flight.current && !(kind === 'close' && flight.current === 'start' && status?.state === 'PREPARING')) return;
    const epoch = life.current, sequence = ++operation.current;
    flight.current = kind; setBusy(kind); setError('');
    try { await action(); }
    catch (e) { if (life.current === epoch && operation.current === sequence) { setError(String(e)); await refresh(); } }
    finally { if (life.current === epoch && operation.current === sequence) { flight.current = ''; setBusy(''); } }
  };
  // Guard every awaited result, including callbacks already in flight at unmount.
  const guarded = async <T,>(command: string, args: Record<string, unknown>, apply: (v: T) => void) => {
    const epoch = life.current, sequence = operation.current, previousOwner = owner.current, value = await call<T>(command, args);
    const targetStillCurrent = args.sessionId === undefined ? (owner.current === previousOwner || owner.current === (value as Status).sessionId) : args.sessionId === owner.current;
    if (life.current === epoch && operation.current === sequence && targetStillCurrent) apply(value);
  };
  const running = status?.state === 'RUNNING';
  const owned = !!status?.sessionId && status.state !== 'CLOSED';
  const audioRequest = (op: AudioDeviceRequest['operation']) => {
    if (!audio || !status?.sessionId) return;
    void run('audio', () => guarded<{ audio: AudioDeviceReply }>('audio', { sessionId: status.sessionId, request: {
      protocol: 'native-audio-device/1', requestId: `gui:${crypto.randomUUID()}`, hostSession: audio.hostSession, inventoryRevision: audio.inventoryRevision, operation: op,
    } }, v => { setAudio(v.audio); if (v.audio.error) setError(v.audio.error.code); }));
  };
  const stop = (force = false) => {
    if (!status?.sessionId) return;
    if (!force && status.version === 'native-player-diagnostic-session/1') { setConfirmForce(true); return; }
    setConfirmForce(false);
    void run('close', () => guarded<Status>('stop', { sessionId: status.sessionId, ...(force ? { mode: 'force' } : {}) }, acceptStatus));
  };
  const stateLabel = status?.state === 'CLOSED' ? (status.graceful ? '正常退出' : status.forced ? '已强制退出' : '已退出（未确认正常关闭）') : labels[status?.state ?? ''] ?? '正在查询';
  const locateUpload = (event: PlayerUploadEvent, field: string | null) => {
    if (!uploads || !('format' in uploads.context.source) || !event.objectId || !event.componentId || !status?.sessionId || !onOpenUploadSource) return;
    const target: UploadSourceTarget = { format: 'native-player-upload-source-target/1', source: uploads.context.source, objectId: event.objectId, componentId: event.componentId, field };
    void run('locate-upload', async () => {
      const epoch = life.current, sequence = operation.current, selectedOwner = owner.current;
      const isCurrent = () => life.current === epoch && operation.current === sequence && owner.current === selectedOwner;
      const receipt = await call<UploadSourceVerification>('source', { sessionId: selectedOwner, target });
      if (!isCurrent()) return;
      if (receipt.format !== 'native-player-upload-source-verification/1' || receipt.sessionId !== selectedOwner || receipt.sourceSha256 !== target.source.sourceSha256 || JSON.stringify(receipt.target) !== JSON.stringify(target)) throw Error('PLAYER_UPLOAD_SOURCE_PROTOCOL');
      await onOpenUploadSource(target, isCurrent);
    });
  };
  const locateStaticUpload = (event: PlayerStaticUploadEvent) => {
    if (!staticUploads || !status?.sessionId || !onOpenStaticUploadSource || event.resource.unavailable !== null || !event.resource.path || !event.resource.contentSha256) return;
    const target: StaticUploadSourceTarget = { format: 'native-player-static-upload-source-target/1', category: event.category, resource: { path: event.resource.path, contentSha256: event.resource.contentSha256 } };
    void run('locate-static-upload', async () => {
      const epoch = life.current, sequence = operation.current, selectedOwner = owner.current;
      const isCurrent = () => life.current === epoch && operation.current === sequence && owner.current === selectedOwner;
      const receipt = await call<StaticUploadSourceVerification>('static-source', { sessionId: selectedOwner, target });
      if (!isCurrent()) return;
      if (receipt.format !== 'native-player-static-upload-source-verification/1' || receipt.sessionId !== selectedOwner || receipt.contentSha256 !== target.resource.contentSha256 || JSON.stringify(receipt.target) !== JSON.stringify(target) || receipt.scope !== 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF' || !Number.isSafeInteger(receipt.bytes) || receipt.bytes < 0 || receipt.bytes > 67108864 || receipt.assetKind !== (target.category === 'static-texture' ? 'image' : 'mesh')) throw Error('PLAYER_STATIC_UPLOAD_SOURCE_PROTOCOL');
      await onOpenStaticUploadSource(target, isCurrent);
    });
  };
  const locateMeshUpload = (target: MeshUploadSourceTarget) => {
    if(!meshUploads || !status?.sessionId || !onOpenMeshUploadSource)return;
    void run('locate-mesh',async()=>{
      const epoch=life.current,sequence=operation.current,selectedOwner=owner.current;
      const isCurrent=()=>life.current===epoch&&operation.current===sequence&&owner.current===selectedOwner;
      const receipt=await call<MeshUploadSourceVerification>('mesh-source',{sessionId:selectedOwner,target});
      if(!isCurrent())return;
      const component=target.kind==='component',hash=component?target.source.sourceSha256:target.resource.contentSha256;
      const scope=component?'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF':'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF';
      if(receipt.format!=='native-player-mesh-upload-source-verification/1'||receipt.sessionId!==selectedOwner||receipt.contentSha256!==hash||JSON.stringify(receipt.target)!==JSON.stringify(target)||receipt.scope!==scope||!Number.isSafeInteger(receipt.bytes)||receipt.bytes<0||receipt.bytes>(component?4194304:67108864)||receipt.assetKind!==(component?'scene':target.role==='mesh'?'mesh':'image'))throw Error('PLAYER_MESH_UPLOAD_SOURCE_PROTOCOL');
      await onOpenMeshUploadSource(target,isCurrent);
    });
  };
  const locateAnimationSource=(target:AnimationUploadSourceTarget)=>{
    if(!frameUploads||!status?.sessionId||!onOpenAnimationSource)return;
    void run('locate-animation-source',async()=>{
      const epoch=life.current,sequence=operation.current,selectedOwner=owner.current!;
      const isCurrent=()=>life.current===epoch&&operation.current===sequence&&owner.current===selectedOwner;
      const result=await call<unknown>('animation-source',{sessionId:selectedOwner,target});
      if(!isCurrent())return;
      const receipt=admitAnimationSourceReceipt(result,target,selectedOwner);
      await onOpenAnimationSource(target,receipt,isCurrent);
    });
  };
  const locateFrameImage=(target:FrameImageSourceTarget)=>{
    if(!frameUploads||!status?.sessionId||!onOpenFrameImageResource)return;
    void run('locate-frame-image',async()=>{
      const epoch=life.current,sequence=operation.current,selectedOwner=owner.current!;
      const isCurrent=()=>life.current===epoch&&operation.current===sequence&&owner.current===selectedOwner;
      const result=await call<unknown>('frame-source',{sessionId:selectedOwner,target});
      if(!isCurrent())return;
      const receipt=admitFrameImageSourceReceipt(result,target,selectedOwner);
      await onOpenFrameImageResource(target,receipt,isCurrent);
    });
  };
  const locateControllerUpload=(target:ControllerUploadSourceTarget)=>{
    if(!controllerUploads||!status?.sessionId||!onOpenControllerUploadSource)return;
    void run('locate-controller',async()=>{
      const epoch=life.current,sequence=operation.current,selectedOwner=owner.current!;
      const isCurrent=()=>life.current===epoch&&operation.current===sequence&&owner.current===selectedOwner;
      const result=await call<unknown>('controller-source',{sessionId:selectedOwner,target});
      if(!isCurrent())return;
      const receipt=admitControllerSourceReceipt(result,target,selectedOwner);
      await onOpenControllerUploadSource(target,receipt,isCurrent);
    });
  };
  return <section className="player-diagnostic-panel" data-player-diagnostic="panel" data-state={status?.state ?? 'LOADING'} aria-label="独立 Player 诊断" aria-busy={!!busy || refreshing}>
    <header><Activity aria-hidden="true" /><strong>独立 Player 诊断</strong><output aria-live="polite">{busy === 'start' ? '正在准备并启动…' : busy === 'close' ? '正在等待退出…' : stateLabel}</output></header>
    <p>单独打开诊断窗口。下方为上次查询结果；解码耗时属于 CPU 调用记录，不代表整帧性能。</p>
    <div className="player-diagnostic-actions">
      <button type="button" data-action="start" disabled={!status || owned || !!busy} onClick={() => void run('start', () => { setSample(null); setRenderer(null); setGpu(null); setController(null); setUploads(null); setStaticUploads(null); setMeshUploads(null); setControllerUploads(null); setFrameUploads(null); setAudio(undefined); return guarded<Status>('start', { version: 'native-player-diagnostic-session/15' }, acceptStatus); })}>启动诊断窗口</button>
      <button type="button" data-action="status" disabled={refreshing} onClick={() => void refresh()}>刷新状态</button>
      <button type="button" data-action="read" disabled={!running || !!busy} onClick={() => void run('read', () => guarded<{ sample: Sample }>('read', { sessionId: status!.sessionId }, v => setSample(v.sample)))}>读取解码记录</button>
      <button type="button" data-action="renderer" disabled={!running || !!busy || (status?.version !== 'native-player-diagnostic-session/3' && status?.version !== 'native-player-diagnostic-session/4' && status?.version !== 'native-player-diagnostic-session/5' && status?.version !== 'native-player-diagnostic-session/6' && status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15'))} onClick={() => void run('renderer', () => guarded<{ sample: { data: PlayerRendererObservation } }>('renderer', { sessionId: status!.sessionId }, v => setRenderer(v.sample.data)))}>读取资源驻留</button>
      <button type="button" data-action="gpu" disabled={!running || !!busy || (status?.version !== 'native-player-diagnostic-session/4' && status?.version !== 'native-player-diagnostic-session/5' && status?.version !== 'native-player-diagnostic-session/6' && status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15'))} onClick={() => void run('gpu', () => guarded<{ sample: { data: PlayerGpuObservation } }>('gpu', { sessionId: status!.sessionId }, v => setGpu(v.sample.data)))}>读取 GPU 耗时</button>
      <button type="button" data-action="controller-gpu" disabled={!running || !!busy || (status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15'))} onClick={() => void run('controller-gpu', () => guarded<{ sample: { data: PlayerControllerGpuSnapshot } }>('controller-gpu', { sessionId: status!.sessionId }, v => setController(v.sample.data)))}>读取控制器计算</button>
      <button type="button" data-action="uploads" disabled={!running || !!busy || status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15')} onClick={() => void run('uploads', async () => { setUploads(null); await guarded<{ sample: { data: PlayerUploadSnapshot } }>('uploads', { sessionId: status!.sessionId }, v => setUploads(v.sample.data)); })}>读取精灵上传</button>
      <button type="button" data-action="frame-uploads" disabled={!running||!!busy||(status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15')} onClick={()=>void run('frame-uploads',async()=>{setFrameUploads(null);await guarded<{sample:{data:PlayerFrameUploadObservation}}>('frame-uploads',{sessionId:status!.sessionId},v=>setFrameUploads(v.sample.data));})}>读取帧上传</button>
      <button type="button" data-action="controller-uploads" disabled={!running||!!busy||!controllerFormat(status?.version)} onClick={()=>void run('controller-uploads',async()=>{setControllerUploads(null);await guarded<{sample:{data:PlayerControllerUploadObservation}}>('controller-uploads',{sessionId:status!.sessionId},v=>setControllerUploads(v.sample.data));})}>读取控制器上传</button>
      <button type="button" data-action="mesh-uploads" disabled={!running || !!busy || status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15')} onClick={() => void run('mesh-uploads', async () => { setMeshUploads(null); await guarded<{sample:{data:PlayerMeshUploadSnapshot}}>('mesh-uploads',{sessionId:status!.sessionId},v=>setMeshUploads(v.sample.data)); })}>读取网格上传</button>
      <button type="button" data-action="static-uploads" disabled={!running || !!busy || status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15')} onClick={() => void run('static-uploads', async () => { setStaticUploads(null); await guarded<{ sample: { data: PlayerStaticUploadSnapshot } }>('static-uploads', { sessionId: status!.sessionId }, v => setStaticUploads(v.sample.data)); })}>读取静态上传</button>
      <button type="button" data-action="close" disabled={!owned || (!!busy && !(busy === 'start' && status?.state === 'PREPARING'))} onClick={() => stop()}>{status?.state === 'PREPARING' ? '取消启动' : status?.state === 'STOPPING' ? '重试关闭' : status?.version === 'native-player-diagnostic-session/1' ? '关闭旧版会话…' : '正常关闭'}</button>
      <button type="button" data-action="force" className="player-diagnostic-danger" disabled={!owned || !!busy} onClick={() => setConfirmForce(true)}>强制停止…</button>
    </div>
    {confirmForce && <fieldset className="player-diagnostic-confirm" aria-label="确认强制停止"><span>强制停止不保证保存或完成资源关闭。</span><button type="button" data-action="confirm-force" disabled={!!busy} className="player-diagnostic-danger" onClick={() => stop(true)}>确认强制停止</button><button type="button" onClick={() => setConfirmForce(false)}>取消</button></fieldset>}
    {error && <p className="player-diagnostic-error" role="alert">{error}</p>}
    {status?.errorCode && <p className="player-diagnostic-error">会话记录：{status.errorCode}</p>}
    {status?.sessionId && <details><summary>会话身份与启动修订</summary><dl><dt>会话</dt><dd>{status.sessionId}</dd><dt>Player</dt><dd>{status.playerOwner ?? '尚未连接'}</dd><dt>启动修订</dt><dd>{status.projectRevision ?? '准备中'}</dd><dt>退出码</dt><dd>{status.exitCode ?? '尚未退出'}</dd></dl><p>启动修订和解码记录属于该次运行；资源按钮打开当前项目文件。</p></details>}
    {sample ? <div className="player-diagnostic-decodes"><p>{sample.data.records.length} 条 · {sample.data.complete ? '本次快照完整' : '本次快照不完整'} · 进行中 {sample.data.inFlightRecords} · 未记录 {sample.data.droppedRecords}{status?.state === 'CLOSED' ? ' · 已退出会话的记录' : ''}</p><section className="player-diagnostic-table" aria-label="资源解码记录"><table><thead><tr><th>资源 / 阶段</th><th>耗时</th><th>结果</th></tr></thead><tbody>{sample.data.records.map((r, i) => <tr data-decode-row key={`${r.resource.sha256}:${r.phase}:${i}`}><td><button type="button" data-action="open-resource" title={r.resource.path} onClick={() => onOpenResource(r.resource.path)}>{r.resource.path}</button><code>{r.phase}</code><code title={r.resource.sha256}>{r.resource.sha256.slice(0,16)}</code></td><td>{r.elapsedMs.toFixed(3)} ms</td><td>{r.succeeded ? '成功' : r.errorCode ?? (r.panicked ? '异常中断' : '失败')}</td></tr>)}</tbody></table></section></div> : <p>读取后显示按资源寻址的解码记录，最多 256 条。</p>}
    {owned && (status?.version !== 'native-player-diagnostic-session/3' && status?.version !== 'native-player-diagnostic-session/4' && status?.version !== 'native-player-diagnostic-session/5' && status?.version !== 'native-player-diagnostic-session/6' && status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15')) && <p>此旧版会话不提供资源驻留查询；关闭后可启动新版诊断窗口。</p>}
    {renderer && <PlayerRendererResources data={renderer} closed={status?.state === 'CLOSED'} onOpenResource={onOpenResource} />}
    {frameUploads&&<PlayerFrameUploadEvents canLocateAnimation={!!onOpenAnimationSource&&status?.version==='native-player-diagnostic-session/15'} onLocateAnimation={locateAnimationSource} data={frameUploads} closed={status?.state==='CLOSED'} busy={!!busy} canLocate={!!onOpenFrameImageResource} onLocate={locateFrameImage}/>}
    {controllerUploads&&<PlayerControllerUploadEvents data={controllerUploads} closed={status?.state==='CLOSED'} busy={!!busy} canLocate={!!onOpenControllerUploadSource} onLocate={locateControllerUpload}/> }
    {meshUploads && <PlayerMeshUploadEvents data={meshUploads} closed={status?.state==='CLOSED'} busy={!!busy} canLocate={!!onOpenMeshUploadSource} onLocate={locateMeshUpload} />}
    {staticUploads && <PlayerStaticUploadEvents data={staticUploads} closed={status?.state === 'CLOSED'} busy={!!busy} canLocate={!!onOpenStaticUploadSource} onLocate={locateStaticUpload} />}
    {uploads && <PlayerUploadEvents data={uploads} closed={status?.state === 'CLOSED'} busy={!!busy} canLocate={!!onOpenUploadSource} onLocate={locateUpload} />}
    {owned && status?.version !== 'native-player-diagnostic-session/4' && status?.version !== 'native-player-diagnostic-session/5' && status?.version !== 'native-player-diagnostic-session/6' && status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15') && <p>此旧版会话不提供 GPU 耗时查询；关闭后可启动新版诊断窗口。</p>}
    {gpu && <div data-gpu-observation className="player-diagnostic-resources">
      <strong>主渲染 Pass · {gpu.mainRenderPassMs.toFixed(6)} ms</strong>
      <p>观察 Tick {gpu.tick} · 源快照 Tick {gpu.sourceTick ?? '未知'} · 帧 {gpu.frame} · 设备代际 {gpu.deviceGeneration} · {gpu.backend}{status?.state === 'CLOSED' ? ' · 已退出会话的记录' : ''}</p>
      {gpu.format === 'native-player-gpu-observation/2' ? <><strong data-shadow-timing>{gpu.shadowRenderPass.status === 'MEASURED' ? `阴影 Pass · ${gpu.shadowRenderPass.durationMs.toFixed(6)} ms` : '本帧未执行阴影 Pass'}</strong><p>主渲染与阴影分别计时。未计入上传、计算、队列等待、呈现、合成及屏幕扫描；这不是整帧耗时或性能验收。</p></> : <p>仅本次主渲染 Pass。未计入上传、计算与阴影 Pass、队列等待、呈现、合成及屏幕扫描；这不是整帧耗时或性能验收。</p>}
      <details><summary>原始 GPU 时间戳</summary><dl><dt>起点</dt><dd>{gpu.rawStart}</dd><dt>终点</dt><dd>{gpu.rawEnd}</dd><dt>周期</dt><dd>{gpu.timestampPeriodNs} ns</dd>{gpu.format === 'native-player-gpu-observation/2' && gpu.shadowRenderPass.status === 'MEASURED' && <><dt>阴影起点</dt><dd>{gpu.shadowRenderPass.rawStart}</dd><dt>阴影终点</dt><dd>{gpu.shadowRenderPass.rawEnd}</dd></>}</dl></details>
    </div>}
    {owned && status?.version !== 'native-player-diagnostic-session/7' && status?.version !== 'native-player-diagnostic-session/8' && status?.version !== 'native-player-diagnostic-session/9' && status?.version !== 'native-player-diagnostic-session/10' && status?.version !== 'native-player-diagnostic-session/11' && status?.version !== 'native-player-diagnostic-session/12' && status?.version !== 'native-player-diagnostic-session/13' && (status?.version !== 'native-player-diagnostic-session/14' && status?.version !== 'native-player-diagnostic-session/15') && <p>此旧版会话不提供控制器计算查询；关闭后可启动新版诊断窗口。</p>}
    {controller && <PlayerControllerGpu data={controller} closed={status?.state === 'CLOSED'} onOpenResource={onOpenResource} />}
    <div className="player-diagnostic-audio"><div className="player-diagnostic-actions"><strong>诊断窗口音频</strong><button type="button" data-action="audio" disabled={!running || !!busy || status?.version === 'native-player-diagnostic-session/1'} onClick={() => void run('audio', () => guarded<{ audio: AudioDeviceReply | null }>('audio', { sessionId: status!.sessionId }, v => { setAudio(v.audio); setChoice(''); }))}>查询音频入口</button>{audio && <button type="button" data-action="inventory" disabled={!running || !!busy} onClick={() => audioRequest({ op: 'inventory' })}>刷新设备</button>}</div>
      {status?.version === 'native-player-diagnostic-session/1' && <p>旧版会话仅支持解码读取和强制停止；关闭后可启动新版诊断窗口。</p>}
      {audio === null && <p>此会话没有可控制的音频设备入口。</p>}
      {audio && <><label>输出设备<select aria-label="诊断窗口输出设备" value={choice} disabled={!running || !!busy} onChange={e => setChoice(e.target.value)}><option value="">选择设备</option>{audio.devices.map(d => <option data-audio-device key={d.id} value={d.id} disabled={!d.available}>{d.label || '未命名设备'}{d.isDefault ? '（默认）' : ''}</option>)}</select></label><button type="button" data-action="select" disabled={!running || !!busy || !audio.devices.some(d => d.id === choice && d.available)} onClick={() => audioRequest({ op: audio.status === 'ready' ? 'select' : 'recover', device: choice })}>{audio.status === 'ready' ? '使用设备' : '恢复输出'}</button><p>设备状态：{audio.status} · 清单版本 {audio.inventoryRevision}{audio.error ? ` · ${audio.error.code}` : ''}</p></>}
    </div>
  </section>;
}
