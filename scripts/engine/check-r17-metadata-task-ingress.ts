import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { parseChangeSetPreview, startChangeSetPreview } from '../../studio/workspace/changesets/preview-task.ts';
import { runEngineGate } from './evidence.ts';
const base = resolve('artifacts/engine-functional/r17-metadata-task-ingress'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), service = join(out, 'owned-service');
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = service;
const input = { kind: 'changeset-preview' as const, requestId: 'r17-metadata-task-ingress', projectRoot: out, kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'), proposal: { summary: 'x'.repeat(262144), operations: [{ command: 'project.file.create', input: { path: 'notes/new.txt', content: 'never transported' } }] } };
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const before = readdirSync(out);
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-metadata-task-ingress', 'ACTUAL_SHARED_TASK_PARSE_AND_START_METADATA_ADMISSION', [{ id: 'real-shared-task-ingress-and-start-reject-metadata-before-admission', run() {
  assert.throws(() => parseChangeSetPreview(input, resolve('target/debug/game-runtime.exe')), { code: 'CHANGESET_METADATA_BUDGET_EXCEEDED' });
  assert.throws(() => startChangeSetPreview(input), { code: 'CHANGESET_METADATA_BUDGET_EXCEEDED' });
  assert.deepEqual(readdirSync(out), before);
  return { actualParseAndStart: true, newServiceOrScratchEntries: 0, rejectionCode: 'CHANGESET_METADATA_BUDGET_EXCEEDED' };
} }], [process.argv[1]!, 'docs/design/R17-CHANGESET-METADATA-CONTRACT-v1.json', ...Object.keys(deps.metafile!.inputs)]);
