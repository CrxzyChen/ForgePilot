import type { NativeSystemCost } from '../contracts/session-data.ts';

/** Validate the separately bounded optional observation, never infer CPU time. */
export function validNativeSystemCost(
  value: unknown,
  enabled: boolean,
  start: number,
  committed: number,
  failed: boolean,
): boolean {
  if (!enabled) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const cost = value as NativeSystemCost;
  if (
    cost.format !== 'native-system-cost/1' ||
    typeof cost.complete !== 'boolean' ||
    !Number.isSafeInteger(cost.dropped_records) || cost.dropped_records < 0 ||
    cost.dropped_records > 4096 ||
    cost.complete !== (cost.dropped_records === 0) ||
    cost.max_records !== 256 || cost.max_returned_bytes !== 524288 ||
    !Array.isArray(cost.records) || cost.records.length > 256 ||
    Object.keys(cost).some(key => !['format', 'complete', 'dropped_records', 'max_records', 'max_returned_bytes', 'records'].includes(key))
  ) return false;
  let previousTick = start, previousPhase = 'event', textLength = 0;
  for (const record of cost.records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
    if (
      !Number.isSafeInteger(record.tick) || record.tick < previousTick ||
      record.tick >= start + committed + Number(failed) ||
      !['event', 'update'].includes(record.phase) ||
      (record.tick === previousTick && previousPhase === 'update' && record.phase === 'event') ||
      typeof record.system_id !== 'string' || !record.system_id ||
      typeof record.module_id !== 'string' || !record.module_id ||
      typeof record.source !== 'string' || !record.source ||
      typeof record.elapsed_ms !== 'number' || !Number.isFinite(record.elapsed_ms) || record.elapsed_ms < 0 ||
      !Number.isSafeInteger(record.callback_calls) || record.callback_calls < 0 ||
      record.callback_calls > (record.phase === 'event' ? 256 : 1) ||
      typeof record.call_succeeded !== 'boolean' ||
      (!record.call_succeeded && (!failed || record.tick !== start + committed)) ||
      Object.keys(record).some(key => !['tick', 'system_id', 'module_id', 'source', 'phase', 'elapsed_ms', 'callback_calls', 'call_succeeded'].includes(key))
    ) return false;
    textLength += record.system_id.length + record.module_id.length + record.source.length;
    if (textLength > 524288) return false;
    previousTick = record.tick;
    previousPhase = record.phase;
  }
  return Buffer.byteLength(JSON.stringify(cost)) <= 524288;
}
