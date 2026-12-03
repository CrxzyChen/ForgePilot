import type { Key } from '../contracts/compiled-project.ts';
import type {NativeAudioSourceV3,NativeAudioSourceV4} from '../contracts/native-audio-v3.ts';
import {validNativeAudioRoutingBus,validNativeAudioStereoListener,validateAudioRouting} from './native-audio-v3.ts';
import type {
  NativeAudioSourceV2,
  NativeAudioPayloadV2,
  NativeAudioVoiceRowV2,
  NativeAudioBusRowV2,
  NativeAudioListenerRowV2,
  NativeAudioEmitterRowV2,
} from '../contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';

export function rejectAudioV2(field: string): never {
  throw new ProjectError(
    'NATIVE_AUDIO_DELIVERY_INVALID',
    'Invalid audio2 delivery: ' + field,
  );
}
export function audioRecordV2(
  value: unknown,
  fields: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    rejectAudioV2('record');
  if (Reflect.ownKeys(value).length !== fields.length)
    rejectAudioV2('fields');
  for (const name of fields) {
    const d = Object.getOwnPropertyDescriptor(value, name);
    if (!d || !d.enumerable || !Object.hasOwn(d, 'value'))
      rejectAudioV2('data field ' + name);
  }
  return value as Record<string, unknown>;
}
export function audioArrayV2(value: unknown, limit: number): unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length > limit
  )
    rejectAudioV2('array capacity');
  if (Reflect.ownKeys(value).length !== value.length + 1)
    rejectAudioV2('array fields');
  for (let i = 0; i < value.length; i++) {
    const d = Object.getOwnPropertyDescriptor(value, i);
    if (!d?.enumerable || !Object.hasOwn(d, 'value'))
      rejectAudioV2('array element');
  }
  return value;
}
const id = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= 256 &&
  /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const hash = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
