import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';

export type ResourceFingerprintPhase =
  | 'catalog-fingerprint'
  | 'cold-revalidation'
  | 'cache-revalidation';

export type NativeResourceCostRecord = {
  path: string;
  resources: Array<{ id: string; expectedHash: string }>;
  phase: ResourceFingerprintPhase;
  elapsedMs: number;
  hashedBytes: number | null;
  contentHash: string | null;
  operationSucceeded: boolean;
  errorCode: string | null;
};

/** Only the caller owns this collector. Never retain it in cached definitions. */
export class NativeResourceCostObserver {
  readonly #records: NativeResourceCostRecord[] = [];
  #chargedBytes = 512;
  #dropped = 0;
  #admitted = 0;
  #stopped = false;

  #admit(references: readonly RuntimeAssetReference[]) {
    if (this.#stopped || this.#admitted >= 256) {
      this.#stopped = true;
      this.#dropped++;
      return false;
    }
    let charge = 512;
    if (!references.length || references.length > 1024) charge = 524289;
    else {
      charge += references[0]!.projectPath.length * 6;
      for (const ref of references) {
        charge += 64 + 6 * (ref.id.length + (ref.derivedHash ?? ref.sourceHash).length);
        if (charge + this.#chargedBytes > 524288) break;
      }
    }
    if (charge + this.#chargedBytes > 524288) {
      this.#stopped = true;
      this.#dropped++;
      return false;
    }
    this.#chargedBytes += charge;
    this.#admitted++;
    return true;
  }

  measure<T extends { bytes: number; hash: string }>(
    references: readonly RuntimeAssetReference[],
    phase: ResourceFingerprintPhase,
    action: () => T,
  ): T {
    if (!this.#admit(references)) return action();
    const path = references[0]!.projectPath;
    const resources = references.map(ref => ({ id: ref.id, expectedHash: ref.derivedHash ?? ref.sourceHash }));
    let result: T | undefined;
    let errorCode: string | null = null;
    let elapsedMs = 0;
    const started = performance.now();
    try {
      result = action();
      elapsedMs = performance.now() - started;
      return result;
    } catch (error) {
      elapsedMs = performance.now() - started;
      const code = error && typeof error === 'object'
        ? Object.getOwnPropertyDescriptor(error, 'code')?.value : undefined;
      if (typeof code === 'string' && /^[A-Z0-9_]{1,128}$/u.test(code)) errorCode = code;
      throw error;
    } finally {
      this.#records.push({ path, resources, phase, elapsedMs,
        hashedBytes: result?.bytes ?? null, contentHash: result?.hash ?? null,
        operationSucceeded: result !== undefined, errorCode });
    }
  }

  snapshot() {
    return structuredClone({ format: 'native-resource-fingerprint-cost/1' as const,
      complete: this.#dropped === 0, droppedRecords: this.#dropped,
      maxRecords: 256, maxReturnedBytes: 524288, records: this.#records });
  }
}

/** Shared-path costs have multiple semantic owners, not duplicate read charges. */
export function groupNativeResourceReferences(resources: readonly RuntimeAssetReference[]) {
  const grouped = new Map<string, RuntimeAssetReference[]>();
  for (const resource of resources) {
    const group = grouped.get(resource.projectPath);
    if (group) group.push(resource);
    else grouped.set(resource.projectPath, [resource]);
  }
  return grouped;
}
