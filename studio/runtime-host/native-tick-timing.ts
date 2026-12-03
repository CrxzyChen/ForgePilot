import type { NativeTickTiming } from '../contracts/session-data.ts';

export function validNativeTickTiming(
  value: unknown,
  enabled: boolean,
  start: number,
  committed: number,
  failed: boolean,
): boolean {
  if (!enabled) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const timing = value as NativeTickTiming;
  return (
    timing.format === 'native-tick-timing/1' &&
    Array.isArray(timing.records) &&
    timing.records.length <= 8 &&
    timing.records.length === committed + Number(failed) &&
    timing.records.every(
      (record, index) =>
        !!record &&
        typeof record === 'object' &&
        !Array.isArray(record) &&
        record.tick === start + index &&
        typeof record.elapsed_ms === 'number' &&
        Number.isFinite(record.elapsed_ms) &&
        record.elapsed_ms >= 0 &&
        record.committed === index < committed,
    )
  );
}
