import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from './evidence.ts';
const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const gatePath = process.argv[2]!;
const gate = JSON.parse(readFileSync(gatePath, 'utf8'));
assert.equal(gate.status, 'PASS'); assert.deepEqual(gate.changedInputs, []);
for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) assert.equal(hashFile(p), h, p);
const root = gate.cases[0].details.output as string;
const appRoot = gate.cases[0].details.appRoot as string;
const inputs = new Set([process.argv[1]!, gatePath, 'package-lock.json', require.resolve('source-map-js')]);
for (const p of readdirSync(dirname(require.resolve('source-map-js')), { recursive: true, withFileTypes: true })) if (p.isFile()) inputs.add(resolve(p.parentPath, p.name));
const maps = new Map<string, InstanceType<typeof SourceMapConsumer>>();
function frame(line: string) {
  const match = line.match(/(file:\/\/\/.*?):(\d+):(\d+)\)?$/);
  if (!match) return { generated: line, source: null };
  const bundle = fileURLToPath(match[1]!);
  if (!bundle.toLowerCase().startsWith(resolve(appRoot, 'dist/electron').toLowerCase())) return { generated: line, source: null };
  const path = bundle + '.map'; if (!existsSync(path)) return { generated: line, source: null };
  inputs.add(bundle); inputs.add(path);
  let consumer = maps.get(path);
  if (!consumer) { consumer = new SourceMapConsumer(JSON.parse(readFileSync(path, 'utf8'))); maps.set(path, consumer); }
  const mapped = consumer.originalPositionFor({ line: Number(match[2]), column: Number(match[3]) - 1 });
  const source = mapped.source ? resolve(dirname(path), mapped.source) : null;
  if (source && existsSync(source)) { inputs.add(source); assert.equal(readFileSync(source, 'utf8'), consumer.sourceContentFor(mapped.source)); }
  return { generated: line, source: source ? { path: source, line: mapped.line, column: mapped.column, name: mapped.name } : null };
}
const phases = [];
for (let cycle = 0; cycle < 6; cycle++) for (const phase of ['startup', 'steady-first', 'scale', 'steady-second', 'closed']) {
  const path = resolve(root, `event-work-${phase}-${cycle}.json`); inputs.add(path);
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(raw.overflow, false);
  const rows = raw.rows.map((r: { calls: number; stack: string; targets: number[] }) => ({ ...r, frames: r.stack.split('\n').map(frame) }));
  phases.push({ cycle, phase, calls: rows.reduce((n: number, r: { calls: number }) => n + r.calls, 0), rows });
}
const totals = new Map<string, number>();
for (const p of phases.filter(p => p.phase.startsWith('steady'))) for (const row of p.rows) {
  const key = JSON.stringify([row.operation, row.event, row.targetKind]); totals.set(key, (totals.get(key) ?? 0) + row.calls);
}
const result = { identity: 'r16-native-event-work-analysis/1', status: 'ANALYZED', qualification: 'NOT_RUN',
  phases, steadyTotals: [...totals].map(([key, calls]) => ({ key: JSON.parse(key), calls })),
  scope: 'Successful main-world calls/assignments only, not active registrations or retained bytes. Stack capture perturbs allocation. Isolated-world listeners,once/abort retirement and duplicate-add semantics remain outside counting.',
  hashes: Object.fromEntries([...inputs].map(p => [p, hashFile(p)])) };
const path = resolve(root, 'event-work-analysis.json'); writeFileSync(path, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ path, steadyTotals: result.steadyTotals, mappedFirstCallsites: [...new Set(phases.flatMap(p => p.rows.map((r: { frames: Array<{ source: unknown }> }) => JSON.stringify(r.frames[0]?.source))))] }));
