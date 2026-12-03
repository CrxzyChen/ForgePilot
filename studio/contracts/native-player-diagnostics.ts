import { utf8ByteLength, decodeUtf8Fatal } from './utf8.ts';
import { ProjectError } from './project.ts';

export const PLAYER_DIAGNOSTIC_MAX_FRAME = 540672;
export const PLAYER_DIAGNOSTIC_PROTOCOL = 'native-player-diagnostics/1';
export type PlayerDecodeRecord = {
  resource: { id: string; path: string; sha256: string };
  phase: string; inputBytes: number; inputRelation: string; nestingDepth: number;
  elapsedMs: number; succeeded: boolean; panicked: boolean; errorCode: string | null;
  outputPayloadBytes: number | null; elementCount: number | null;
};
export type PlayerDecodeSnapshot = {
  format: 'native-player-resource-decode-cost/1'; complete: boolean;
  droppedRecords: number; inFlightRecords: number; maxRecords: 256;
  maxReturnedBytes: 524288; records: PlayerDecodeRecord[];
};
export type PlayerDiagnosticReply = {
  protocol: typeof PLAYER_DIAGNOSTIC_PROTOCOL; requestId: string; owner: string;
  status: 'ATTACHED' | 'OBSERVED' | 'REJECTED' | 'CLOSED';
  scope: 'player-lifetime-decoder-invocations'; qualification: 'NOT_EVALUATED';
  data: PlayerDecodeSnapshot | null; error: { code: string } | null;
};
export type PlayerDiagnosticSample = PlayerDiagnosticReply & { status: 'OBSERVED'; data: PlayerDecodeSnapshot; error: null };
const invalid = (): never => { throw new ProjectError('PLAYER_DIAGNOSTIC_PROTOCOL', 'Invalid Player diagnostic response.'); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const actual = Object.keys(value);
  if (actual.length !== keys.length || actual.some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const code = (value: unknown): value is string => typeof value === 'string' && /^[A-Z0-9_]{1,128}$/u.test(value);
export function validatePlayerDecodeSnapshot(value: unknown): void {
  const data = exact(value, ['format', 'complete', 'droppedRecords', 'inFlightRecords', 'maxRecords', 'maxReturnedBytes', 'records']);
  if (data.format !== 'native-player-resource-decode-cost/1' || data.maxRecords !== 256 || data.maxReturnedBytes !== 524288 ||
      !uint(data.droppedRecords) || !uint(data.inFlightRecords) || !Array.isArray(data.records) || data.records.length + data.inFlightRecords > 256 ||
      data.complete !== (data.droppedRecords === 0 && data.inFlightRecords === 0) || utf8ByteLength(JSON.stringify(data)) > 524288) return invalid();
  for (const value of data.records) {
    const row = exact(value, ['resource', 'phase', 'inputBytes', 'inputRelation', 'nestingDepth', 'elapsedMs', 'succeeded', 'panicked', 'errorCode', 'outputPayloadBytes', 'elementCount']);
    const resource = exact(row.resource, ['id', 'path', 'sha256']);
    if (typeof resource.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(resource.sha256) || resource.id !== `content:sha256/${resource.sha256}` ||
        typeof resource.path !== 'string' || !resource.path || utf8ByteLength(resource.path) > 1024 || /[\\:]|\p{Cc}/u.test(resource.path) ||
        resource.path.split('/').some(p => !p || p === '.' || p === '..')) return invalid();
    if (!['audio-decode', 'model-image-decode', 'sprite-image-decode', 'glb-decode', 'obj-decode'].includes(row.phase as string) ||
        !uint(row.inputBytes) || !uint(row.nestingDepth) || row.nestingDepth > 0xffffffff ||
        row.inputRelation !== (row.nestingDepth === 0 ? 'resource' : 'embedded-in-resource') ||
        typeof row.elapsedMs !== 'number' || !Number.isFinite(row.elapsedMs) || row.elapsedMs < 0 ||
        typeof row.succeeded !== 'boolean' || typeof row.panicked !== 'boolean') return invalid();
    if (row.succeeded) {
      if (row.panicked || row.errorCode !== null || !uint(row.outputPayloadBytes) || !uint(row.elementCount)) return invalid();
    } else if (row.outputPayloadBytes !== null || row.elementCount !== null ||
        (row.errorCode !== null && !code(row.errorCode)) || (row.panicked && row.errorCode !== null)) return invalid();
  }
}

/** Parse a bounded wire frame into a fresh owner graph; never accepts caller objects. */
export function decodePlayerDiagnosticFrame(frame: Uint8Array): PlayerDiagnosticReply {
  if (frame.byteLength > PLAYER_DIAGNOSTIC_MAX_FRAME) return invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(decodeUtf8Fatal(frame)); } catch { return invalid(); }
  const reply = exact(parsed, ['protocol', 'requestId', 'owner', 'status', 'scope', 'qualification', 'data', 'error']);
  if (reply.protocol !== PLAYER_DIAGNOSTIC_PROTOCOL || typeof reply.requestId !== 'string' || !/^[A-Za-z0-9_:./-]{1,128}$/u.test(reply.requestId) ||
      typeof reply.owner !== 'string' || !/^session:[A-Za-z0-9_-]{1,248}$/u.test(reply.owner) ||
      reply.scope !== 'player-lifetime-decoder-invocations' || reply.qualification !== 'NOT_EVALUATED') return invalid();
  if (reply.status === 'OBSERVED') {
    if (reply.error !== null) return invalid();
    validatePlayerDecodeSnapshot(reply.data);
  } else if (reply.status === 'ATTACHED') {
    if (reply.requestId !== 'diagnostics:attached' || reply.data !== null || reply.error !== null) return invalid();
  } else if (reply.status === 'REJECTED' || reply.status === 'CLOSED') {
    const error = exact(reply.error, ['code']);
    if (reply.data !== null || !code(error.code) || !error.code.startsWith('PLAYER_DIAGNOSTIC_') ||
        (reply.status === 'CLOSED' && error.code !== 'PLAYER_DIAGNOSTIC_CLOSED')) return invalid();
  } else return invalid();
  return parsed as PlayerDiagnosticReply;
}
