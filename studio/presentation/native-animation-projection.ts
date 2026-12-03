import type { ProjectionWorld } from '../contracts/session-projection-ports.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import type { NativeWorldChanges } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';
type Key = { object: string; component: string };
const token = (key: Key) => `${key.object}\0${key.component}`;
type Clock = NonNullable<ReturnType<ProjectionWorld['observe']>['components'][number]['component']>;
type Binding = NonNullable<ReturnType<typeof parseAnimationSceneBinding>>;
// This function only receives a fully admitted, private 1.8/1.9 binding.
function copyBinding(binding: Binding): Binding {
  return {...binding, state: {...binding.state, speed: {...binding.state.speed}}};
}
const playbackFields = ['schemaVersion', 'instanceId', 'animationId', 'clipId',
  'simulationTicksPerSecond', 'anchorTick', 'positionTick', 'playing', 'loop'] as const;

/** Static source-owned bindings; constructed once per admitted/restored world. */
export class NativeAnimationProjection {
  readonly #bindings = new Map<string, Record<string, unknown>>();
  readonly #bindingKeys = new Map<string, string>();
  readonly #world: ProjectionWorld;
  readonly #admitted = new Map<string, Binding>();
  readonly #clocks = new Map<string, Set<string>>();
  readonly #clockObjects = new Map<string, Set<string>>();
  readonly #selectedResidency: boolean;
  #admissions = 0;
  get work() { return { admittedBindings: this.#admissions }; }
  #scope: { world: ProjectionWorld; tick: number; clocks: Map<string, Clock>; bindings: Map<string, Binding> } | undefined;
  /** A synchronous derived-state pass; no observations survive its lifetime. */
  withSharedClocks<T>(world: ProjectionWorld, read: () => T): T {
    const previous = this.#scope;
    this.#scope = { world, tick: world.tick, clocks: new Map(), bindings: new Map() };
    try { return read(); }
    finally { this.#scope = previous; }
  }
  constructor(world: ProjectionWorld, selectedResidency = false) {
    this.#world = world;
    this.#selectedResidency = selectedResidency;
    this.withSharedClocks(world, () => {
    for (const object of world.objectIds()) {
      const selected = world
        .componentTypes(object)
        .filter((c) => c.type === 'render:animation');
      if (selected.length > 1) this.#fail();
      if (!selected.length) continue;
      const component = world.observe([selected[0]!.key]).components[0]!
        .component;
      if (
        !component ||
        component.enabled === false ||
        !component.value ||
        typeof component.value !== 'object'
      )
        this.#fail();
      const value = component.value as Record<string, unknown>;
      const fields = [
        'clockObject',
        'clockComponent',
        'sourcePath',
        'sourceHash',
        'skinId',
      ];
      if (
        Object.keys(value).length !== fields.length ||
        fields.some((k) => typeof value[k] !== 'string') ||
        this.#bindings.size >= 4096
      )
        this.#fail();
      this.#bindings.set(object, value);
      this.#bindingKeys.set(object, JSON.stringify(fields.map(field => value[field])));
      for (const [index, key] of [
        [
          this.#clocks,
          token({
            object: value.clockObject as string,
            component: value.clockComponent as string,
          }),
        ],
        [this.#clockObjects, value.clockObject as string],
      ] as const) {
        const set = index.get(key) ?? new Set<string>();
        set.add(object);
        index.set(key, set);
      }
      this.binding(object, world);
    }
    });
  }
  #fail(): never {
    throw new ProjectError(
      'NATIVE_ANIMATION_PROJECTION_INVALID',
      'Static skin or clock binding is unavailable.',
    );
  }
  affected(changes: NativeWorldChanges): Set<string> {
    const objects = new Set<string>();
    for (const entry of changes.components)
      for (const id of this.#clocks.get(token(entry.key)) ?? [])
        objects.add(id);
    for (const object of changes.objects)
      for (const id of this.#clockObjects.get(object) ?? []) objects.add(id);
    return objects;
  }
  binding(object: string, world: ProjectionWorld) {
    const b = this.#bindings.get(object);
    if (!b) return undefined;
    const key = { object: b.clockObject as string, component: b.clockComponent as string }, id = token(key);
    const scope = this.#scope?.world === world && this.#scope.tick === world.tick ? this.#scope : undefined;
    const bindingKey = this.#bindingKeys.get(object)!;
    const admitted = scope?.bindings.get(bindingKey);
    if (admitted) return copyBinding(admitted);
    const clock = scope?.clocks.get(id) ?? world.observe([key]).components[0]!.component;
    if (
      !clock ||
      clock.enabled === false ||
      clock.component_type !== 'animation:clock'
    )
      this.#fail();
    const c = clock.value as Record<string, unknown>;
    const state = {
        schemaVersion: c.schemaVersion,
        instanceId: c.instanceId,
        animationId: c.animationId,
        clipId: c.clipId,
        simulationTicksPerSecond: c.simulationTicksPerSecond,
        anchorTick: c.anchorTick,
        positionTick: c.positionTick,
        speed: { numerator: c.speedNumerator, denominator: c.speedDenominator },
        playing: c.playing,
        loop: c.loop,
      };
    // Read the current clock before considering reuse. Compare every admitted
    // playback scalar, including signed zero; Tick identity alone is no proof.
    const previous = scope && world === this.#world ? this.#admitted.get(bindingKey) : undefined;
    const same = previous && playbackFields.every(field => Object.is(previous.state[field], state[field])) &&
      Object.is(previous.state.speed.numerator, state.speed.numerator) &&
      Object.is(previous.state.speed.denominator, state.speed.denominator);
    const binding = same ? previous : parseAnimationSceneBinding({
      schemaVersion: this.#selectedResidency ? '1.9.0' : '1.8.0',
      descriptorPath: null,
      sourcePath: b.sourcePath,
      sourceHash: b.sourceHash,
      skinId: b.skinId,
      state,
    })!;
    if (!same) this.#admissions++;
    // Only a successful full binding admission can seed another part's read.
    // The private observation is never returned to a binding consumer.
    if (scope && !scope.clocks.has(id)) {
      const state = binding.state;
      scope.clocks.set(id, { component_type: 'animation:clock', value: {
        schemaVersion: state.schemaVersion, instanceId: state.instanceId,
        animationId: state.animationId, clipId: state.clipId,
        simulationTicksPerSecond: state.simulationTicksPerSecond,
        anchorTick: state.anchorTick, positionTick: state.positionTick,
        speedNumerator: state.speed.numerator, speedDenominator: state.speed.denominator,
        playing: state.playing, loop: state.loop,
      } });
    }
    if (scope) {
      // Never expose the cache seed. Equal clocks alone cannot prove that a
      // different material part's source/hash/skin has passed full admission.
      scope.bindings.set(bindingKey, binding);
      if (world === this.#world) this.#admitted.set(bindingKey, binding);
      return copyBinding(binding);
    }
    return binding;
  }
}
