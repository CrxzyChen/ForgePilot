import type { NativeWorldChanges, Key } from '../contracts/session-data.ts';
import { frozenData } from '../resource-validation/native-immutable-data.ts';
import { chargeNativeComponentValue as charge, chargePreparedNativeComponentValue } from '../resource-validation/native-component-value.ts';
import { NativeTransform3dProjection } from './native-transform3d-projection.ts';
import { ProjectError } from '../contracts/project.ts';
import { NativeObjectProjection } from './native-object-projection.ts';
type Stored = {
  enabled: boolean;
  key: Key;
  component_type: string;
  value: unknown;
  bytes: number;
};
const LIMIT = 65_536;
const transferredCheckpoint = Symbol('owned checkpoint');
const preparedDefinition = Symbol('immutable prepared definition');
const SEMANTIC_ID = /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u;
type PresentationSelection =
  | boolean
  | 'presentation-components/1'
  | 'presentation-components/2'
  | 'presentation-components/3'
  | 'presentation-components/4'
    | 'presentation-audio2-components/1';
/** Must match the explicitly selected native producer. */
function presentationType(
  type: string,
  selection: PresentationSelection,
): boolean {
  if (selection === 'presentation-audio2-components/1')
    return presentationType(type, 'presentation-components/4') || ['audio:bus','audio:listener','audio:emitter'].includes(type);
  return (
    ((selection === 'presentation-components/2' ||
      selection === 'presentation-components/3' ||
      selection === 'presentation-components/4') &&
      type === 'animation:clock') ||
    ((selection === 'presentation-components/3' ||
      selection === 'presentation-components/4') &&
      type === 'audio:voice') ||
    (selection === 'presentation-components/4' && type === 'ui:state') ||
    type.startsWith('render:') ||
    ['core:transform', 'core:transform2d', 'core:transform3d'].includes(type)
  );
}
function reject(): never {
  throw new ProjectError(
    'NATIVE_PROJECTION_INVALID',
    'Invalid or oversized native world projection.',
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) reject();
  return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > LIMIT) reject();
  return value;
}
function pair(value: unknown): [unknown, unknown] {
  if (!Array.isArray(value) || value.length !== 2) reject();
  return value as [unknown, unknown];
}
function id(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !SEMANTIC_ID.test(value)
  )
    reject();
  return value;
}
function key(value: unknown): Key {
  const v = record(value);
  return { object: id(v.object), component: id(v.component) };
}
function token(value: Key): string {
  return `${value.object}\0${value.component}`;
}
function address(value: unknown): string {
  const v = record(value);
  return `${id(v.object)}\0${id(v.component)}`;
}

/** Read-only derived data. Never used as an input to authoritative Tick execution. */
export class NativeWorldProjection {
  readonly #presentationOnly: PresentationSelection;
  #objectState: NativeObjectProjection | undefined;
  #transforms3d: NativeTransform3dProjection | undefined;
  readonly #objects = new Map<string, number>();
  readonly #components = new Map<string, Stored>();
  readonly #members = new Map<string, Set<string>>();
  #tick: number;
  #bytes = 0;
  #copies = 0;
  #reused = 0;
  #transferred = 0;
  #staged = 0;
  #initialValidated = 0;
  #initialRecords = 0;

  static fromCheckpoint(snapshot: unknown): NativeWorldProjection {
    const value = record(snapshot);
    return new NativeWorldProjection({
      tick: value.tick as number,
      objects: value.objects,
      components: value.components,
    });
  }

  /** Internal immutable source cache. Public constructor/restore inputs are not cached. */
  static fromPreparedDefinition(
    initial: { tick: number; objects: unknown; components: unknown },
    presentationOnly: PresentationSelection = false,
  ): NativeWorldProjection {
    return new NativeWorldProjection(
      initial,
      preparedDefinition,
      presentationOnly,
    );
  }

