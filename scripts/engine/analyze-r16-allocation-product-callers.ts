import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashFile } from './evidence.ts';

const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const receiptPath = process.argv[2]!;
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(path), hash, path);
const root = receipt.cases[0].details.output as string;
const appRoot = receipt.cases[0].details.appRoot as string;
const inputs = new Set([process.argv[1]!, receiptPath, 'package-lock.json', require.resolve('source-map-js')]);
for (const entry of readdirSync(dirname(require.resolve('source-map-js')), { recursive: true, withFileTypes: true }))
  if (entry.isFile()) inputs.add(resolve(entry.parentPath, entry.name));
type Frame = { url: string; functionName: string; scriptId: string; lineNumber: number; columnNumber: number };
type Node = { id: number; selfSize: number; callFrame: Frame; children: Node[] };
type At = { generated: Frame; source: { path: string; line: number; column: number; name: string | null } | null };
type Row = { id: number; parentIds: number[]; estimatedSelfBytes: number; self: At; owner: At | null; ownerId: number | null; kind: 'direct' | 'nearest-caller' | 'unattributed' };
const maps = new Map<string, InstanceType<typeof SourceMapConsumer>>();
function locate(frame: Frame): At {
  const at: At = { generated: frame, source: null };
  if (!frame.url || frame.lineNumber < 0 || frame.columnNumber < 0) return at;
  const bundle = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url;
  if (!bundle.toLowerCase().startsWith(resolve(appRoot, 'dist/electron').toLowerCase())) return at;
  const path = bundle + '.map'; if (!existsSync(path)) return at;
  inputs.add(bundle); inputs.add(path);
  let map = maps.get(path);
  if (!map) { map = new SourceMapConsumer(JSON.parse(readFileSync(path, 'utf8'))); maps.set(path, map); }
  const found = map.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (!found.source) return at;
  const source = resolve(dirname(path), found.source);
  assert(existsSync(source), 'Mapped source missing: ' + source);
  assert.equal(readFileSync(source, 'utf8'), map.sourceContentFor(found.source), 'Mapped source changed: ' + source);
  inputs.add(source);
  at.source = { path: source, line: found.line, column: found.column, name: found.name };
  return at;
}
const summaries = [];
for (const [role, name] of [['renderer', 'renderer-allocations-5.json'], ['main', 'main-allocations.json']] as const) {
  const path = resolve(root, name); inputs.add(path);
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const profile = raw.reply.profile as { head: Node; samples: Array<{ size: number; nodeId: number; ordinal: number }> };
  const rows: Row[] = [], seen = new Set<number>(), nodeLocations: Array<{ id: number; at: At }> = [];
  const owners = new Map<string, { source: string; directBytes: number; callerBytes: number; unattributedBytes: number; estimatedBytes: number }>();
  const callsites = new Map<string, { owner: At | null; estimatedBytes: number; directBytes: number; callerBytes: number; selfFunctions: Record<string, number> }>();
  const visible = (at: At) => !!at.source?.path.toLowerCase().startsWith(resolve('studio').toLowerCase() + sep);
  function visit(node: Node, parents: Array<{ id: number; at: At }>) {
    assert(!seen.has(node.id)); seen.add(node.id); assert(node.selfSize >= 0);
    const self = locate(node.callFrame); nodeLocations.push({ id: node.id, at: self });
    if (node.selfSize) {
      const direct = visible(self);
      const caller = parents.findLast(p => visible(p.at));
      const owner = direct ? self : caller?.at ?? null;
      const kind = direct ? 'direct' : caller ? 'nearest-caller' : 'unattributed';
      rows.push({ id: node.id, parentIds: parents.map(p => p.id), estimatedSelfBytes: node.selfSize,
        self, owner, ownerId: direct ? node.id : caller?.id ?? null, kind });
      const source = owner?.source?.path ?? owner?.generated.url ?? '(no-product-source-ancestor)';
      const group = owners.get(source) ?? { source, directBytes: 0, callerBytes: 0, unattributedBytes: 0, estimatedBytes: 0 };
      group.estimatedBytes += node.selfSize;
      group[kind === 'direct' ? 'directBytes' : kind === 'nearest-caller' ? 'callerBytes' : 'unattributedBytes'] += node.selfSize;
      owners.set(source, group);
      const key = JSON.stringify(owner);
      const site = callsites.get(key) ?? { owner, estimatedBytes: 0, directBytes: 0, callerBytes: 0, selfFunctions: Object.create(null) };
      site.estimatedBytes += node.selfSize;
      if (kind === 'direct') site.directBytes += node.selfSize;
      if (kind === 'nearest-caller') site.callerBytes += node.selfSize;
      const fn = node.callFrame.functionName || '(anonymous)';
      site.selfFunctions[fn] = (site.selfFunctions[fn] ?? 0) + node.selfSize;
      callsites.set(key, site);
    }
    for (const child of node.children) visit(child, [...parents, { id: node.id, at: self }]);
  }
  visit(profile.head, []);
  const estimatedBytes = rows.reduce((n, r) => n + r.estimatedSelfBytes, 0);
  assert.equal([...owners.values()].reduce((n, r) => n + r.estimatedBytes, 0), estimatedBytes);
  const ordinals = new Set<number>();
  for (const sample of profile.samples) { assert(seen.has(sample.nodeId) && sample.size > 0 && !ordinals.has(sample.ordinal)); ordinals.add(sample.ordinal); }
  summaries.push({ role, treeNodes: seen.size, samples: profile.samples.length, estimatedBytes,
    sampleWeightBytes: profile.samples.reduce((n, s) => n + s.size, 0),
    nodeLocations, byOwner: [...owners.values()].sort((a, b) => b.estimatedBytes - a.estimatedBytes),
    callsites: [...callsites.values()].sort((a, b) => b.estimatedBytes - a.estimatedBytes), rows });
}
const result = { identity: 'r16-allocation-product-ancestor/1', status: 'ANALYZED', qualification: 'NOT_RUN',
  receipt: receiptPath, appRoot,
  scope: 'Disjoint cumulative self-allocation samples. Each node assigned once to its own exact mapped studio source frame, otherwise nearest ancestor with an exact mapped studio source. Library/native allocation without a product ancestor stays separate. Caller attribution is contextual, not causality or product ownership. Native root without a caller stays unattributed. No inclusive-stack sum, retained bytes, RSS or leak inference.',
  summaries, hashes: Object.fromEntries([...inputs].map(path => [path, hashFile(path)])) };
const output = resolve(root, 'allocation-product-callers.json'); writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, summaries: summaries.map(s => ({ role: s.role, estimatedBytes: s.estimatedBytes, byOwner: s.byOwner.slice(0, 12), callsites: s.callsites.slice(0, 6) })) }));
