import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {build} from 'esbuild';
import {coldBuildClient} from './r17-cold-build-client.mjs';
import {hashFile, readJson, runEngineGate} from './evidence.ts';

const profilePath = 'docs/testing/R17-CURRENT-COLD-BUILD-FUNCTIONAL-v1.json';
const profile = readJson(profilePath), fixture = readJson(profile.fixture), prepared = readJson(profile.preparedDelivery);
const prior = readJson(profile.buildPhaseGate);
assert.equal(prior.status, 'PASS');
const priorRaw = readJson(Object.keys(prior.artifactHashes).find(path => path.endsWith('observations.json')));
const delivery = {...prepared.sources, ...prepared.copied, ...prepared.hashes};
for (const [path, hash] of Object.entries(delivery)) assert.equal(hashFile(path), hash, path);
const base = resolve('artifacts/engine-functional/r17-current-cold-build-functional');
mkdirSync(base, {recursive: true});
const out = mkdtempSync(join(base, 'run-')), artifacts = [], rows = [];
const raw = join(out, 'observations.json');
artifacts.push(raw);
const flush = () => writeFileSync(raw, JSON.stringify(rows, null, 2) + '\n');
const deps = await build({entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent'});
const inputs = [process.argv[1], profilePath, profile.fixture, profile.preparedDelivery, profile.buildPhaseGate, ...Object.keys(delivery), ...Object.keys(deps.metafile.inputs)];
for (const seed of fixture.presets) for (const [path, hash] of Object.entries(seed.sourceHashes)) {
  assert.equal(hashFile(join(seed.root, path)), hash);
  inputs.push(join(seed.root, path));
}
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'current-cold-build-functional', 'FRESH_PROCESS_BUILD_FUNCTIONAL_PARITY_NOT_LATENCY_QUALIFICATION', fixture.presets.map(seed => ({
  id: `P88-02-C4/${seed.preset}/fresh-process-build`, async run() {
    const root = join(out, seed.preset, 'project');
    for (const path of Object.keys(seed.sourceHashes)) {
      const target = join(root, path); mkdirSync(dirname(target), {recursive: true}); copyFileSync(join(seed.root, path), target);
    }
    const wire = join(out, seed.preset, 'wire.jsonl');
    artifacts.push(wire, wire + '-launch.json', wire + '-exit.json');
    const row = {preset: seed.preset, root, qualification: 'NOT_RUN', formalAdmission: false}; rows.push(row);
    const client = coldBuildClient(root, wire, profile.entry, prepared, profile, join(out, seed.preset, 'compute'));
    try {
      const response = await client.call('build.windows', {profile: profile.buildProfile});
      row.launchMs = response.launchMs; row.requestMs = response.ms; row.reply = response.reply;
      assert.equal(response.reply.id, 1);
      assert.equal(response.reply.result.isError, false);
      assert.equal(response.reply.result._meta, undefined);
      const report = response.reply.result.structuredContent;
      assert.equal(report.ok, true);
      assert.equal(hashFile(report.zipPath), report.zipSha256); artifacts.push(report.zipPath);
      for (const [path, hash] of Object.entries(report.files)) {
        assert.equal(hashFile(join(report.outputDirectory, path)), hash); artifacts.push(join(report.outputDirectory, path));
      }
      const reference = priorRaw.find(value => value.report && value.mode === 'default' && value.profile === 'development' && value.root.replaceAll('\\', '/').endsWith('/' + seed.preset + '/development/default'));
      assert(reference);
      assert.deepEqual(report.files, reference.report.files);
      assert.equal(report.reproducibleCoreHash, reference.report.reproducibleCoreHash);
      row.sourceUnchanged = Object.entries(seed.sourceHashes).every(([path, hash]) => hashFile(join(root, path)) === hash);
      assert.equal(row.sourceUnchanged, true);
      row.payloadParity = true;
      return {freshProcesses: 1, firstToolCall: 'build.windows', payloadParity: true, sourceUnchanged: true, numericalQualification: 'NOT_RUN'};
    } finally { try { row.exit = await client.close(); } finally { flush(); } }
  },
})), inputs, () => artifacts);
