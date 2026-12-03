import { utf8ByteLength, decodeUtf8Fatal } from './utf8.ts';
import {validatePlayerFrameUploadSnapshot,validatePlayerFrameUploadSnapshotV2,type PlayerFrameUploadObservation} from './native-player-frame-uploads.ts';
import {validatePlayerControllerUploadSnapshot,validatePlayerControllerUploadSnapshotV2,type PlayerControllerUploadObservation} from './native-player-controller-uploads.ts';
import { validatePlayerMeshUploadSnapshot, type PlayerMeshUploadSnapshot } from './native-player-mesh-uploads.ts';
import { validatePlayerStaticUploadSnapshot, type PlayerStaticUploadSnapshot } from './native-player-static-uploads.ts';
import { validatePlayerUploadSnapshot, type PlayerUploadSnapshot } from './native-player-uploads.ts';
import { validatePlayerControllerGpuSnapshot, type PlayerControllerGpuSnapshot } from './native-player-controller-gpu.ts';
import { ProjectError } from './project.ts';
import { validatePlayerDecodeSnapshot, type PlayerDecodeSnapshot } from './native-player-diagnostics.ts';
import type { AudioDeviceRequest, AudioDeviceReply } from './native-audio-device.ts';
import { validatePlayerRendererSnapshot, validatePlayerRendererSnapshotV2, validatePlayerRendererSnapshotV3, type PlayerRendererObservation } from './native-player-renderer.ts';

import { validatePlayerGpuSnapshot, validatePlayerGpuSnapshotV2, type PlayerGpuObservation } from './native-player-gpu.ts';

