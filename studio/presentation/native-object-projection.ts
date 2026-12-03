import type { NativeAffine2D } from '../contracts/session-data.ts';
import { rejectObjectProjection as reject, record, id, metadata, matrix, entries, type StoredMetadata } from '../resource-validation/native-object-state.ts';
/** Read-only native results: no hierarchy transform calculation in the Node process. */
export class NativeObjectProjection {
  copiedRecords = 0;
  copiedMatrices = 0;
  readonly records = new Map<string, StoredMetadata>();
  readonly matrices = new Map<string, NativeAffine2D>();
  readonly children = new Map<string, Set<string>>();
  begin() {
    return new NativeObjectProjectionUpdate(this);
  }
  static initial(
    metadataValue: unknown,
    matricesValue: unknown,
    objects: string[],
  ) {
    const projection = new NativeObjectProjection();
    const members = new Set(objects);
    const records = record(metadataValue),
      matrices = record(matricesValue);
    if (
      members.size > 65536 ||
      Object.keys(records).length !== members.size ||
      Object.keys(matrices).length !== members.size
    )
      reject();
    // This projection is not published yet. Populate final storage directly,
    // avoiding synthetic deltas and two intermediate update maps on open/restore.
    for (const object of members) {
      id(object);
      if (
        !Object.prototype.propertyIsEnumerable.call(records, object) ||
        !Object.prototype.propertyIsEnumerable.call(matrices, object)
      )
        reject();
      const node = metadata(records[object]);
      projection.records.set(object, node);
      projection.matrices.set(object, matrix(matrices[object]));
      if (node.parent !== null) {
        const children =
          projection.children.get(node.parent) ?? new Set<string>();
        children.add(object);
        projection.children.set(node.parent, children);
      }
    }
    const checked = new Set<string>();
    for (const [object, node] of projection.records) {
      const parent =
        node.parent === null ? undefined : projection.records.get(node.parent);
      if (node.parent !== null && !parent) reject();
      const enabled = node.enabled && (parent?.effectiveEnabled ?? true);
      const visible =
        enabled && node.visible && (parent?.effectiveVisible ?? true);
      if (
        node.effectiveEnabled !== enabled ||
        node.effectiveVisible !== visible
      )
        reject();
      if (node.parent === null || checked.has(object)) {
        checked.add(object);
        continue;
      }
      // One shared visited set bounds the complete initial forest walk to O(N).
      const path = new Set<string>();
      let cursor: string | null = object;
      while (cursor !== null && !checked.has(cursor)) {
        if (path.has(cursor)) reject();
        path.add(cursor);
        const current = projection.records.get(cursor);
        if (!current) reject();
        cursor = current.parent;
      }
      for (const visited of path) checked.add(visited);
    }
    projection.copiedRecords = members.size;
    projection.copiedMatrices = members.size;
    return projection;
  }
  observe(object: string) {
    const metadata = this.records.get(object),
      matrix = this.matrices.get(object);
    if (!metadata || !matrix) return null;
    const {
      name,
      parent,
      enabled,
      visible,
      order,
      effectiveEnabled,
      effectiveVisible,
      version,
    } = metadata;
    return {
      metadata: {
        local: { name, parent, enabled, visible, order },
        effective: { enabled: effectiveEnabled, visible: effectiveVisible },
        version,
      },
      matrix: [...matrix] as NativeAffine2D,
    };
  }
}

export class NativeObjectProjectionUpdate {
  #copiedRecords = 0;
  #copiedMatrices = 0;
  readonly #base: NativeObjectProjection;
  readonly #records = new Map<string, StoredMetadata | null>();
  readonly #matrices = new Map<string, NativeAffine2D | null>();
  constructor(base: NativeObjectProjection) {
    this.#base = base;
  }
  #record(id: string) {
    return this.#records.has(id)
      ? this.#records.get(id)
      : this.#base.records.get(id);
  }
  #matrix(id: string) {
    return this.#matrices.has(id)
      ? this.#matrices.get(id)
      : this.#base.matrices.get(id);
  }
  stage(
    metadataValue: unknown,
    matricesValue: unknown,
    exists: (id: string) => boolean,
    members: Iterable<string>,
  ) {
    const records = entries(metadataValue, metadata),
      matrices = entries(matricesValue, matrix);
    for (const [id, value] of records) {
      this.#records.set(id, value);
      if (value !== null) this.#copiedRecords++;
    }
    for (const [id, value] of matrices) {
      this.#matrices.set(id, value);
      if (value !== null) this.#copiedMatrices++;
    }
    const affected = new Set([
      ...members,
      ...records.keys(),
      ...matrices.keys(),
    ]);
    for (const key of records.keys())
      for (const child of this.#base.children.get(key) ?? [])
        affected.add(child);
    // Include children changed earlier in this same response batch.
    for (const [key, value] of this.#records)
      if (value?.parent && records.has(value.parent)) affected.add(key);
    const checked = new Set<string>();
    for (const key of affected) {
      const node = this.#record(key),
        transform = this.#matrix(key);
      if (!exists(key)) {
        if (node || transform) reject();
        continue;
      }
      if (!node || !transform) reject();
      const parent =
        node.parent === null ? undefined : this.#record(node.parent);
      if (node.parent !== null && (!parent || !exists(node.parent))) reject();
      const enabled = node.enabled && (parent?.effectiveEnabled ?? true);
      const visible =
        enabled && node.visible && (parent?.effectiveVisible ?? true);
      if (
        node.effectiveEnabled !== enabled ||
        node.effectiveVisible !== visible
      )
        reject();
      if (
        !records.has(key) ||
        node.parent === this.#base.records.get(key)?.parent
      )
        continue;
      const path = new Set<string>();
      let cursor: string | null = key;
      while (cursor !== null && !checked.has(cursor)) {
        if (path.has(cursor)) reject();
        path.add(cursor);
        const value = this.#record(cursor);
        if (!value) reject();
        cursor = value.parent;
      }
      for (const id of path) checked.add(id);
    }
  }
  publish(): string[];
  publish(collectChanges: boolean): string[] | undefined;
  publish(collectChanges = true): string[] | undefined {
    this.#base.copiedRecords += this.#copiedRecords;
    this.#base.copiedMatrices += this.#copiedMatrices;
    for (const [id, value] of this.#records) {
      const previous = this.#base.records.get(id)?.parent;
      if (previous) {
        const children = this.#base.children.get(previous);
        children?.delete(id);
        if (children?.size === 0) this.#base.children.delete(previous);
      }
      if (value) {
        this.#base.records.set(id, value);
        if (value.parent) {
          const children =
            this.#base.children.get(value.parent) ?? new Set<string>();
          children.add(id);
          this.#base.children.set(value.parent, children);
        }
      } else this.#base.records.delete(id);
    }
    for (const [id, value] of this.#matrices) {
      if (value) this.#base.matrices.set(id, value);
      else this.#base.matrices.delete(id);
    }
    if (collectChanges)
      return [...new Set([...this.#records.keys(), ...this.#matrices.keys()])];
  }
}
