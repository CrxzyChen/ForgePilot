import type { ProjectionWorld } from '../contracts/session-projection-ports.ts';
import type { NativeAudioPayload, NativeAudioRow } from '../contracts/session-data.ts';
import { isDeepStrictEqual } from 'node:util';
import type { NativeAudioSource } from '../contracts/compiled-project.ts';
import type { NativeWorldChanges } from '../contracts/session-data.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';

type Key = { object: string; component: string };
const token = (key: Key) => `${key.object}\0${key.component}`;
function immutable<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

/** Derived committed intent. No decoding, output device or per-Tick voice clock writes. */
export class NativeAudioProjection {
  readonly #source: NativeAudioSource | null;
  readonly #resources: RuntimeAssetReference[];
  readonly #bindings = new Map<string, { id: string; key: Key }>();
  readonly #objects = new Map<string, Set<string>>();
  readonly #rows = new Map<string, NativeAudioRow>();
  #payload: NativeAudioPayload;
  #converted = 0;

  constructor(
    world: ProjectionWorld,
    source?: NativeAudioSource,
    resources: readonly RuntimeAssetReference[] = [],
  ) {
    this.#source = immutable(structuredClone(source ?? null));
    this.#resources = immutable(
      structuredClone(
        resources.filter((resource) => resource.kind === 'audio'),
      ),
    );
    for (const binding of this.#source?.voices ?? []) {
      const key = token(binding.key);
      this.#bindings.set(key, binding);
      const members =
        this.#objects.get(binding.key.object) ?? new Set<string>();
      members.add(key);
      this.#objects.set(binding.key.object, members);
      this.#rows.set(key, this.#row(world, binding));
    }
    this.#payload = this.#snapshot();
  }

  recreate(world: ProjectionWorld) {
    return new NativeAudioProjection(
      world,
      this.#source ?? undefined,
      this.#resources,
    );
  }
  get payload() {
    return this.#payload;
  }
  get work() {
    return { convertedVoices: this.#converted };
  }

  update(world: ProjectionWorld, changes: NativeWorldChanges) {
    const dirty = new Set<string>();
    for (const { key } of changes.components) {
      const address = token(key);
      if (this.#bindings.has(address)) dirty.add(address);
    }
    for (const object of [...changes.objects, ...(changes.objectStates ?? [])])
      for (const address of this.#objects.get(object) ?? []) dirty.add(address);
    let changed = false;
    for (const address of dirty) {
      const next = this.#row(world, this.#bindings.get(address)!);
      const before = this.#rows.get(address)!;
      // A transform/visibility edit may mark the object but does not affect sound.
      if (
        next.active === before.active &&
        isDeepStrictEqual(next.state, before.state)
      )
        continue;
      this.#rows.set(address, next);
      changed = true;
    }
    if (changed) this.#payload = this.#snapshot();
  }
  #row(
    world: ProjectionWorld,
    binding: { id: string; key: Key },
  ): NativeAudioRow {
    this.#converted++;
    const component = world.observe([binding.key]).components[0]!.component;
    if (component && component.component_type !== 'audio:voice')
      throw new ProjectError(
        'NATIVE_AUDIO_PROJECTION_INVALID',
        'Audio binding changed component type.',
      );
    const enabled =
      world.objectPresentation(binding.key.object)?.metadata.effective
        .enabled ?? !world.hasObjectState;
    return immutable({
      id: binding.id,
      active: !!component && component.enabled !== false && enabled,
      state: component?.value ?? null,
    });
  }
  #snapshot(): NativeAudioPayload {
    return immutable({
      source: this.#source,
      resources: this.#resources,
      voices: [...this.#rows.values()],
    });
  }
}