export const PLAYER_CONTROL_PROTOCOL = 'native-player-control/1';
export type PlayerControlProtocol = typeof PLAYER_CONTROL_PROTOCOL | 'native-player-control/2' | 'native-player-control/3' | 'native-player-control/4' | 'native-player-control/5' | 'native-player-control/6' | 'native-player-control/7' | 'native-player-control/8' | 'native-player-control/9' | 'native-player-control/10' | 'native-player-control/11' | 'native-player-control/12' | 'native-player-control/13' | 'native-player-control/14';
export const PLAYER_CONTROL_MAX_FRAME = 540672;
export type PlayerCloseWitness = { teardownComplete: true; tick: number; workerReleased: true; audioReleased: true; rendererReleased: true; windowReleased: true };
type Envelope = { protocol: PlayerControlProtocol; requestId: string; owner: string; qualification: 'NOT_EVALUATED' };
export type PlayerControlReply = Envelope & (
  { status: 'ATTACHED'; data: { audio: AudioDeviceReply | null }; error: null } |
  { status: 'OBSERVED'; data: PlayerDecodeSnapshot; error: null } |
  { status: 'FRAME_UPLOADS_OBSERVED'; data: PlayerFrameUploadObservation; error: null } |
  { status: 'CONTROLLER_UPLOADS_OBSERVED'; data: PlayerControllerUploadObservation; error: null } |
  { status: 'MESH_UPLOADS_OBSERVED'; data: PlayerMeshUploadSnapshot; error: null } |
  { status: 'STATIC_UPLOADS_OBSERVED'; data: PlayerStaticUploadSnapshot; error: null } |
  { status: 'UPLOADS_OBSERVED'; data: PlayerUploadSnapshot; error: null } |
  { status: 'CONTROLLER_GPU_OBSERVED'; data: PlayerControllerGpuSnapshot; error: null } |
  { status: 'GPU_OBSERVED'; data: PlayerGpuObservation; error: null } |
  { status: 'RENDERER_OBSERVED'; data: PlayerRendererObservation; error: null } |
  { status: 'AUDIO'; data: AudioDeviceReply; error: null } |
  { status: 'CLOSED'; data: PlayerCloseWitness; error: null } |
  { status: 'FAILED' | 'REJECTED'; data: null; error: { code: string } }
);
const invalid = (): never => { throw new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid Player control response.'); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const actual = Object.keys(value);
  if (actual.length !== keys.length || actual.some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const token = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) > 0 && utf8ByteLength(v) <= 256;
const device = (v: unknown): v is string => token(v) && v.startsWith('audio-device:');
const code = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9_]{1,128}$/u.test(v);
export function validateAudioDeviceReply(value: unknown): asserts value is AudioDeviceReply {
  const v = exact(value, ['protocol','requestId','hostSession','inventoryRevision','generation','status','selected','devices','error']);
  if (v.protocol !== 'native-audio-device/1' || !token(v.requestId) || !token(v.hostSession) || !v.hostSession.startsWith('session:') ||
      !uint(v.inventoryRevision) || !uint(v.generation) || !['ready','unavailable','closed','failed'].includes(v.status as string) ||
      (v.selected !== null && !device(v.selected)) || !Array.isArray(v.devices) || v.devices.length > 64) return invalid();
  const ids = new Set<string>(); let defaults = 0;
  for (const row of v.devices) {
    const r = exact(row, ['id','label','isDefault','available']);
    if (!device(r.id) || ids.has(r.id) || typeof r.label !== 'string' || utf8ByteLength(r.label) > 256 ||
        typeof r.isDefault !== 'boolean' || typeof r.available !== 'boolean') return invalid();
    ids.add(r.id); if (r.isDefault) defaults++;
  }
  if (defaults > 1) return invalid();
  if (v.error !== null) {
    const e = exact(v.error, ['code','device','generation']);
    if (!code(e.code) || !e.code.startsWith('NATIVE_AUDIO_') || (e.device !== null && !token(e.device)) || !uint(e.generation) || e.generation !== v.generation) return invalid();
  }
}
/** Clone at admission: callers cannot change an accepted operation while awaiting attachment. */
export function admitAudioDeviceRequest(value: unknown): AudioDeviceRequest {
  const r = exact(value, ['protocol','requestId','hostSession','inventoryRevision','operation']);
  if (r.protocol !== 'native-audio-device/1' || !token(r.requestId) || !token(r.hostSession) || !uint(r.inventoryRevision)) return invalid();
  if (!r.operation || typeof r.operation !== 'object' || Array.isArray(r.operation)) return invalid();
  const op = (r.operation as { op?: unknown }).op;
  if (op === 'inventory' || op === 'close') exact(r.operation, ['op']);
  else if (op === 'select' || op === 'recover') { const o = exact(r.operation, ['op','device']); if (!token(o.device)) return invalid(); }
  else return invalid();
  if (utf8ByteLength(JSON.stringify(value)) > 4096) return invalid();
  return structuredClone(value) as AudioDeviceRequest;
}
export function decodePlayerControlFrame(frame: Uint8Array, protocol: PlayerControlProtocol = PLAYER_CONTROL_PROTOCOL): PlayerControlReply {
  if (frame.byteLength > PLAYER_CONTROL_MAX_FRAME) return invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(decodeUtf8Fatal(frame)); } catch { return invalid(); }
  const v = exact(parsed, ['protocol','requestId','owner','status','data','error','qualification']);
  if (v.protocol !== protocol || typeof v.requestId !== 'string' || !/^[A-Za-z0-9_:./-]{1,128}$/u.test(v.requestId) ||
      typeof v.owner !== 'string' || !/^session:[A-Za-z0-9_-]{1,248}$/u.test(v.owner) || v.qualification !== 'NOT_EVALUATED') return invalid();
  if (v.status === 'FAILED' || v.status === 'REJECTED') {
    const e = exact(v.error, ['code']);
    if (v.data !== null || !code(e.code) || (!e.code.startsWith('PLAYER_CONTROL_') && !(protocol !== PLAYER_CONTROL_PROTOCOL && e.code === 'STATIC_RESOURCE_GPU_BUDGET_OVERFLOW'))) return invalid();
  } else {
    if (v.error !== null) return invalid();
    if (v.status === 'ATTACHED') {
      if (v.requestId !== 'control:attached') return invalid();
      const d = exact(v.data, ['audio']); if (d.audio !== null) validateAudioDeviceReply(d.audio);
    } else if (v.status === 'OBSERVED') validatePlayerDecodeSnapshot(v.data);
    else if (v.status === 'RENDERER_OBSERVED' && (protocol === 'native-player-control/7' || (protocol === 'native-player-control/8' || (protocol === 'native-player-control/9' || (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14')))))))) validatePlayerRendererSnapshotV3(v.data);
    else if (v.status === 'RENDERER_OBSERVED' && (protocol === 'native-player-control/5' || protocol === 'native-player-control/6')) validatePlayerRendererSnapshotV2(v.data);
    else if (v.status === 'RENDERER_OBSERVED' && protocol !== PLAYER_CONTROL_PROTOCOL) validatePlayerRendererSnapshot(v.data);
    else if (v.status === 'GPU_OBSERVED' && protocol === 'native-player-control/3') validatePlayerGpuSnapshot(v.data);
    else if (v.status === 'GPU_OBSERVED' && (protocol === 'native-player-control/4' || protocol === 'native-player-control/5' || protocol === 'native-player-control/6' || (protocol === 'native-player-control/7' || (protocol === 'native-player-control/8' || (protocol === 'native-player-control/9' || (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14'))))))))) validatePlayerGpuSnapshotV2(v.data);
    else if (v.status === 'CONTROLLER_GPU_OBSERVED' && (protocol === 'native-player-control/6' || (protocol === 'native-player-control/7' || (protocol === 'native-player-control/8' || (protocol === 'native-player-control/9' || (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14'))))))))) validatePlayerControllerGpuSnapshot(v.data);
    else if(v.status==='FRAME_UPLOADS_OBSERVED'&&protocol==='native-player-control/13') validatePlayerFrameUploadSnapshot(v.data);
    else if(v.status==='FRAME_UPLOADS_OBSERVED'&&protocol==='native-player-control/14') validatePlayerFrameUploadSnapshotV2(v.data);
    else if(v.status==='CONTROLLER_UPLOADS_OBSERVED'&&(protocol==='native-player-control/12'||(protocol==='native-player-control/13'||protocol==='native-player-control/14'))) validatePlayerControllerUploadSnapshotV2(v.data);
    else if(v.status==='CONTROLLER_UPLOADS_OBSERVED'&&protocol==='native-player-control/11') validatePlayerControllerUploadSnapshot(v.data);
    else if (v.status === 'MESH_UPLOADS_OBSERVED' && (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14'))))) validatePlayerMeshUploadSnapshot(v.data);
    else if (v.status === 'STATIC_UPLOADS_OBSERVED' && (protocol === 'native-player-control/9' || (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14')))))) validatePlayerStaticUploadSnapshot(v.data);
    else if (v.status === 'UPLOADS_OBSERVED' && (protocol === 'native-player-control/8' || (protocol === 'native-player-control/9' || (protocol === 'native-player-control/10' || (protocol === 'native-player-control/11' || (protocol === 'native-player-control/12' || (protocol === 'native-player-control/13' || protocol === 'native-player-control/14'))))))) validatePlayerUploadSnapshot(v.data);
    else if (v.status === 'AUDIO') validateAudioDeviceReply(v.data);
    else if (v.status === 'CLOSED') {
      const d = exact(v.data, ['teardownComplete','tick','workerReleased','audioReleased','rendererReleased','windowReleased']);
      if (!uint(d.tick) || Object.entries(d).some(([k, val]) => k !== 'tick' && val !== true)) return invalid();
    } else return invalid();
  }
  return parsed as PlayerControlReply;
}
