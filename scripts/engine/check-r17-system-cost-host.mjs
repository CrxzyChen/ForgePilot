import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { validNativeSystemCost } from '../../studio/runtime-host/native-system-cost.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const contract = 'docs/design/R17-SYSTEM-COST-OBSERVATION-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson(fixturePath), base = resolve('artifacts/engine-functional/r17-system-cost-host');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), rows = [];
const observations = join(out, 'observations.json');
const deps = await build({ entryPoints: [process.argv[1]], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const files = new Set([process.argv[1], contract, fixturePath, process.execPath, ...Object.keys(deps.metafile.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/game-runtime.exe', backend.imageInspectorExecutable, backend.uiFontPath]);
for (const seed of fixture.presets) for (const [path, hash] of Object.entries(seed.sourceHashes)) {
  const source = join(seed.root, path); assert.equal(hashFile(source), hash); files.add(source);
}
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, contract, presets: fixture.presets.map(s => s.preset), ticksPerMode: 24, seed: 1701, qualification: 'NOT_RUN', formalAdmission: false }, null, 2) + '\n'); files.add(preactor);
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'system-cost-host', 'BASELINE', fixture.presets.map(seed => ({ id: `${seed.preset}/system-cost-state-parity`, async run() {
  const row = { preset: seed.preset, root: seed.root, modes: [], corruptionControls: [] }; rows.push(row);
  let reference;
  try {
    const definition = prepareNativeProjectDefinition(seed.root, undefined, backend);
    const sources = new Map(definition.command.modules.map(m => [m.id, m.source]));
    const systems = new Map(definition.command.systems.map(s => [s.id, s.module]));
    for (const enabled of [false, true]) {
      const session = await NativeProjectSession.open(seed.root, resolve('target/debug/game-runtime.exe'), { observe: false, render: false, observeSystemCost: enabled, seed: 1701, compilerBackend: backend });
      const mode = { enabled, receipts: [] }; row.modes.push(mode);
      try {
        for (let batch = 0; batch < 3; batch++) {
          const frames = Array.from({ length: 8 }, (_, i) => [{ action: 'input:neutral', phase: 'value', value: (batch * 8 + i) % 5 }]);
          const receipt = await session.advance(frames); mode.receipts.push(receipt);
          assert.equal(receipt.failure, null); assert.equal(receipt.next_tick, (batch + 1) * 8);
          if (!enabled) assert.equal(receipt.system_cost, undefined);
          else {
            const cost = receipt.system_cost;
            assert.equal(cost.complete, true); assert.equal(cost.dropped_records, 0);
            assert(cost.records.length >= 8);
            for (const record of cost.records) {
              assert.equal(record.module_id, systems.get(record.system_id));
              assert.equal(record.source, sources.get(record.module_id));
              assert.equal(record.call_succeeded, true);
            }
            const reject = (name, mutate) => {
              const changed = structuredClone(cost); mutate(changed);
              assert.equal(validNativeSystemCost(changed, true, receipt.start_tick, receipt.ticks.length, false), false, name);
              row.corruptionControls.push(`${batch}/${name}`);
            };
            reject('wrong-format', c => { c.format = 'unknown'; });
            reject('hidden-truncation', c => { c.dropped_records = 1; });
            reject('wrong-tick', c => { c.records[0].tick = receipt.next_tick; });
            reject('nonfinite-time', c => { c.records[0].elapsed_ms = Infinity; });
            reject('fabricated-update-calls', c => { c.records[0].phase = 'update'; c.records[0].callback_calls = 257; });
            reject('oversized-metadata', c => { c.records[0].source = 'x'.repeat(524289); });
            reject('unknown-public-handle', c => { c.records[0].pointer = 123; });
            assert.equal(validNativeSystemCost(cost, false, receipt.start_tick, 8, false), false);
          }
        }
        mode.components = (await session.observeNative(definition.command.components.map(([key]) => key))).components;
        await assert.rejects(session.checkpoint(), e => { mode.checkpointRefusal = e.code; return e.code === 'SDK_PHYSICS_SAVE_UNAVAILABLE'; });
        const authority = { ticks: mode.receipts.map(r => r.ticks), components: mode.components };
        if (!enabled) reference = authority; else assert.deepEqual(authority, reference);
      } finally { await session.close(); }
    }
    for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
    row.status = 'PASS';
    return { modes: 2, ticksPerMode: 24, systemRecords: row.modes[1].receipts.reduce((sum, r) => sum + r.system_cost.records.length, 0), selectedComponents: row.modes[1].components.length, corruptionControls: row.corruptionControls.length, sourceUnchanged: true, fullSolverState: 'UNAVAILABLE' };
  } catch (error) { row.status = 'FAIL'; row.error = String(error.stack ?? error); throw error; }
  finally { writeFileSync(observations, JSON.stringify(rows, null, 2) + '\n'); }
} })), [...files], () => [preactor, observations]);
