import assert from 'node:assert/strict';
import { cpSync, readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const baseline = process.argv.includes('--baseline');
const contract = 'docs/development/contracts/N08-PUBLICATION-MEMBERSHIP-REUSE.json', spec = JSON.parse(readFileSync(contract, 'utf8'));
const before = JSON.parse(readFileSync(spec.before, 'utf8')), frozen = before.sources[0];
assert.equal(hashFile(frozen.snapshot), frozen.sha256);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/publication-membership-check-')), root = join(out, 'fixture');
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/prepared.json', prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [p, h] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(p), h);
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/fixture/mixed'), root, {recursive: true});
const modules = [], files = [], sources = new Set();
for (const [index, path] of [frozen.snapshot, frozen.source].entries()) {
  let code = readFileSync(path, 'utf8');
  const replace = (a, b) => { assert.equal(code.split(a).length, 2); code = code.replace(a, b); };
  replace('base[key].map(item => item.id)', 'base[key].map(item => { __work.baseIds++; return item.id; })');
  replace('const membership = new Set(order);', '__work.memberships++; const membership = new Set(order);');
  code += '\nlet __work={baseIds:0,memberships:0}; export function drainWork(){const v=__work;__work={baseIds:0,memberships:0};return v;}\nexport {packRuntimeControllerPublication} from "./native-runtime-controller-transport.ts";\n';
  const generated = join(out, `projection-${index}.mjs`);
  const built = await build({stdin: {contents: code, loader: 'ts', resolveDir: resolve(dirname(frozen.source))}, bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: generated, metafile: true, logLevel: 'silent'});
  Object.keys(built.metafile.inputs).filter(p => p !== '<stdin>').forEach(p => sources.add(p));
  modules.push(await import(pathToFileURL(generated).href)); files.push(generated);
}
const deps = await build({entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outdir: join(out, 'unused'), write: false, metafile: true, logLevel: 'silent'});
const executable = resolve('target/debug/game-runtime.exe'); let captured;
function receiver(api, initial, ownership = 'message-port-transfer/1') {
  const own = api.createRuntimeRenderPayloadOwner(ownership);
  const state = api.applyRuntimePublication(undefined, structuredClone(initial), ownership);
  state.renderSnapshot.payload = own(state.renderSnapshot.payload);
  return {state, own};
}
await runEngineGate('N08', 'engine-product-development/1', baseline ? 'publication-membership-baseline' : 'publication-membership-reuse', baseline ? 'BASELINE' : 'EXACT_PRIVATE_MEMBERSHIP_WORK_NOT_PERFORMANCE_QUALIFICATION', [
  {id: 'actual-worker32commits-original-full-values-and-exact-private-base-membership-work', async run() {
    const host = await NativeSessionHost.open(root, executable, {render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1'});
    const actors = modules.map(api => ({api, encoder: new api.RuntimePublicationEncoder('immutable-transport'), own: api.createRuntimeRenderPayloadOwner('message-port-transfer/1'), decoded: undefined}));
    const rows = [];
    try {
      for (let tick = 0; tick <= 32; tick++) {
        if (tick) assert.equal((await host.advanceSummary([[]])).failure, null);
        const identity = host.identity, expected = {status: 'running', sessionId: identity.session, executionRevision: identity.revision, generation: 1, sequence: tick, tick, seed: 1801, durationMs: null, stateHash: null, renderSnapshot: host.renderSnapshot(1, tick)};
        if (!tick) captured = {initial: {version: 'runtime-publication/1', runtime: {...expected, renderSnapshot: undefined}, render: {kind: 'replace', snapshot: structuredClone(expected.renderSnapshot)}}};
        const work = [];
        for (const actor of actors) {
          const publication = actor.encoder.encode(expected), delivery = structuredClone(actor.api.packRuntimeControllerPublication(publication));
          actor.api.drainWork();
          actor.decoded = actor.api.applyRuntimePublication(actor.decoded, delivery, 'message-port-transfer/1');
          actor.decoded.renderSnapshot.payload = actor.own(actor.decoded.renderSnapshot.payload);
          work.push(actor.api.drainWork());
          assert.deepEqual(structuredClone(actor.decoded), structuredClone(expected));
          if (tick) assert.equal(publication.render.patch.drawables.changed.length, 0);
        }
        rows.push({tick, work});
      }
    } finally { await host.close('retire-compiler'); await NativeSessionHost.shutdownIdleWorkers(); }
    assert(Object.values(host.residency).every(v => v === 0));
    const totals = [0, 1].map(i => rows.reduce((sum, row) => ({baseIds: sum.baseIds + row.work[i].baseIds, memberships: sum.memberships + row.work[i].memberships}), {baseIds: 0, memberships: 0}));
    assert.deepEqual(totals[0], {baseIds: 37312, memberships: 128});
    assert.deepEqual(totals[1], baseline ? totals[0] : {baseIds: 1166, memberships: 4});
    const path = join(out, 'rows.json'); writeFileSync(path, JSON.stringify(rows, null, 2)); files.push(path);
    return {nativeTicks: 32, drawables: 1153, allOriginalValuesEqual: true, totals, rows: path, residency: host.residency};
  }},
  {id: 'private-unproved-invalid-bases-dirty-patches-order-identity-and-recovery', run() {
    const outcomes = [];
    for (const api of modules) {
      const fresh = () => receiver(api, captured.initial);
      const delta = (state, change = {}) => {
        const {payload, ...snapshot} = state.renderSnapshot;
        return {version: 'runtime-publication/3', runtime: {...state, renderSnapshot: undefined, sequence: state.sequence + 1}, render: {kind: 'delta', baseSequence: state.sequence, snapshot: {...snapshot, sequence: state.sequence + 1}, patch: {activeSceneId: payload.activeSceneId, cameras: {changed: []}, drawables: {changed: []}, lights: {changed: []}, resources: {changed: []}, controller: payload.controller, ...change}}};
      };
      let rejected = 0;
      for (const mutate of [p => p.drawables[0].id = '', p => p.drawables[1].id = p.drawables[0].id]) {
        const initial = structuredClone(captured.initial); mutate(initial.render.snapshot.payload);
        const {state} = receiver(api, initial);
        for (let retry = 0; retry < 2; retry++) {
          assert.throws(() => api.applyRuntimePublication(state, delta(state), 'message-port-transfer/1'), /RUNTIME_RENDER_DELTA_ENTRIES/); rejected++;
        }
      }
      const current = fresh(), own = current.own; let state = current.state;
      state = api.applyRuntimePublication(state, delta(state), 'message-port-transfer/1'); state.renderSnapshot.payload = own(state.renderSnapshot.payload);
      const beforeValue = structuredClone(state), id = state.renderSnapshot.payload.drawables[0].id;
      for (const mutate of [
        d => d.render.patch.drawables.changed = {},
        d => d.render.patch.drawables.changed = [{id: 'render:unknown'}],
        d => d.render.patch.drawables.changed = [{id}, {id}],
        d => d.render.patch.drawables.order = [id, id],
        d => d.render.patch.drawables.order = [''],
        d => d.render.baseSequence--,
        d => d.runtime.tick++,
      ]) {
        const bad = structuredClone(delta(state)); mutate(bad);
        assert.throws(() => api.applyRuntimePublication(state, bad, 'message-port-transfer/1')); assert.deepEqual(structuredClone(state), beforeValue); rejected++;
      }
      const order = state.renderSnapshot.payload.drawables.map(row => row.id).reverse();
      state = api.applyRuntimePublication(state, delta(state, {drawables: {changed: [], order}}), 'message-port-transfer/1'); state.renderSnapshot.payload = own(state.renderSnapshot.payload);
      assert.deepEqual(state.renderSnapshot.payload.drawables.map(row => row.id), order);
      api.drainWork(); state = api.applyRuntimePublication(state, delta(state), 'message-port-transfer/1');
      const work = api.drainWork(); assert(work.baseIds >= 1153); // New membership must receive first admission.
      outcomes.push({rejected, reorderedBaseAdmission: true});
    }
    assert.deepEqual(outcomes[0], outcomes[1]); return outcomes[1];
  }},
  {id: 'generic-mutable-and-shallow-frozen-bases-still-revalidate-every-time', run() {
    const totals = [];
    for (const api of modules) {
      let rejected = 0;
      for (const frozenOuter of [false, true]) {
        const state = api.applyRuntimePublication(undefined, structuredClone(captured.initial));
        const payload = state.renderSnapshot.payload;
        if (frozenOuter) Object.freeze(payload.drawables);
        const make = () => {const {payload: _p, ...snapshot} = state.renderSnapshot; return {version: 'runtime-publication/3', runtime: {...state, renderSnapshot: undefined, sequence: 1}, render: {kind: 'delta', baseSequence: 0, snapshot: {...snapshot, sequence: 1}, patch: {activeSceneId: payload.activeSceneId, cameras: {changed: []}, drawables: {changed: []}, lights: {changed: []}, resources: {changed: []}, controller: payload.controller}}};};
        api.applyRuntimePublication(state, make());
        payload.drawables[0].id = '';
        assert.throws(() => api.applyRuntimePublication(state, make()), /RUNTIME_RENDER_DELTA_ENTRIES/); rejected++;
      }
      totals.push(rejected);
    }
    assert.deepEqual(totals, [2, 2]); return {genericCases: 2, originalChecksPreserved: true};
  }},
], [...new Set([...Object.keys(deps.metafile.inputs), ...sources, frozen.source, frozen.snapshot, contract, spec.before, preparedPath, executable, ...Object.keys(prepared.projectHashes), ...readdirSync(root, {recursive: true, withFileTypes: true}).filter(row => row.isFile()).map(row => join(row.parentPath, row.name))])], () => files);
