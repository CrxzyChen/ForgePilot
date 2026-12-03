import type { EffectSource } from '../contracts/effect-source.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { NativeAudioBindingsV2 } from '../contracts/native-audio-v2.ts';
import { parseEffectSource } from '../resource-validation/effect-source.ts';
import { prepareEffect, type EffectBindings } from '../../sdk/game-sdk/recipes/composite-effect.ts';
import { digest, fail, hash, json, semantic } from '../asset-library/files.ts';

export type EffectApplicationSelection = {
  instanceId: string;
  /** Every cue has an explicit authored capacity; no implicit global slot pool. */
  slots: Record<string, number>;
  busId: string | null;
};

/** One shared assembly for project apply and native preview. It creates no
 * runtime, trigger, clock, file or resource; the caller reviews the returned data. */
export function assembleEffectApplication(sourceValue: EffectSource, sourceHash: string, selection: EffectApplicationSelection) {
  const source = parseEffectSource(JSON.stringify(sourceValue));
  digest(sourceHash);
  if (!selection || Object.keys(selection).sort().join('|') !== 'busId|instanceId|slots') fail('效果应用选择字段无效。');
  semantic(selection.instanceId);
  if (selection.instanceId.length > 100 || !selection.slots || typeof selection.slots !== 'object' || Array.isArray(selection.slots))
    fail('效果实例身份或槽位声明无效。');
  if (source.audio.length) semantic(selection.busId);
  else if (selection.busId !== null) fail('无声音效果不应绑定音频总线。');
  const cues = [...source.layers, ...source.audio, ...source.lights];
  if (Object.keys(selection.slots).length !== cues.length ||
      cues.some(c => !Object.hasOwn(selection.slots, c.id) || !Number.isSafeInteger(selection.slots[c.id]) || selection.slots[c.id] < 1 || selection.slots[c.id] > 16))
    fail('每个效果 cue 必须明确分配有界槽位，不能包含额外 cue。');
  const capacity = (items: { id: string }[]) => items.reduce((n, cue) => n + selection.slots[cue.id], 0);
  if (capacity(source.layers) > 16 || capacity(source.audio) > 16 || capacity(source.lights) > 4 ||
      source.layers.reduce((n, cue) => n + selection.slots[cue.id] * cue.burst.count * cue.burst.maxBursts, 0) > 256)
    fail('效果实例超过原粒子、声音或点光槽预算。');
  const binding: EffectBindings = { version: 'effect-bindings/1', bindingHash: '', bursts: [], voices: [], lights: [] };
  const objects: SceneObjectDocument[] = [], writable: { object: string; component: string }[] = [];
  const voices: NativeAudioBindingsV2['voices'] = [];
  const zero = () => ({ x: 0, y: 0, z: 0 });
  const one = () => ({ x: 1, y: 1, z: 1 });
  const create = (cue: { id: string }, slot: number) => {
    const id = selection.instanceId + '/' + hash(cue.id).slice(0, 12) + '/' + slot;
    const object: SceneObjectDocument = { id, name: source.name + ' · ' + cue.id + ' #' + (slot + 1), enabled: true, visible: true,
      locked: false, parentId: null, order: objects.length, components: [] };
    objects.push(object);
    const component = (part: string, type: string, data: Record<string, unknown>, canWrite = true) => {
      const key = id + '/' + part; semantic(key);
      object.components.push({ id: key, type, enabled: true, data });
      if (canWrite) writable.push({ object: id, component: key });
      return key;
    };
    return { id, component };
  };
  for (const cue of source.layers) for (let slot = 0; slot < selection.slots[cue.id]; slot++) {
    const { id, component } = create(cue, slot);
    const transform = component('transform', 'core:transform3d', { position: zero(), rotation: structuredClone(cue.rotation), scale: structuredClone(cue.scale) });
    component('mesh', 'render:mesh3d', { primitive: 'cube', mesh: cue.meshResourceId, material: '' }, false);
    const burst = component('burst', 'render:burst3d', structuredClone(cue.burst));
    if (cue.medium) component('medium', 'render:particle-medium', structuredClone(cue.medium), false);
    binding.bursts.push({ id, cueId: cue.id, object: id, transform, burst });
  }
  for (const cue of source.audio) for (let slot = 0; slot < selection.slots[cue.id]; slot++) {
    const { id, component } = create(cue, slot), voice = id + '/voice-id';
    const emitter = component('emitter', 'audio:emitter', { schemaVersion: 'native-audio-emitter/1', position: zero(),
      referenceDistance: cue.referenceDistance, maximumDistance: cue.maximumDistance });
    const voiceComponent = component('voice', 'audio:voice', { schemaVersion: 'native-audio-voice/1', voiceId: voice,
      clipId: cue.clipResourceId, busId: selection.busId, anchorTick: 0, positionUnits: 0, playSequence: 0,
      playing: false, loop: false, volume: cue.volume });
    binding.voices.push({ id, cueId: cue.id, object: id, emitter, voice });
    voices.push({ id: voice, key: { object: id, component: voiceComponent }, emitter: { object: id, component: emitter } });
  }
  for (const cue of source.lights) for (let slot = 0; slot < selection.slots[cue.id]; slot++) {
    const { id, component } = create(cue, slot);
    const transform = component('transform', 'core:transform3d', { position: zero(), rotation: zero(), scale: one() });
    const light = component('light', 'render:point-light', { ...cue.light, intensity: 0 });
    binding.lights.push({ id, cueId: cue.id, object: id, transform, light });
  }
  // Hash the complete deterministic binding without its self hash.
  const { bindingHash: _hash, ...identity } = binding;
  binding.bindingHash = hash(json(identity));
  prepareEffect(sourceHash, source, binding);
  return { source, sourceHash, binding, objects, voices, writable,
    builtinComponents: [...new Set(objects.flatMap(o => o.components.map(c => c.type)))],
    sourceBytes: Buffer.from(JSON.stringify(source) + '\n') };
}
