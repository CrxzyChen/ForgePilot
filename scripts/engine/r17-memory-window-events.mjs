import { appendFileSync, writeFileSync } from 'node:fs';

// Optional observer metadata only. Never wait for a sampler or alter actor work.
export function memoryWindowEvents(path, mode) {
  if (!path) return () => {};
  if (!['source', 'bundled'].includes(mode)) throw Error('MEMORY_WINDOW_MODE');
  writeFileSync(path, '', { flag: 'wx' });
  let sequence = 0;
  let open;
  const seen = new Set();
  return (boundary, label) => {
    const beforeUnixMs = Date.now();
    const monotonicNs = process.hrtime.bigint().toString();
    const { preset, phase, direction, block } = label;
    if (!['2d', '3d', 'mixed'].includes(preset) || !['warm', 'measured'].includes(phase) ||
        !['forward', 'restore'].includes(direction) || !Number.isInteger(block) ||
        block < 0 || block >= (phase === 'warm' ? 1 : 3)) throw Error('MEMORY_WINDOW_LABEL');
    const key = `${preset}/${phase}/${direction}/${block}`;
    if (boundary === 'begin') {
      if (open || seen.has(key)) throw Error('MEMORY_WINDOW_DUPLICATE_OR_OVERLAP');
      open = key;
    } else if (boundary === 'end') {
      if (open !== key) throw Error('MEMORY_WINDOW_UNMATCHED_END');
      seen.add(key); open = undefined;
    } else throw Error('MEMORY_WINDOW_BOUNDARY');
    if (sequence >= 48) throw Error('MEMORY_WINDOW_CAPACITY');
    appendFileSync(path, JSON.stringify({ identity: 'r17-memory-window-event/1', sequence: sequence++,
      mode, preset, phase, direction, block, boundary, operations: 8,
      beforeUnixMs, afterUnixMs: Date.now(), monotonicNs }) + '\n');
  };
}
