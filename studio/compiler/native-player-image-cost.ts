import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';

type Resource = { id: string; path: string; sha256: string };
type Row = {
  resource: Resource; phase: 'model-image-decode'; inputBytes: number;
  inputRelation: 'resource'; nestingDepth: 0; elapsedMs: number;
  succeeded: boolean; panicked: false; errorCode: string | null;
  outputPayloadBytes: number | null; elementCount: number | null;
};
const invalid = (): never => { throw new ProjectError('NATIVE_RESOURCE_DECODE_REPORT_INVALID', 'Invalid selected Player image decode observation.'); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  if (Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}

/** Only the existing synchronous image inspector is selected; no extra decode. */
export class NativePlayerImageCostObserver {
  #records: Row[] = [];
  #charged = 1024;
  #admitted = 0;
  #inFlight = 0;
  #dropped = 0;
  #unreported = 0;
  #stopped = false;

  select(ref: RuntimeAssetReference, inputBytes: number) {
    const sha256 = ref.derivedHash ?? ref.sourceHash;
    const charge = 1536 + 6 * (ref.id.length + ref.projectPath.length + sha256.length);
    if (this.#stopped || this.#admitted >= 128 || charge + this.#charged > 262144) {
      this.#stopped = true; this.#dropped++; return undefined;
    }
    const resource = { id: ref.id, path: ref.projectPath, sha256 };
    this.#charged += charge; this.#admitted++; this.#inFlight++;
    let consumed = false;
    return {
      args: ['--observe-resource-decode-v1', JSON.stringify(resource)],
      maxBuffer: 540672,
      consume: (stdout: string, status: number | null, failed: boolean): unknown => {
        if (consumed) return invalid();
        consumed = true;
        let recorded = false;
        try {
          if (failed || Buffer.byteLength(stdout) > 540672) return invalid();
          let parsed: unknown;
          try { parsed = JSON.parse(stdout); } catch { return invalid(); }
          const envelope = exact(parsed, ['version', 'qualification', 'succeeded', 'inspection', 'error', 'cost']);
          if (envelope.version !== 'native-resource-decode-inspection/1' || envelope.qualification !== 'NOT_EVALUATED' ||
              typeof envelope.succeeded !== 'boolean' || status !== (envelope.succeeded ? 0 : 1) ||
              (envelope.succeeded ? envelope.error !== null : typeof envelope.error !== 'string' || envelope.inspection !== null)) return invalid();
          const cost = exact(envelope.cost, ['format', 'complete', 'droppedRecords', 'inFlightRecords', 'maxRecords', 'maxReturnedBytes', 'records']);
          if (cost.format !== 'native-player-resource-decode-cost/1' || cost.complete !== true || cost.droppedRecords !== 0 || cost.inFlightRecords !== 0 ||
              cost.maxRecords !== 256 || cost.maxReturnedBytes !== 524288 || !Array.isArray(cost.records) || cost.records.length > 1 ||
              Buffer.byteLength(JSON.stringify(cost)) > 524288) return invalid();
          if (!cost.records.length) { if (envelope.succeeded) return invalid(); return envelope.inspection; }
          const row = exact(cost.records[0], ['resource', 'phase', 'inputBytes', 'inputRelation', 'nestingDepth', 'elapsedMs', 'succeeded', 'panicked', 'errorCode', 'outputPayloadBytes', 'elementCount']);
          const owner = exact(row.resource, ['id', 'path', 'sha256']);
          if (owner.id !== resource.id || owner.path !== resource.path || owner.sha256 !== resource.sha256 ||
              row.phase !== 'model-image-decode' || row.inputBytes !== inputBytes || row.inputRelation !== 'resource' || row.nestingDepth !== 0 ||
              typeof row.elapsedMs !== 'number' || !Number.isFinite(row.elapsedMs) || row.elapsedMs < 0 ||
              typeof row.succeeded !== 'boolean' || row.panicked !== false) return invalid();
          if (row.succeeded) {
            if (row.errorCode !== null || !Number.isSafeInteger(row.elementCount) || (row.elementCount as number) < 1 ||
                !Number.isSafeInteger(row.outputPayloadBytes) || row.outputPayloadBytes !== (row.elementCount as number) * 4) return invalid();
            if (envelope.succeeded) {
              const inspection = envelope.inspection as Record<string, unknown> | null;
              if (!inspection || inspection.decodedBytes !== row.outputPayloadBytes ||
                  typeof inspection.width !== 'number' || typeof inspection.height !== 'number' || inspection.width * inspection.height !== row.elementCount) return invalid();
            }
          } else if (envelope.succeeded || row.outputPayloadBytes !== null || row.elementCount !== null ||
              (row.errorCode !== null && (typeof row.errorCode !== 'string' || !/^[A-Z0-9_]{1,128}$/u.test(row.errorCode)))) return invalid();
          this.#records.push(structuredClone(row) as Row); recorded = true;
          return envelope.inspection;
        } finally { this.#inFlight--; if (!recorded) this.#unreported++; }
      },
    };
  }

  snapshot() {
    return structuredClone({ format: 'native-player-image-preparation-cost/1' as const,
      complete: this.#dropped === 0 && this.#unreported === 0 && this.#inFlight === 0,
      droppedInspections: this.#dropped, unreportedInspections: this.#unreported, inFlightInspections: this.#inFlight,
      maxRecords: 128, maxReturnedBytes: 262144, records: this.#records });
  }
}

export type NativePlayerImageCostSelection = ReturnType<NativePlayerImageCostObserver['select']>;