  /** Internal handoff: caller must relinquish the exclusively owned clone.
   * Never use with a public caller's checkpoint or shared cached definition. */
  static fromTransferredCheckpoint(
    snapshot: unknown,
    presentationOnly: PresentationSelection = false,
  ): NativeWorldProjection {
    const value = record(snapshot);
    return new NativeWorldProjection(
      {
        tick: value.tick as number,
        objects: value.objects,
        components: value.components,
      },
      transferredCheckpoint,
      presentationOnly,
    );
  }

  constructor(
    initial: {
      tick: number;
      objects: unknown;
      components: unknown;
    },
    ownership?: typeof transferredCheckpoint | typeof preparedDefinition,
    presentationOnly: PresentationSelection = false,
  ) {
    this.#presentationOnly = presentationOnly;
    if (!Number.isSafeInteger(initial.tick) || initial.tick < 0) reject();
    this.#tick = initial.tick;
    // A new projection is not published yet. Build its final indices directly;
    // an artificial full-world delta would create three parallel lists and overlays.
    for (const raw of array(initial.objects)) {
      const object = id(raw);
      if (this.#objects.has(object)) reject();
      this.#objects.set(object, 0);
    }
    // Selection needs an address-only duplicate index for discarded rows. Avoid
    // allocating component records and per-object member Sets just to delete them.
    const seen = presentationOnly ? new Set<string>() : undefined;
    let totalBytes = 0;
    for (const entry of array(initial.components)) {
      const [k, data] = pair(entry);
      const typed = record(data);
      const componentKey = key(k),
        componentAddress = token(componentKey);
      const inputEnabled = typed.enabled;
      const enabled = inputEnabled === undefined ? true : inputEnabled;
      const value = typed.value;
      if (
        !this.#objects.has(componentKey.object) ||
        (seen?.has(componentAddress) ??
          this.#components.has(componentAddress)) ||
        typeof enabled !== 'boolean' ||
        value === null
      )
        reject();
      const componentType = id(typed.component_type);
      const bytes =
        ownership === preparedDefinition
          ? chargePreparedNativeComponentValue(value)
          : charge(value, ownership === transferredCheckpoint);
      totalBytes += bytes;
      if (totalBytes > 64 * 1024 * 1024) reject();
      this.#initialValidated++;
      seen?.add(componentAddress);
      if (
        presentationOnly &&
        !presentationType(componentType, presentationOnly)
      )
        continue;
      const component: Stored = {
        key: componentKey,
        component_type: componentType,
        enabled,
        value,
        bytes,
      };
      this.#bytes += component.bytes;
      this.#initialRecords++;
      this.#components.set(componentAddress, component);
      const members =
        this.#members.get(componentKey.object) ?? new Set<string>();
      members.add(componentAddress);
      this.#members.set(componentKey.object, members);
      this.#objects.set(
        componentKey.object,
        this.#objects.get(componentKey.object)! + 1,
      );
    }
    // Finish validation before copying anything, including for late invalid rows.
    for (const component of this.#components.values()) {
      if (ownership === transferredCheckpoint) this.#transferred++;
      else if (
        component.value !== null &&
        typeof component.value === 'object' &&
        frozenData(component.value)
      )
        this.#reused++;
      else {
        component.value = structuredClone(component.value);
        this.#copies++;
      }
    }
  }

  get tick(): number {
    return this.#tick;
  }
  get residency() {
    return {
      residentComponents: this.#components.size,
      residentComponentBytes: this.#bytes,
    };
  }
  get initializationWork() {
    return {
      validatedComponents: this.#initialValidated,
      createdComponentRecords: this.#initialRecords,
    };
  }
  get copiedComponents(): number {
    return this.#copies;
  }
  get reusedImmutableComponents(): number {
    return this.#reused;
  }

  installObjectState(
    metadata: unknown,
    matrices: unknown,
    matrices3d?: unknown,
  ): void {
    if (this.#objectState) reject();
    const spatial =
      matrices3d === undefined
        ? undefined
        : NativeTransform3dProjection.initial(matrices3d, this.objectIds());
    const state = NativeObjectProjection.initial(
      metadata,
      matrices,
      this.objectIds(),
    );
    this.#objectState = state;
    this.#transforms3d = spatial;
  }
  objectPresentation(object: string) {
    const state = this.#objectState?.observe(object);
    return state
      ? {
          ...state,
          ...(this.#transforms3d
            ? { matrix3d: this.#transforms3d.observe(object) }
            : {}),
        }
      : null;
  }
  get hasObjectState(): boolean {
    return this.#objectState !== undefined;
  }
  get presentationCopies() {
    return {
      ...(this.#transforms3d
        ? { matrices3d: this.#transforms3d.copiedMatrices }
        : {}),
      records: this.#objectState?.copiedRecords ?? 0,
      matrices: this.#objectState?.copiedMatrices ?? 0,
    };
  }

  /** Validate a whole response in an overlay, then publish without copying static records. */
  apply(receipts: unknown[], requireEnabled = false): NativeWorldChanges {
    return this.#apply(receipts, requireEnabled, false)!;
  }

  /** native-session/6 consumes lossless rows directly, without legacy expansion.
   * Headless consumers can omit renderer notifications; validation and committed
   * observation state remain identical. Default callers still get the full report. */
  applyRecords(receipts: unknown[]): NativeWorldChanges;
  applyRecords(
    receipts: unknown[],
    collectChanges: boolean,
  ): NativeWorldChanges | undefined;
  applyRecords(
    receipts: unknown[],
    collectChanges = true,
  ): NativeWorldChanges | undefined {
    return this.#apply(receipts, true, true, false, collectChanges);
  }

  /** Internal ownership transfer: caller relinquishes all parsed receipt values.
   * Ordinary callers must use applyRecords. Validation and atomic publication stay identical. */
  applyTransferredRecords(receipts: unknown[]): NativeWorldChanges;
  applyTransferredRecords(
    receipts: unknown[],
    collectChanges: boolean,
  ): NativeWorldChanges | undefined;
  applyTransferredRecords(
    receipts: unknown[],
    collectChanges = true,
  ): NativeWorldChanges | undefined {
    return this.#apply(receipts, true, true, true, collectChanges);
  }

  get transferredComponents() {
    return this.#transferred;
  }

  get stagedComponents() {
    return this.#staged;
  }

  #apply(
    receipts: unknown[],
    requireEnabled: boolean,
    compact: boolean,
    transfer = false,
    collectChanges = true,
  ): NativeWorldChanges | undefined {
    if (!Array.isArray(receipts) || receipts.length > 8) reject();
    const changes = new Map<string, Stored | null>();
    const objectState = this.#objectState?.begin();
    const transforms3d = this.#transforms3d?.begin();
    const memberships = new Map<string, boolean>();
    const counts = new Map<string, number>();
    const count = (object: string) =>
      counts.get(object) ?? this.#objects.get(object) ?? 0;
    const exists = (object: string) =>
      memberships.get(object) ?? this.#objects.has(object);
    let tick = this.#tick,
      bytes = this.#bytes,
      size = this.#components.size,
      objects = this.#objects.size,
      copies = 0,
      reused = 0,
      transferred = 0,
      staged = 0;
    for (const receipt of receipts) {
      const delta = record(record(receipt).world);
      if (compact) {
        if (
          delta.component_format !== 'component-records/1' ||
          'types' in delta ||
          'enabled' in delta
        )
          reject();
      } else if (
        delta.component_format !== undefined ||
        (requireEnabled &&
          array(delta.components).length &&
          delta.enabled === undefined)
      )
        reject();
      if (delta.tick !== tick + 1 || !Number.isSafeInteger(delta.tick))
        reject();
      const changedObjects = new Set<string>();
      for (const entry of array(delta.objects)) {
        const [raw, present] = pair(entry),
          object = id(raw);
        if (typeof present !== 'boolean' || changedObjects.has(object))
          reject();
        changedObjects.add(object);
        objects += Number(present) - Number(exists(object));
        memberships.set(object, present);
      }
      let types: Map<string, string | null> | undefined;
      let enabled: Map<string, boolean | null> | undefined;
      if (!compact) {
        types = new Map();
        for (const entry of array(delta.types)) {
          const [raw, type] = pair(entry),
            k = address(raw);
          if (types.has(k)) reject();
          types.set(k, type === null ? null : id(type));
        }
        enabled = new Map();
        if (delta.enabled !== undefined)
          for (const entry of array(delta.enabled)) {
            const [raw, value] = pair(entry),
              componentAddress = address(raw);
            if (
              enabled.has(componentAddress) ||
              (value !== null && typeof value !== 'boolean')
            )
              reject();
            enabled.set(componentAddress, value as boolean | null);
          }
      }
      const seen = new Set<string>();
      for (const entry of array(delta.components)) {
        let object: string, component: string, value: unknown;
        let type: string | null | undefined, active: unknown;
        if (compact) {
          const row = array(entry);
          if (row.length !== 5) reject();
          object = id(row[0]);
          component = id(row[1]);
          type = row[2] === null ? null : id(row[2]);
          active = row[3];
          value = row[4];
        } else {
          const [raw, contents] = pair(entry),
            rawKey = record(raw);
          object = id(rawKey.object);
          component = id(rawKey.component);
          value = contents;
          const componentAddress = `${object}\0${component}`;
          if (!types!.has(componentAddress)) reject();
          type = types!.get(componentAddress);
          active =
            delta.enabled === undefined
              ? value !== null
              : enabled!.get(componentAddress);
        }
        const componentAddress = `${object}\0${component}`;
        if (seen.has(componentAddress)) reject();
        seen.add(componentAddress);
        const inOverlay = changes.has(componentAddress);
        const old = inOverlay
          ? changes.get(componentAddress)
          : this.#components.get(componentAddress);
        const oldBytes = old?.bytes ?? 0;
        if (
          value === null
            ? (compact || delta.enabled !== undefined) && active !== null
            : typeof active !== 'boolean'
        )
          reject();
        let next: Stored | null = null;
        if (value === null) {
          if (type !== null) reject();
        } else {
          if (
            !type ||
            !exists(object) ||
            (this.#presentationOnly &&
              !presentationType(type, this.#presentationOnly))
          )
            reject();
          const chargedBytes = charge(value, transfer);
          if (inOverlay && old) {
            // Only mutate a record already owned by this unpublished batch.
            // The first write always creates a record separate from committed state.
            next = old;
            next.enabled = active as boolean;
            next.component_type = type;
            next.bytes = chargedBytes;
            next.value = value;
          } else {
            staged++;
            next = {
              enabled: active as boolean,
              key: old?.key ?? { object, component },
              component_type: type,
              bytes: chargedBytes,
              // This overlay is private to the synchronous apply. Validate every
              // intermediate value, but only copy values surviving the whole batch.
              value,
            };
          }
        }
        const difference = Number(next !== null) - Number(!!old);
        if (difference) counts.set(object, count(object) + difference);
        size += difference;
        bytes += (next?.bytes ?? 0) - oldBytes;
        changes.set(componentAddress, next);
      }
      if (
        (!compact &&
          ((delta.enabled !== undefined && seen.size !== enabled!.size) ||
            seen.size !== types!.size)) ||
        size > LIMIT ||
        objects > LIMIT ||
        bytes > 64 * 1024 * 1024
      )
        reject();
      for (const object of changedObjects)
        if (!exists(object) && count(object) !== 0) reject();
      if (objectState) {
        if (
          !Number.isSafeInteger(delta.transform_computations) ||
          (delta.transform_computations as number) < 0 ||
          (delta.transform_computations as number) > LIMIT
        )
          reject();
        objectState.stage(
          delta.object_metadata,
          delta.transforms2d,
          exists,
          changedObjects,
        );
      } else if (
        delta.object_metadata !== undefined ||
        delta.transforms2d !== undefined
      )
        reject();
      if (transforms3d) {
        transforms3d.stage(
          delta.transforms3d,
          delta.transform3d_computations,
          exists,
          changedObjects,
        );
      } else if (
        delta.transforms3d !== undefined ||
        delta.transform3d_computations !== undefined
      )
        reject();
      tick++;
    }
    // Finish all potentially throwing deep copies before publishing any state.
    // Receipts remain caller-owned. Only fully frozen, charged JSON data can be
    // shared; observations still clone it and updates replace the stored value.
    for (const value of changes.values()) {
      if (value) {
        if (transfer) {
          transferred++;
          continue;
        }
        if (
          value.value !== null &&
          typeof value.value === 'object' &&
          frozenData(value.value)
        )
          reused++;
        else {
          value.value = structuredClone(value.value);
          copies++;
        }
      }
    }
    for (const [address, value] of changes) {
      const object =
        value?.key.object ?? address.slice(0, address.indexOf('\0'));
      if (value) {
        this.#components.set(address, value);
        const members = this.#members.get(object) ?? new Set<string>();
        members.add(address);
        this.#members.set(object, members);
      } else {
        this.#components.delete(address);
        this.#members.get(object)?.delete(address);
      }
    }
    for (const [object, present] of memberships) {
      if (present) this.#objects.set(object, count(object));
      else {
        this.#objects.delete(object);
        this.#members.delete(object);
      }
    }
    for (const [object, n] of counts)
      if (exists(object)) this.#objects.set(object, n);
    this.#tick = tick;
    this.#bytes = bytes;
    this.#copies += copies;
    this.#reused += reused;
    this.#transferred += transferred;
    this.#staged += staged;
    const objectStates = objectState?.publish(collectChanges);
    const spatialChanges = transforms3d?.publish(collectChanges);
    // Observation still owns the complete validated projection. Only its optional
    // renderer consumer needs detached change keys and combined presentation IDs.
    if (!collectChanges) return;
    if (spatialChanges && objectStates) {
      const seen = new Set(objectStates);
      for (const id of spatialChanges)
        if (!seen.has(id)) {
          objectStates.push(id);
          seen.add(id);
        }
    }
    return {
      ...(objectStates ? { objectStates } : {}),
      objects: [...memberships.keys()],
      components: [...changes].map(([address, value]) => {
        const [object, component] = address.split('\0');
        return {
          key: { object: object!, component: component! },
          type: value?.component_type ?? null,
        };
      }),
    };
  }

  objectIds(): string[] {
    return [...this.#objects.keys()];
  }
  hasObject(object: string): boolean {
    return this.#objects.has(object);
  }
  componentTypes(object: string): Array<{ key: Key; type: string }> {
    return [...(this.#members.get(object) ?? [])].map((address) => {
      const entry = this.#components.get(address)!;
      return { key: { ...entry.key }, type: entry.component_type };
    });
  }

  observe(requests: Key[]) {
    if (!Array.isArray(requests) || requests.length > 256) reject();
    let bytes = 0;
    const selected = Array.from(requests, (request) => {
      const k = key(request),
        value = this.#components.get(token(k));
      bytes += value?.bytes ?? 0;
      if (bytes > 1024 * 1024) reject();
      return {
        key: k,
        objectExists: this.#objects.has(k.object),
        component: value
          ? {
              ...(value.enabled ? {} : { enabled: false }),
              component_type: value.component_type,
              value: value.value,
            }
          : null,
      };
    });
    return { tick: this.#tick, components: structuredClone(selected) };
  }
}
