import { isDeepStrictEqual } from 'node:util';
import type { Key } from '../contracts/compiled-project.ts';
import type {
  NativeAudioPayloadV2,
  NativeAudioSourceV2,
} from '../contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import type { NativeWorldChanges } from '../contracts/session-data.ts';
import type { ProjectionWorld } from '../contracts/session-projection-ports.ts';
import {
  audioKeyTokenV2,
  copyAudioSourceV2,
  indexAudioV2,
  copyAudioPayloadV2,
  copyAudioVoiceRowV2,
  copyAudioBusRowV2,
  copyAudioListenerRowV2,
  copyAudioEmitterRowV2,
  freezeAudioV2,
  rejectAudioV2,
  validateSelectedAudioRoutes,
} from '../resource-validation/native-audio-delivery-v2.ts';

type Kind = 'voices' | 'buses' | 'listener' | 'emitters';
type Binding = { kind: Kind; key: Key; id?: string };
type Row =
  | NativeAudioPayloadV2['voices'][number]
  | NativeAudioPayloadV2['buses'][number]
  | NonNullable<NativeAudioPayloadV2['listener']>
  | NativeAudioPayloadV2['emitters'][number];
const componentTypes: Record<Kind, string> = {
  voices: 'audio:voice',
  buses: 'audio:bus',
  listener: 'audio:listener',
  emitters: 'audio:emitter',
};

/** Derived committed intent only. No device, decode, or authoritative state mutation. */
export class NativeAudioProjectionV2 {
  readonly #source;
  readonly #index;
  readonly #bindings = new Map<string, Binding>();
  readonly #objects = new Map<string, Set<string>>();
  readonly #rows = new Map<string, Row>();
  readonly #work = { voices: 0, buses: 0, listener: 0, emitters: 0 };
  #payload: NativeAudioPayloadV2;

  constructor(
    world: ProjectionWorld,
    source: NativeAudioSourceV2 | import('../contracts/native-audio-v3.ts').NativeAudioSourceV3 | import('../contracts/native-audio-v3.ts').NativeAudioSourceV4 | null,
    resources: readonly RuntimeAssetReference[] = [],
  ) {
    this.#source = copyAudioSourceV2(source);
    this.#index = indexAudioV2(this.#source);
    const add = (binding: Binding) => {
      const token = audioKeyTokenV2(binding.key);
      this.#bindings.set(token, binding);
      const members =
        this.#objects.get(binding.key.object) ?? new Set<string>();
      members.add(token);
      this.#objects.set(binding.key.object, members);
      this.#rows.set(token, this.#row(world, binding));
    };
    for (const b of this.#source?.voices ?? []) add({ ...b, kind: 'voices' });
    for (const b of this.#source?.buses ?? []) add({ ...b, kind: 'buses' });
    if (this.#source) add({ key: this.#source.listener, kind: 'listener' });
    for (const key of this.#index.emitters.values())
      add({ key, kind: 'emitters' });
    this.#payload = copyAudioPayloadV2(
      {
        version: 'native-audio-payload/2',
        source: this.#source,
        resources: resources.filter((r) => r.kind === 'audio'),
        voices: this.#group('voices'),
        buses: this.#group('buses'),
        listener: this.#source
          ? this.#rows.get(audioKeyTokenV2(this.#source.listener))
          : null,
        emitters: this.#group('emitters'),
      },
      world.tick,
    );
    // Keep the same validated row objects in the incremental index and payload.
    for (const [token, binding] of this.#bindings) {
      const row =
        binding.kind === 'listener'
          ? this.#payload.listener!
          : this.#payload[binding.kind].find((r) =>
              'id' in r
                ? r.id === binding.id
                : audioKeyTokenV2(r.key) === token,
            )!;
      this.#rows.set(token, row);
    }
  }
  get payload() {
    return this.#payload;
  }
  get work() {
    return { ...this.#work };
  }
  recreate(world: ProjectionWorld) {
    return new NativeAudioProjectionV2(
      world,
      this.#source,
      this.#payload.resources,
    );
  }

  update(world: ProjectionWorld, changes: NativeWorldChanges) {
    const dirty = new Set<string>();
    for (const { key } of changes.components) {
      const token = audioKeyTokenV2(key);
      if (this.#bindings.has(token)) dirty.add(token);
    }
    for (const object of [...changes.objects, ...(changes.objectStates ?? [])])
      for (const token of this.#objects.get(object) ?? []) dirty.add(token);
    const staged = new Map<string, Row>(),
      kinds = new Set<Kind>();
    for (const token of dirty) {
      const binding = this.#bindings.get(token)!,
        next = this.#row(world, binding);
      if (!isDeepStrictEqual(next, this.#rows.get(token))) {
        staged.set(token, next);
        kinds.add(binding.kind);
      }
    }
    // Validate the entire dirty set before replacing any published row.
    if (!staged.size) return;
    if(this.#index.graph && kinds.has('buses'))validateSelectedAudioRoutes([...this.#bindings].filter(([,b])=>b.kind==='buses').map(([token])=>(staged.get(token)??this.#rows.get(token)!) as NativeAudioPayloadV2['buses'][number]));
    for (const [token, row] of staged) this.#rows.set(token, row);
    this.#payload = freezeAudioV2({
      ...this.#payload,
      ...(kinds.has('voices')
        ? { voices: this.#group('voices') as NativeAudioPayloadV2['voices'] }
        : {}),
      ...(kinds.has('buses')
        ? { buses: this.#group('buses') as NativeAudioPayloadV2['buses'] }
        : {}),
      ...(kinds.has('listener')
        ? {
            listener: this.#rows.get(
              audioKeyTokenV2(this.#source!.listener),
            ) as NativeAudioPayloadV2['listener'],
          }
        : {}),
      ...(kinds.has('emitters')
        ? {
            emitters: this.#group(
              'emitters',
            ) as NativeAudioPayloadV2['emitters'],
          }
        : {}),
    });
  }
  #group(kind: Kind) {
    return [...this.#bindings]
      .filter(([, b]) => b.kind === kind)
      .map(([token]) => this.#rows.get(token)!);
  }
  #row(world: ProjectionWorld, binding: Binding): Row {
    this.#work[binding.kind]++;
    const observed = world.observe([binding.key]).components[0];
    if (!observed) rejectAudioV2('missing addressed observation');
    const component = observed.component;
    if (component && component.component_type !== componentTypes[binding.kind])
      rejectAudioV2('bound component type');
    const enabled =
      world.objectPresentation(binding.key.object)?.metadata.effective
        .enabled ?? !world.hasObjectState;
    const row = {
      ...(binding.id ? { id: binding.id } : { key: binding.key }),
      active:
        observed.objectExists &&
        !!component &&
        component.enabled !== false &&
        enabled,
      state: component?.value ?? null,
    };
    switch (binding.kind) {
      case 'voices':
        return copyAudioVoiceRowV2(row, this.#index, world.tick);
      case 'buses':
        return copyAudioBusRowV2(row, this.#index);
      case 'listener':
        return copyAudioListenerRowV2(row, this.#index);
      case 'emitters':
        return copyAudioEmitterRowV2(row, this.#index);
    }
  }
}
