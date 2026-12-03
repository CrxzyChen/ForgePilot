import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = process.argv[2] ?? 'docs/testing/R17-DIAGNOSTIC-BUDGET-ENTRIES-v1.json';
const profile = readJson(profilePath), fixture = readJson(profile.fixture);
const prepared = readJson(profile.preparedDelivery);
const delivery = { ...prepared.sources, ...prepared.copied, ...prepared.hashes };
for (const [path, hash] of Object.entries(delivery)) assert.equal(hashFile(path), hash, path);
assert.deepEqual(fixture.presets.map(seed => seed.preset), profile.presets);
const base = resolve('artifacts/engine-functional/r17-diagnostic-budget-entries');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), rows = [], artifacts = [];
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const inputs = new Set([process.argv[1], profilePath, ...profile.contracts, profile.originalActor, profile.fixture, profile.preparedDelivery, process.execPath, 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...Object.keys(delivery), ...Object.keys(deps.metafile.inputs)]);
const jobs = fixture.presets.flatMap(seed => profile.entries.map(entry => {
  const root = join(out, seed.preset, entry); mkdirSync(root, { recursive: true });
  const expectedHashes = { ...seed.sourceHashes };
  for (const [path, hash] of Object.entries(seed.sourceHashes)) {
    const from = join(seed.root, path), target = join(root, path);
    assert.equal(hashFile(from), hash); inputs.add(from);
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(from, target); inputs.add(target);
  }
  for (const [path, count] of [[profile.largePath, profile.largeRepetitions], [profile.smallPath, profile.smallRepetitions]]) {
    const target = join(root, path); writeFileSync(target, profile.sourceUnit.repeat(count));
    inputs.add(target); expectedHashes[path] = hashFile(target);
  }
  return { root, seed, entry, expectedHashes };
}));
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, profile: profilePath, qualification: 'NOT_RUN', formalAdmission: false }, null, 2) + '\n');
inputs.add(preactor); artifacts.push(preactor);
const observations = join(out, 'observations.json'); artifacts.push(observations);
const flush = () => writeFileSync(observations, JSON.stringify(rows, null, 2) + '\n');
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'diagnostic-budget-entries', 'BASELINE', jobs.map(({ root, seed, entry, expectedHashes }) => ({ id: `${seed.preset}/${entry}`, async run() {
  const row = { preset: seed.preset, entry, root, expectedHashes, requests: [] }; rows.push(row);
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(prepared.applicationRoot, 'bin/kernelctl.exe') });
  const wire = join(root, 'wire.jsonl');
  const client = entry === 'human-service' ? null : measurementClient(root, wire, entry, prepared, profile, join(root, 'compute'));
  if (client) artifacts.push(wire, wire + '-launch.json');
  async function call(args) {
    let response;
    if (client) {
      const result = (await client.call('diagnostics.list', args)).reply.result;
      response = result.isError ? { error: result.structuredContent } : { value: result.structuredContent };
    } else {
      try { response = { value: registry.execute('diagnostics.list', args).data }; }
      catch (error) { response = { error: commandError(error) }; }
    }
    row.requests.push({ args, ...response }); return response;
  }
  try {
    const aggregate = await call({}), selected = await call({ path: profile.largePath });
    for (const result of [aggregate, selected]) {
      assert.equal(result.error?.code, 'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED');
      assert.deepEqual(result.error.details, { path: profile.largePath, maxReturnedDiagnosticBytes: profile.maxReturnedDiagnosticBytes });
    }
    const fresh = await call({ path: profile.smallPath });
    assert.equal(fresh.value.length, profile.expectedSmallRows);
    assert.deepEqual(fresh.value, registry.execute('diagnostics.list', { path: profile.smallPath }).data);
    assert(Buffer.byteLength(JSON.stringify(fresh.value)) <= profile.maxReturnedDiagnosticBytes);
    if (client) {
      for (const path of [123, '']) assert.equal((await call({ path })).error?.code, 'ENGINE_MCP_ARGUMENT_INVALID');
    }
    const repeated = await call({ path: profile.smallPath });
    assert.deepEqual(repeated.value, fresh.value);
    for (const [path, hash] of Object.entries(expectedHashes)) assert.equal(hashFile(join(root, path)), hash);
    row.sourceUnchanged = true; row.status = 'PASS';
    return { structuredBudgetRejects: 2, freshRows: fresh.value.length, repeatedRows: repeated.value.length, invalidMcpArguments: client ? 2 : 0, sourceUnchanged: true };
  } catch (error) { row.status = 'FAIL'; row.assertion = String(error.stack ?? error); throw error; }
  finally { try { registry.dispose(); if (client) await client.close(); } finally { flush(); } }
} })), [...inputs], () => artifacts);