export const audioIntegerV2 = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const gain = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
export const audioKeyTokenV2 = (k: Key) => `${k.object}\0${k.component}`;
export function audioKeyV2(v: unknown): Key {
  const k = audioRecordV2(v, ['object', 'component']);
  if (!id(k.object) || !id(k.component)) rejectAudioV2('component key');
  return { object: k.object, component: k.component };
}
export function freezeAudioV2<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeAudioV2(child);
    Object.freeze(value);
  }
  return value;
}
function position(value: unknown) {
  const p = audioRecordV2(value, ['x', 'y', 'z']);
  for (const axis of ['x', 'y', 'z'])
    if (
      typeof p[axis] !== 'number' ||
      !Number.isFinite(p[axis]) ||
      Math.abs(p[axis] as number) > 1e9
    )
      rejectAudioV2('world position');
  return { x: p.x as number, y: p.y as number, z: p.z as number };
}
type Binding = { id: string; key: Key };
function binding(value: unknown): Binding {
  const b = audioRecordV2(value, ['id', 'key']);
  if (!id(b.id)) rejectAudioV2('binding ID');
  return { id: b.id, key: audioKeyV2(b.key) };
}
export type AudioIndexV2 = {
  graph?: boolean;
  clips: ReadonlyMap<string, NativeAudioSourceV2['clips'][number]>;
  voices: ReadonlyMap<string, NativeAudioSourceV2['voices'][number]>;
  buses: ReadonlyMap<string, Binding>;
  listener: Key | null;
  emitters: ReadonlyMap<string, Key>;
};
export function copyAudioSourceV2(value: unknown): NativeAudioSourceV2 | NativeAudioSourceV3 | NativeAudioSourceV4 | null {
  if (value === null) return null;
  const s = audioRecordV2(value, [
    'version',
    'clips',
    'buses',
    'listener',
    'voices',
  ]);
  if (s.version !== 'native-audio-controls/2' && (s.version !== 'native-audio-controls/3' && s.version !== 'native-audio-controls/4')) rejectAudioV2('source version');
  const clips = audioArrayV2(s.clips, 1024).map((raw) => {
    const c = audioRecordV2(raw, [
      'id',
      'sha256',
      'sample_rate',
      'channels',
      'frames',
      'decodedBytes',
    ]);
    if (
      !id(c.id) ||
      !hash(c.sha256) ||
      !audioIntegerV2(c.sample_rate) ||
      c.sample_rate < 8000 ||
      c.sample_rate > 192000 ||
      (c.channels !== 1 && c.channels !== 2) ||
      !audioIntegerV2(c.frames) ||
      c.frames < 1 ||
      c.frames > c.sample_rate * 601 ||
      !audioIntegerV2(c.decodedBytes) ||
      c.decodedBytes !== c.frames * c.channels * 4 ||
      c.decodedBytes > 67108864
    )
      rejectAudioV2('clip metadata');
    return {
      id: c.id,
      sha256: c.sha256,
      sample_rate: c.sample_rate,
      channels: c.channels,
      frames: c.frames,
      decodedBytes: c.decodedBytes,
    };
  });
  const buses = audioArrayV2(s.buses, 32).map(binding);
  const voices = audioArrayV2(s.voices, 128).map((raw) => {
    const v = audioRecordV2(raw, ['id', 'key', 'emitter']);
    if (!id(v.id)) rejectAudioV2('voice ID');
    return {
      id: v.id,
      key: audioKeyV2(v.key),
      emitter: v.emitter === null ? null : audioKeyV2(v.emitter),
    };
  });
  if (!clips.length || !buses.length || !voices.length)
    rejectAudioV2('empty selection');
  const source: NativeAudioSourceV2 | NativeAudioSourceV3 | NativeAudioSourceV4 = {
    version: s.version,
    clips,
    buses,
    listener: audioKeyV2(s.listener),
    voices,
  };
  const kinds = new Map<string, string>();
  const add = (key: Key, kind: string, shared = false) => {
    const token = audioKeyTokenV2(key),
      previous = kinds.get(token);
    if (previous && !(shared && previous === kind))
      rejectAudioV2('duplicate/cross-kind binding');
    kinds.set(token, kind);
  };
  add(source.listener, 'listener');
  for (const b of buses) add(b.key, 'bus');
  for (const v of voices) {
    add(v.key, 'voice');
    if (v.emitter) add(v.emitter, 'emitter', true);
  }
  if (
    new Set(buses.map((b) => b.id)).size !== buses.length ||
    buses.filter((b) => b.id === 'bus:master').length !== 1 ||
    new Set(voices.map((v) => v.id)).size !== voices.length ||
    new Set(clips.map((c) => c.id)).size !== clips.length
  )
    rejectAudioV2('duplicate/source identity');
  let total = 0;
  const content = new Map<string, string>();
  for (const c of clips) {
    const metadata = `${c.sample_rate}/${c.channels}/${c.frames}/${c.decodedBytes}`;
    if (content.has(c.sha256)) {
      if (content.get(c.sha256) !== metadata)
        rejectAudioV2('hash metadata conflict');
    } else {
      content.set(c.sha256, metadata);
      total += c.decodedBytes;
    }
    if (total > 268435456) rejectAudioV2('decoded content budget');
  }
  return freezeAudioV2(source);
}
export function indexAudioV2(source: NativeAudioSourceV2 | NativeAudioSourceV3 | NativeAudioSourceV4 | null): AudioIndexV2 {
  return {
    ...((source?.version==='native-audio-controls/3' || source?.version === 'native-audio-controls/4')?{graph:true}:{}),
    clips: new Map(source?.clips.map((c) => [c.id, c])),
    voices: new Map(source?.voices.map((v) => [v.id, v])),
    buses: new Map(source?.buses.map((b) => [b.id, b])),
    listener: source?.listener ?? null,
    emitters: new Map(
      source?.voices.flatMap((v) =>
        v.emitter ? [[audioKeyTokenV2(v.emitter), v.emitter] as const] : [],
      ),
    ),
  };
}
function resource(value: unknown): RuntimeAssetReference {
  if (!value || typeof value !== 'object') rejectAudioV2('resource');
  const fields = ['id', 'kind', 'sourceHash', 'projectPath'];
  for (const name of ['derivedHash', 'variant'])
    if (Object.hasOwn(value, name)) fields.push(name);
  const r = audioRecordV2(value, fields);
  if (
    !id(r.id) ||
    r.kind !== 'audio' ||
    !hash(r.sourceHash) ||
    (Object.hasOwn(r, 'derivedHash') && !hash(r.derivedHash)) ||
    typeof r.projectPath !== 'string' ||
    r.projectPath.length > 1024 ||
    !/\.wav$/iu.test(r.projectPath) ||
    /[\\:\p{Cc}]/u.test(r.projectPath) ||
    r.projectPath.split('/').some((p) => !p || p === '.' || p === '..') ||
    (Object.hasOwn(r, 'variant') &&
      (typeof r.variant !== 'string' || r.variant.length > 256))
  )
    rejectAudioV2('audio resource');
  return {
    id: r.id as RuntimeAssetReference['id'],
    kind: 'audio',
    sourceHash: r.sourceHash,
    projectPath: r.projectPath,
    ...(Object.hasOwn(r, 'derivedHash')
      ? { derivedHash: r.derivedHash as string }
      : {}),
    ...(Object.hasOwn(r, 'variant') ? { variant: r.variant as string } : {}),
  };
}
function row(value: unknown, key: boolean) {
  const r = audioRecordV2(value, [key ? 'key' : 'id', 'active', 'state']);
  if (typeof r.active !== 'boolean' || (r.state === null && r.active))
    rejectAudioV2('row activation');
  return r;
}
export function copyAudioVoiceRowV2(
  value: unknown,
  index: AudioIndexV2,
  tick: number,
): NativeAudioVoiceRowV2 {
  const r = row(value, false);
  if (!id(r.id) || !index.voices.has(r.id)) rejectAudioV2('voice membership');
  if (r.state === null)
    return freezeAudioV2({ id: r.id, active: false, state: null });
  const s = audioRecordV2(r.state, [
    'schemaVersion',
    'voiceId',
    'clipId',
    'busId',
    'anchorTick',
    'positionUnits',
    'playSequence',
    'playing',
    'loop',
    'volume',
  ]);
  const clip =
    typeof s.clipId === 'string' ? index.clips.get(s.clipId) : undefined;
  if (
    s.schemaVersion !== 'native-audio-voice/1' ||
    s.voiceId !== r.id ||
    !clip ||
    typeof s.busId !== 'string' ||
    !index.buses.has(s.busId) ||
    !audioIntegerV2(tick) ||
    !audioIntegerV2(s.anchorTick) ||
    s.anchorTick > tick ||
    !audioIntegerV2(s.positionUnits) ||
    s.positionUnits > clip.frames * 60 ||
    !audioIntegerV2(s.playSequence) ||
    typeof s.playing !== 'boolean' ||
    typeof s.loop !== 'boolean' ||
    !gain(s.volume)
  )
    rejectAudioV2('voice state');
  return freezeAudioV2({
    id: r.id,
    active: r.active as boolean,
    state: {
      schemaVersion: 'native-audio-voice/1',
      voiceId: r.id,
      clipId: clip.id,
      busId: s.busId,
      anchorTick: s.anchorTick,
      positionUnits: s.positionUnits,
      playSequence: s.playSequence,
      playing: s.playing,
      loop: s.loop,
      volume: s.volume,
    },
  });
}
export function copyAudioBusRowV2(
  value: unknown,
  index: AudioIndexV2,
): NativeAudioBusRowV2 {
  const r = row(value, false);
  if (!id(r.id) || !index.buses.has(r.id)) rejectAudioV2('bus membership');
  if (r.state === null)
    return freezeAudioV2({ id: r.id, active: false, state: null });
  if(index.graph){
    const state=audioRecordV2(r.state,['schemaVersion','busId','volume','muted','solo','bypass','send','sendGain','filterEnabled','cutoffHz']);
    if(!validNativeAudioRoutingBus(state)||state.busId!==r.id)rejectAudioV2('routing bus state');
    return freezeAudioV2({id:r.id,active:r.active as boolean,state:{...state}});
  }
  const s = audioRecordV2(r.state, [
    'schemaVersion',
    'busId',
    'volume',
    'muted',
  ]);
  if (
    s.schemaVersion !== 'native-audio-bus/1' ||
    s.busId !== r.id ||
    !gain(s.volume) ||
    typeof s.muted !== 'boolean'
  )
    rejectAudioV2('bus state');
  return freezeAudioV2({
    id: r.id,
    active: r.active as boolean,
    state: {
      schemaVersion: 'native-audio-bus/1',
      busId: r.id,
      volume: s.volume,
      muted: s.muted,
    },
  });
}
export function copyAudioListenerRowV2(
  value: unknown,
  index: AudioIndexV2,
): NativeAudioListenerRowV2 {
  const r = row(value, true),
    key = audioKeyV2(r.key);
  if (
    !index.listener ||
    audioKeyTokenV2(key) !== audioKeyTokenV2(index.listener)
  )
    rejectAudioV2('listener membership');
  if (r.state === null)
    return freezeAudioV2({ key, active: false, state: null });
  if(index.graph){
    const s=audioRecordV2(r.state,['schemaVersion','position','right','spatialModel']);
    const state={...s,position:position(s.position),right:position(s.right)};
    if(!validNativeAudioStereoListener(state))rejectAudioV2('stereo listener state');
    return freezeAudioV2({key,active:r.active as boolean,state});
  }
  const s = audioRecordV2(r.state, ['schemaVersion', 'position']);
  if (s.schemaVersion !== 'native-audio-listener/1')
    rejectAudioV2('listener state');
  return freezeAudioV2({
    key,
    active: r.active as boolean,
    state: {
      schemaVersion: 'native-audio-listener/1',
      position: position(s.position),
    },
  });
}
export function copyAudioEmitterRowV2(
  value: unknown,
  index: AudioIndexV2,
): NativeAudioEmitterRowV2 {
  const r = row(value, true),
    key = audioKeyV2(r.key);
  if (!index.emitters.has(audioKeyTokenV2(key)))
    rejectAudioV2('emitter membership');
  if (r.state === null)
    return freezeAudioV2({ key, active: false, state: null });
  const s = audioRecordV2(r.state, [
    'schemaVersion',
    'position',
    'referenceDistance',
    'maximumDistance',
  ]);
  if (
    s.schemaVersion !== 'native-audio-emitter/1' ||
    typeof s.referenceDistance !== 'number' ||
    typeof s.maximumDistance !== 'number' ||
    !Number.isFinite(s.referenceDistance) ||
    !Number.isFinite(s.maximumDistance) ||
    s.referenceDistance <= 0 ||
    s.maximumDistance <= s.referenceDistance ||
    s.maximumDistance > 1e9
  )
    rejectAudioV2('emitter state');
  return freezeAudioV2({
    key,
    active: r.active as boolean,
    state: {
      schemaVersion: 'native-audio-emitter/1',
      position: position(s.position),
      referenceDistance: s.referenceDistance,
      maximumDistance: s.maximumDistance,
    },
  });
}
export function copyAudioRowsV2<T>(
  value: unknown,
  limit: number,
  copy: (v: unknown) => T,
  key: (v: T) => string,
): T[] {
  const rows = audioArrayV2(value, limit).map(copy),
    ids = new Set(rows.map(key));
  if (ids.size !== rows.length) rejectAudioV2('duplicate row');
  return rows;
}
export function copyAudioPayloadV2(
  value: unknown,
  tick: number,
): NativeAudioPayloadV2 {
  const p = audioRecordV2(value, [
    'version',
    'source',
    'resources',
    'voices',
    'buses',
    'listener',
    'emitters',
  ]);
  if (p.version !== 'native-audio-payload/2' || !audioIntegerV2(tick))
    rejectAudioV2('payload version/Tick');
  const source = copyAudioSourceV2(p.source),
    index = indexAudioV2(source),
    resources = audioArrayV2(p.resources, 1024).map(resource);
  const ids = new Set(resources.map((r) => r.id));
  if (ids.size !== resources.length) rejectAudioV2('duplicate resources');
  if (
    source &&
    (resources.length !== source.clips.length ||
      resources.some(
        (r) =>
          index.clips.get(r.id)?.sha256 !== (r.derivedHash ?? r.sourceHash),
      ))
  )
    rejectAudioV2('clip/resource hash closure');
  const paths = new Map<string, string>();
  for (const r of resources) {
    const h = r.derivedHash ?? r.sourceHash;
    if (paths.has(r.projectPath) && paths.get(r.projectPath) !== h)
      rejectAudioV2('resource path hash conflict');
    paths.set(r.projectPath, h);
  }
  const voices = copyAudioRowsV2(
    p.voices,
    128,
    (v) => copyAudioVoiceRowV2(v, index, tick),
    (v) => v.id,
  );
  const buses = copyAudioRowsV2(
    p.buses,
    32,
    (v) => copyAudioBusRowV2(v, index),
    (v) => v.id,
  );
  const emitters = copyAudioRowsV2(
    p.emitters,
    128,
    (v) => copyAudioEmitterRowV2(v, index),
    (v) => audioKeyTokenV2(v.key),
  );
  const listener =
    p.listener === null ? null : copyAudioListenerRowV2(p.listener, index);
  if (
    voices.length !== index.voices.size ||
    buses.length !== index.buses.size ||
    emitters.length !== index.emitters.size ||
    !!listener !== !!source
  )
    rejectAudioV2('incomplete bound rows');
  if(index.graph)validateSelectedAudioRoutes(buses);
  return freezeAudioV2({
    version: 'native-audio-payload/2',
    source,
    resources,
    voices,
    buses,
    listener,
    emitters,
  });
}

export function validateSelectedAudioRoutes(buses:readonly NativeAudioBusRowV2[]){
  validateAudioRouting(buses.map(row=>{
    if(row.state!==null){if(!validNativeAudioRoutingBus(row.state))rejectAudioV2('routing version');return row.state;}
    return {schemaVersion:'native-audio-bus/2',busId:row.id,volume:0,muted:true,solo:false,bypass:true,send:row.id==='bus:master'?'':'bus:master',sendGain:1,filterEnabled:false,cutoffHz:20000};
  }));
}
