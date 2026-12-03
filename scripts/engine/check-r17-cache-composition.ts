import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { startChangeSetPreview } from '../../studio/workspace/changesets/preview-task.ts';
import { NATIVE_COMPILE_CACHE_LIMITS } from '../../studio/runtime-host/native-compile-cache.ts';

const baseline = process.argv.includes('--baseline');
const fixturePath =
  'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{
  presets: Array<{
    preset: string;
    root: string;
    sourceHashes: Record<string, string>;
  }>;
}>(fixturePath);
const seed = fixture.presets.find((p) => p.preset === '2d')!;
for (const [path, hash] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-cache-composition');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project'),
  storage = join(out, 'owned-service');
cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = storage;
const before = workspaceFingerprint(root);
const observations: unknown[] = [];
const deps = await build({
  entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
type Receipt = {
  available: boolean;
  activeProducers: number;
  maintenance: boolean;
  retention: string;
  retainedBytes: number;
  retainedFiles: number;
  hits: string;
  transientWrites: string;
};
async function preview(index: number) {
  const task = startChangeSetPreview({
    kind: 'changeset-preview',
    requestId: randomUUID(),
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    proposal: {
      summary: 'Neutral native cache composition regression',
      operations: [
        {
          command: 'scene.component.update',
          input: {
            scene: 'scenes/main.game.json',
            objectId: 'fixture:root',
            componentId: 'fixture:transform',
            data: { position: { x: 7 + index, y: 8 } },
          },
        },
      ],
    },
  });
  const result = await task.result;
  await task.closed;
  assert.equal(result.proposal.status, 'awaitingApproval');
  assert(result.proposal.files.length > 0);
  assert.equal(workspaceFingerprint(root), before);
  const owners = readdirSync(storage).filter((n) =>
    n.startsWith('fp-node-code-'),
  );
  assert.equal(owners.length, 1);
  const directory = join(storage, owners[0]!);
  const receipt = readJson<Receipt>(join(directory, '.status.json'));
  const files = readdirSync(join(directory, 'data'), {
    recursive: true,
    withFileTypes: true,
  }).filter((e) => e.isFile());
  const observation = {
    index,
    status: result.proposal.status,
    sourceUnchanged: true,
    receipt,
    nativeFiles: files.length,
  };
  observations.push(observation);
  assert.equal(receipt.available, true);
  assert.equal(receipt.activeProducers, 0);
  assert.equal(receipt.maintenance, false);
  assert.equal(receipt.retention, 'WITHIN_BUDGET');
  assert(
    receipt.retainedBytes > 0,
    'ordinary preview did not populate native cache',
  );
  assert(receipt.retainedBytes <= NATIVE_COMPILE_CACHE_LIMITS.bytes);
  assert.equal(receipt.retainedFiles, files.length);
  assert(files.length > 0 && files.length <= NATIVE_COMPILE_CACHE_LIMITS.files);
  assert.equal(receipt.hits, 'NOT_INSTRUMENTED');
  assert.equal(receipt.transientWrites, 'NOT_ENFORCED');
  return observation;
}
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-cache-composition',
  baseline ? 'BASELINE' : 'CURRENT_SOURCE_COMPOSITION_FUNCTIONAL_REGRESSION',
  [
    {
      id: 'ordinary-preview-populates-owned-native-cache',
      run: () => preview(0),
    },
    {
      id: 'subsequent-preview-keeps-source-and-bounded-retention',
      run: () => preview(1),
    },
  ],
  [
    process.argv[1]!,
    fixturePath,
    'docs/testing/R17-CACHE-COMPOSITION-REGRESSION-v1.json',
    'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json',
    'package-lock.json',
    process.execPath,
    ...Object.keys(deps.metafile!.inputs),
    ...Object.keys(seed.sourceHashes).map((p) => join(root, p)),
    ...[
      'kernelctl.exe',
      'ai-game-player.exe',
      'game-runtime.exe',
      'studio-compute-guard.exe',
    ].map((n) => resolve('target/debug', n)),
  ],
  () => {
    const path = join(out, 'observations.json');
    writeFileSync(
      path,
      JSON.stringify(
        { observations, qualification: 'NOT_RUN', formalAdmission: false },
        null,
        2,
      ),
    );
    return [path];
  },
);
