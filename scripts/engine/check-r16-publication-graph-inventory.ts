import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { build } from 'esbuild';
import { subscribeRuntimePublications } from '../../studio/workspace/runtime-publication-subscription.ts';
import type { RuntimePublicationDelivery } from '../../studio/workspace/native-runtime-controller-transport.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contractPath = 'docs/testing/R16-PUBLICATION-GRAPH-INVENTORY.json';
const entry = 'scripts/engine/check-r16-publication-graph-inventory.ts';
const base = resolve('artifacts/engine-functional/r16-publication-graph-inventory');
mkdirSync(base, { recursive: true });
if (!process.versions.electron) {
  const launch = mkdtempSync(join(base, 'launcher-'));
  const bundle = join(launch, 'inventory.mjs');
  await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent' });
  const electron = createRequire(import.meta.url)('electron') as string;
  const child = spawn(electron, [bundle], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', value => { stdout += value; });
  child.stderr.on('data', value => { stderr += value; });
  const code = await new Promise<number | null>((yes, no) => { child.once('error', no); child.once('close', yes); });
  writeFileSync(join(launch, 'process.json'), JSON.stringify({ code, stdout, stderr, electron, bundle }, null, 2));
  process.stdout.write(stdout); process.stderr.write(stderr); process.exit(code ?? 1);
}
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const receipt = JSON.parse(readFileSync(contract.capture, 'utf8'));
const packetFile = receipt.cases[0].details.packetFile as string;
const out = mkdtempSync(join(base, 'run-'));
const reportFile = join(out, 'inventory.json');
const deps = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });

function graph(value: unknown) {
  const seen = new Set<object>();
  const stack = [value];
  let arrays = 0, views = 0, buffers = 0, backingBytes = 0, edges = 0;
  while (stack.length) {
    const next = stack.pop();
    if (!next || typeof next !== 'object' || seen.has(next)) continue;
    seen.add(next);
    if (Array.isArray(next)) arrays++;
    if (ArrayBuffer.isView(next)) {
      views++; edges++; stack.push(next.buffer); continue;
    }
    if (next instanceof ArrayBuffer) {
      buffers++; backingBytes += next.byteLength; continue;
    }
    for (const key of Object.keys(next)) {
      const descriptor = Object.getOwnPropertyDescriptor(next, key)!;
      assert.ok(Object.hasOwn(descriptor, 'value'), 'Inventory must not invoke accessors');
      if (descriptor.value && typeof descriptor.value === 'object') edges++;
      stack.push(descriptor.value);
    }
  }
  return { objects: seen.size, arrays, views, buffers, backingBytes, edges };
}
const measure = (value: unknown) => ({ serializedBytes: serialize(value).byteLength, ...graph(value) });
let packets: RuntimePublicationDelivery[] = [];
await runEngineGate('R16', contract.identity, 'publication-graph-inventory', 'HISTORICAL_CAPTURE_CURRENT_DECODER_GRAPH_VOLUME_NOT_ALLOCATION_OR_RSS', [
  { id: contract.cases[0], run() {
    assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
    assert.equal(hashFile(packetFile), receipt.artifactHashes[packetFile]);
    packets = JSON.parse(readFileSync(packetFile, 'utf8')).map((p: string) => deserialize(Buffer.from(p, 'base64')));
    assert.equal(packets.length, 128);
    assert.equal(receipt.cases[0].details.rows.length, packets.length);
    packets.forEach((p, i) => {
      const expected = receipt.cases[0].details.rows[i];
      assert.deepEqual({ version: p.version, render: p.render.kind, status: p.runtime.status, tick: p.runtime.tick },
        { version: expected.version, render: expected.render, status: expected.status, tick: expected.tick });
    });
    return { packets: packets.length, packetFile, currentCapture: false };
  } },
  { id: contract.cases[1], run() {
    assert.equal(packets.length, 128);
    const states: RuntimeSessionSummary[] = [];
    let receive: ((p: RuntimePublicationDelivery) => void) | undefined;
    let refreshes = 0, unsubscribed = 0;
    const stop = subscribeRuntimePublications(listener => { receive = listener; return () => { unsubscribed++; }; },
      async () => { refreshes++; }, value => states.push(value));
    for (const packet of packets) receive!(structuredClone(packet));
    assert.equal(states.length, packets.length); assert.equal(refreshes, 1);
    stop(); assert.equal(unsubscribed, 1);
    receive!(structuredClone(packets[0])); assert.equal(states.length, 128);
    const rows = states.map((state, index) => {
      assert.deepEqual(deserialize(serialize(state)), state);
      return { index, status: state.status, tick: state.tick, render: packets[index]!.render.kind,
        publication: measure(packets[index]), callback: measure(state),
        fields: Object.fromEntries(Object.entries(state).map(([key, value]) => [key, measure(value)])) };
    });
    const fields = new Map<string, { appearances: number; serializedBytes: number; objects: number }>();
    for (const row of rows) for (const [key, value] of Object.entries(row.fields)) {
      const sum = fields.get(key) ?? { appearances: 0, serializedBytes: 0, objects: 0 };
      sum.appearances++; sum.serializedBytes += value.serializedBytes; sum.objects += value.objects; fields.set(key, sum);
    }
    const report = { scope: contract.limits, versions: process.versions, packets: rows.length, refreshes, unsubscribed,
      totals: rows.reduce((sum, row) => ({ publicationBytes: sum.publicationBytes + row.publication.serializedBytes,
        callbackBytes: sum.callbackBytes + row.callback.serializedBytes, callbackObjects: sum.callbackObjects + row.callback.objects }),
      { publicationBytes: 0, callbackBytes: 0, callbackObjects: 0 }),
      fields: Object.fromEntries([...fields].sort((a, b) => b[1].serializedBytes - a[1].serializedBytes)), rows };
    writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
    return { inventory: reportFile, totals: report.totals, fields: report.fields, roundTrips: rows.length };
  } },
  { id: contract.cases[2], run() {
    const shared = { leaf: 1 }, root = { left: shared, right: shared };
    assert.equal(graph(root).objects, 2); assert.equal(graph(root).edges, 2);
    const cycle: { self?: object } = {}; cycle.self = cycle; assert.equal(graph(cycle).objects, 1);
    const backing = new ArrayBuffer(32), views = [new Uint8Array(backing), new DataView(backing)];
    assert.deepEqual(graph(views), { objects: 4, arrays: 1, views: 2, buffers: 1, backingBytes: 32, edges: 4 });
    const restored = deserialize(serialize(root)); assert.equal(restored.left, restored.right); assert.notEqual(restored.left, shared);
    const accessor = Object.defineProperty({}, 'x', { enumerable: true, get() { throw Error('INVOKED'); } });
    assert.throws(() => graph(accessor), /Inventory must not invoke accessors/);
    return { controls: ['shared-reference', 'cycle', 'shared-backing-store', 'serialization-alias', 'accessor-rejected'], noRSSClaim: true };
  } },
], [...Object.keys(deps.metafile.inputs), process.argv[1]!, process.execPath, contractPath, contract.capture, packetFile], () => existsSync(reportFile) ? [reportFile] : []);
