import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { NativePlayerImageCostObserver } from './native-player-image-cost.ts';

export type ResourcePreparationPhase = 'audio-pcm-decode' | 'sprite-image-inspection'
  | 'ui-image-inspection' | 'controller-glb-corner-admission';
type Address = {
  phase: ResourcePreparationPhase;
  inputPath: string;
  inputBytes: number;
  references: readonly RuntimeAssetReference[];
};
type Output = { outputBytes: number | null; elementCount: number | null };
type Row = Omit<Address, 'references'> & Output & {
  references: Array<{ id: string; path: string; expectedHash: string }>;
  elapsedMs: number;
  succeeded: boolean;
  errorCode: string | null;
};

/** Caller-owned cold preparation measurements. Never retain in a definition. */
export class NativeResourcePreparationCostObserver {
  readonly player: NativePlayerImageCostObserver | undefined;
  constructor(observePlayer = false) {
    this.player = observePlayer ? new NativePlayerImageCostObserver() : undefined;
  }
  readonly #records: Row[] = [];
  #charged = 512;
  #admitted = 0;
  #dropped = 0;
  #stopped = false;

  #admit(address: Address) {
    if (this.#stopped || this.#admitted >= 256) {
      this.#stopped = true;
      this.#dropped++;
      return false;
    }
    let bytes = 512 + 6 * address.inputPath.length;
    if (!address.references.length || address.references.length > 1024) bytes = 524289;
    else for (const ref of address.references) {
      bytes += 64 + 6 * (ref.id.length + ref.projectPath.length + (ref.derivedHash ?? ref.sourceHash).length);
      if (bytes + this.#charged > 524288) break;
    }
    if (bytes + this.#charged > 524288) {
      this.#stopped = true;
      this.#dropped++;
      return false;
    }
    this.#charged += bytes;
    this.#admitted++;
    return true;
  }

  measure<T>(address: Address, action: () => T, summarize: (result: T) => Output): T {
    if (!this.#admit(address)) return action();
    const references = address.references.map(ref => ({ id: ref.id,
      path: ref.projectPath, expectedHash: ref.derivedHash ?? ref.sourceHash }));
    let elapsedMs = 0, succeeded = false;
    let output: Output = { outputBytes: null, elementCount: null };
    let errorCode: string | null = null;
    const started = performance.now();
    try {
      const result = action();
      elapsedMs = performance.now() - started;
      output = summarize(result);
      succeeded = true;
      return result;
    } catch (error) {
      elapsedMs = performance.now() - started;
      const code = error && typeof error === 'object'
        ? Object.getOwnPropertyDescriptor(error, 'code')?.value : undefined;
      if (typeof code === 'string' && /^[A-Z0-9_]{1,128}$/u.test(code)) errorCode = code;
      throw error;
    } finally {
      this.#records.push({ phase: address.phase, inputPath: address.inputPath,
        inputBytes: address.inputBytes, references, elapsedMs, succeeded, errorCode, ...output });
    }
  }

  snapshot() {
    return structuredClone({ format: 'native-resource-preparation-phase-cost/1' as const,
      complete: this.#dropped === 0, droppedRecords: this.#dropped,
      maxRecords: 256, maxReturnedBytes: 524288, records: this.#records });
  }
}

/** Declared owners, not a claim that every alias has passed independent admission. */
export function resourcePreparationOwners(resources: readonly RuntimeAssetReference[],
  key: (ref: RuntimeAssetReference) => string) {
  const groups = new Map<string, RuntimeAssetReference[]>();
  for (const ref of resources) {
    const token = key(ref), group = groups.get(token);
    if (group) group.push(ref); else groups.set(token, [ref]);
  }
  return groups;
}
