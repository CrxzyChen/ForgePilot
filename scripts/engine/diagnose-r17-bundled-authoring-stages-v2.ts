import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { r17Operations } from './r17-authoring-fixture-v5.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { R17Fixture, R17BundledLaunch } from './r17-evidence-inputs.ts';
import type { StudioChangeSet } from '../../studio/contracts/commands/changesets.ts';
const [fixturePath, launchPath] = process.argv.slice(2); assert(fixturePath && launchPath);
const fixture = readJson<R17Fixture>(fixturePath), launch = readJson<R17BundledLaunch>(launchPath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/5'); assert.equal(launch.version, 'r17-bundled-authoring-launch/1');
for (const [path, hash] of Object.entries(launch.hashes)) assert.equal(hashFile(path), hash);
for (const [path, hash] of Object.entries(launch.sources)) assert.equal(hashFile(path), hash);
const base = resolve('artifacts/engine-functional/r17-authoring-stage-diagnostic'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const rows: Array<{ phase: string; slot: number; command: string; proposeMs: number; applyMs: number; totalMs: number; status: string }> = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-control-stage-diagnostic', 'BUNDLED_MCP_PROPOSE_APPLY_TIMING_DIAGNOSTIC_ONLY_NOT_PERFORMANCE_QUALIFICATION', [{ id: 'ordinary-bundled-two-stage-cost', async run() {
  for (const phase of ['warm', 'diagnostic']) {
    const root = join(out, phase); cpSync(fixture.presets[0].root, root, { recursive: true });
    const client = nativeMcpClient(root, undefined, process.execPath, { command: process.execPath, args: [launch.server, '--project', root], env: launch.env });
    try {
      await client.listTools();
      for (const [slot, operation] of r17Operations(root, '2d', 0).entries()) {
        const start = performance.now();
        const proposal = await client.call<StudioChangeSet>('change.propose', { summary: 'R17 ordinary stage timing', operations: [operation] });
        const proposed = performance.now(); assert.equal(proposal.status, 'awaitingApproval');
        const applied = await client.call<StudioChangeSet>('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash });
        const end = performance.now(); assert.equal(applied.status, 'applied');
        rows.push({ phase, slot: slot + 1, command: operation.command, proposeMs: proposed - start, applyMs: end - proposed, totalMs: end - start, status: 'PASS' });
      }
    } finally { await client.close(); }
  }
  assert.equal(rows.length, 16);
  return { rows: rows.length, diagnosticOperations: 8, fixedWarmOperations: 8, budgetAltered: false, noFullQualificationClaim: true };
} }], [process.argv[1]!, fixturePath, launchPath, ...launch.files, ...Object.keys(launch.sources)], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ rows, qualification: 'NOT_RUN' }, null, 2) + '\n'); return [path]; });
