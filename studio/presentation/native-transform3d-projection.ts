import type { NativeAffine3D } from '../contracts/session-data.ts';
import { rejectObjectProjection as reject } from '../resource-validation/native-object-state.ts';
function id(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(value)
  )
    reject();
  return value;
}
function matrix(value: unknown): NativeAffine3D {
  if (
    !Array.isArray(value) ||
    value.length !== 12 ||
    [...value].some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    reject();
  return [...value] as NativeAffine3D;
}

/** Derived native matrices only: Node never recomputes hierarchy transforms. */
export class NativeTransform3dProjection {
  readonly matrices = new Map<string, NativeAffine3D>();
  copiedMatrices = 0;
  static initial(value: unknown, objects: string[]) {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    )
      reject();
    const input = value as Record<string, unknown>;
    if (objects.length > 65536 || Object.keys(input).length !== objects.length)
      reject();
    const result = new NativeTransform3dProjection();
    for (const object of objects) {
      id(object);
      if (!Object.prototype.propertyIsEnumerable.call(input, object)) reject();
      result.matrices.set(object, matrix(input[object]));
    }
    result.copiedMatrices = objects.length;
    return result;
  }
  observe(object: string): NativeAffine3D | null {
    const value = this.matrices.get(object);
    return value ? [...value] : null;
  }
  begin() {
    const changes = new Map<string, NativeAffine3D | null>();
    let copies = 0;
    return {
      stage: (
        value: unknown,
        computations: unknown,
        exists: (id: string) => boolean,
        members: Iterable<string>,
      ) => {
        if (
          !Array.isArray(value) ||
          value.length > 65536 ||
          !Number.isSafeInteger(computations) ||
          (computations as number) < 0 ||
          (computations as number) > 65536
        )
          reject();
        const seen = new Set<string>();
        for (const entry of value) {
          if (!Array.isArray(entry) || entry.length !== 2) reject();
          const object = id(entry[0]);
          if (seen.has(object)) reject();
          seen.add(object);
          const next = entry[1] === null ? null : matrix(entry[1]);
          changes.set(object, next);
          if (next) copies++;
        }
        for (const object of new Set([...members, ...seen])) {
          const next = changes.has(object)
            ? changes.get(object)
            : this.matrices.get(object);
          if (exists(object) !== !!next) reject();
        }
      },
      publish: (collectChanges = true) => {
        for (const [object, value] of changes) {
          if (value) this.matrices.set(object, value);
          else this.matrices.delete(object);
        }
        this.copiedMatrices += copies;
        if (collectChanges) return [...changes.keys()];
      },
    };
  }
}
