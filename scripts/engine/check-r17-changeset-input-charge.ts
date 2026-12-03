import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { assertChangeSetProposalBudget, CHANGESET_ADMISSION_BUDGET } from '../../studio/workspace/changesets/proposal-admission.ts';
import { parseChangeSetPreview, startChangeSetPreview } from '../../studio/workspace/changesets/preview-task.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-changeset-input-charge'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const limit = CHANGESET_ADMISSION_BUDGET.inputBytes;
const proposal = (input: Record<string, unknown>) => ({ summary: 'R17 JSON input charge', operations: [{ command: 'project.file.create', input }] });
const probes: Array<Record<string, unknown>> = [
  {}, { unicode: 'é汉😀' }, { escaped: '"\\\b\t\n\f\r\u0000\u001f' },
  { surrogates: '\ud800 x \udc00' }, { numbers: [-0, NaN, Infinity, -Infinity, 1e21, 1e-7] },
  { skipped: undefined, holes: Array(2), values: [undefined, null, true, false] },
  { nested: [{ object: { 'é"\\': '汉' }, array: [] }], empty: {} },
  { first: { repeated: 'é😀' }, second: { repeated: 'é😀' } },
];
const shared = { repeated: 'z'.repeat(limit / 2) };
const dependencies = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const observations: unknown[] = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-input-charge', 'JSON_UTF8_ESCAPES_ALIAS_CYCLES_AND_REAL_PRETRANSPORT_GUARD', [
  { id: 'actual-json-utf8-inclusive-boundaries', run() {
    for (const [index, probe] of probes.entries()) {
      const input = { ...probe, padding: '' };
      const baseBytes = Buffer.byteLength(JSON.stringify(input));
      input.padding = 'x'.repeat(limit - baseBytes);
      assert.equal(Buffer.byteLength(JSON.stringify(input)), limit);
      assert.doesNotThrow(() => assertChangeSetProposalBudget(proposal(input)));
      input.padding += 'x';
      assert.equal(Buffer.byteLength(JSON.stringify(input)), limit + 1);
      assert.throws(() => assertChangeSetProposalBudget(proposal(input)), { code: 'CHANGESET_INPUT_BUDGET_EXCEEDED' });
      observations.push({ index, baseBytes, exactBytesAccepted: limit, overBytesRejected: limit + 1 });
    }
    return { jsonVectors: probes.length, inclusiveBoundaryPairs: probes.length, actualMeasurement: 'Buffer.byteLength(JSON.stringify(input))' };
  } },
  { id: 'keys-multibyte-and-repeated-aliases-are-charged', run() {
    for (const input of [
      { ['x'.repeat(limit)]: 0 },
      { multibyte: 'é'.repeat(limit / 2) },
      { first: shared, second: shared },
    ]) {
      assert(Buffer.byteLength(JSON.stringify(input)) > limit);
      assert.throws(() => assertChangeSetProposalBudget(proposal(input)), { code: 'CHANGESET_INPUT_BUDGET_EXCEEDED' });
    }
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    for (const input of [cycle, { date: new Date(0) }, { integer: BigInt(1) }, { map: new Map() }])
      assert.throws(() => assertChangeSetProposalBudget(proposal(input)), { code: 'CHANGESET_ARGUMENT_INVALID' });
    return { oversize: 3, invalid: 4, sharedReferenceChargedTwice: true };
  } },
  { id: 'real-task-ingress-and-start-reject-before-admission', run() {
    const input = { kind: 'changeset-preview' as const, requestId: 'r17-budget-check', projectRoot: out, kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'), proposal: proposal({ first: shared, second: shared }) };
    assert.throws(() => parseChangeSetPreview(input, resolve('target/debug/game-runtime.exe')), { code: 'CHANGESET_INPUT_BUDGET_EXCEEDED' });
    assert.throws(() => startChangeSetPreview(input), { code: 'CHANGESET_INPUT_BUDGET_EXCEEDED' });
    return { serviceIngressRejected: true, taskStartRejected: true, sourceWrites: 0 };
  } },
], [process.argv[1]!, 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', ...Object.keys(dependencies.metafile!.inputs)], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ observations, qualification: 'NOT_RUN' }, null, 2)); return [path]; });
