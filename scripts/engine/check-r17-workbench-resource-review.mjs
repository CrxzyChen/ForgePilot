import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { resourceFixtures } from './r17-workbench-resource-fixtures.mjs';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';

const parent = resolve(
  'artifacts/engine-functional/r17-workbench-resource-review',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')),
  root = join(out, 'project'),
  appRoot = join(out, 'app'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot);
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
cpSync(seed.root, root, { recursive: true });
for (const name of ['templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
writeFileSync(
  join(appRoot, 'package.json'),
  JSON.stringify({ type: 'module', private: true }),
);
const bindingPath =
    'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json',
  binding = readJson(bindingPath);
assert.equal(hashFile(binding.executable), binding.executableSha256);
const nativeHashes = Object.fromEntries(
  Object.entries(binding.sourceHashes).filter(
    ([p]) =>
      /[/\\](?:crates|vendor|\.cargo)[/\\]/u.test(p) ||
      /[/\\](?:Cargo\.(?:toml|lock)|rust-toolchain\.toml)$/u.test(p),
  ),
);
for (const [p, h] of Object.entries(nativeHashes))
  assert.equal(hashFile(p), h, p);
const bin = join(appRoot, 'target/debug');
mkdirSync(bin, { recursive: true });
for (const name of ['kernelctl', 'game-runtime', 'studio-compute-guard'])
  cpSync(resolve('target/debug/' + name + '.exe'), join(bin, name + '.exe'));
cpSync(binding.executable, join(bin, 'ai-game-player.exe'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'fixture-service');
let service;
const connection = await discoverTaskService({
  directory: process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY,
  endpoint: (identity) => `\\\\.\\pipe\\forgepilot-tasks-${identity}`,
  start: async (connection) => {
    service = await serveComputeService(connection, {
      worldRuntimePath: join(bin, 'game-runtime.exe'),
    });
  },
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: join(bin, 'kernelctl.exe'),
  playerExecutablePath: join(bin, 'ai-game-player.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: join(bin, 'kernelctl.exe'),
  registry,
});
const mediaIndex = process.argv.indexOf('--media-fixtures');
const mediaManifestPath = mediaIndex < 0 ? null : process.argv[mediaIndex + 1];
assert(mediaIndex < 0 || mediaManifestPath, 'Provide the media fixture manifest');
const mediaManifest = mediaManifestPath ? readJson(mediaManifestPath) : null;
const mediaInputs = [];
if (mediaManifest) {
  assert.equal(mediaManifest.identity, 'r17-workbench-media-formats/1');
  for (const file of [mediaManifest.generator, mediaManifest.sourceGenerator, ...mediaManifest.sources, ...mediaManifest.files]) {
    assert.equal(hashFile(file.path), file.sha256, file.path);
    mediaInputs.push(file.path);
  }
  assert.equal(hashFile(mediaManifest.tool.executable), mediaManifest.tool.sha256);
  mediaInputs.push(mediaManifestPath, mediaManifest.tool.executable);
}
const specs = [...resourceFixtures(), ...(mediaManifest?.files ?? []).map(file => ({ name: file.name, kind: file.kind, bytes: readFileSync(file.path), extra: true }))],
  sha = (bytes) => createHash('sha256').update(bytes).digest('hex'),
  prepared = [];
const extraFormats = [];
try {
  for (const spec of specs) {
    const sourcePath = join(root, '.aigame/local/asset-candidates', spec.name);
    mkdirSync(join(root, '.aigame/local/asset-candidates'), {
      recursive: true,
    });
    writeFileSync(sourcePath, spec.bytes);
    const proposal = await changes.propose({
      summary: `Resource review ${spec.kind}`,
      operations: [
        {
          command: 'asset.generated.import',
          input: {
            sourcePath,
            expectedSha256: sha(spec.bytes),
            outputName: spec.name,
            provenance: {
              providerId: 'owned-fixture',
              modelId: 'deterministic',
              jobId: 'fixture',
              candidateId: spec.name,
              reviewDecisionId: 'automated-decode-only',
              promptSha256: sha('fixture'),
              parametersSha256: sha('fixture'),
              reviewedAt: '2026-10-11T00:00:00Z',
              reviewedBy: 'configured-policy',
              license: 'owned-fixture',
              restrictions: ['No human review claimed'],
            },
          },
        },
      ],
    });
    (spec.extra ? extraFormats : prepared).push({
      name: spec.name,
      kind: spec.kind,
      id: proposal.id,
      proposalHash: proposal.proposalHash,
      path: `assets/imported/${spec.name}`,
      hash: sha(spec.bytes),
      size: spec.bytes.length,
      side: 'after',
    });
    changes.readCompleteReviewBytes({
      id: proposal.id,
      proposalHash: proposal.proposalHash,
      path: `assets/imported/${spec.name}`,
      side: 'after',
    });
  }
  // Fixture preparation uses the ordinary explicit review/apply/inverse flow;
  // review checks below never apply a proposal or grant approval.
  await changes.approveAsync(prepared[0].id);
  changes.apply(prepared[0].id);
  const deletionPath = prepared[0].path;
  const deletion = await changes.proposeRollback({
    id: prepared[0].id,
    expectedProposalHash: prepared[0].proposalHash,
    summary: 'Delete exact original image',
  });
  prepared.push({
    name: 'delete-review.png',
    kind: 'image',
    id: deletion.id,
    proposalHash: deletion.proposalHash,
    path: deletionPath,
    hash: sha(specs[0].bytes),
    size: specs[0].bytes.length,
    side: 'before',
  });
} finally {
  registry.dispose();
  connection.close();
  await service?.close();
}
const fingerprint = workspaceFingerprint(root),
  config = join(out, 'config.json');
writeFileSync(
  config,
  JSON.stringify({ out, root, appRoot, prepared, extraFormats }, null, 2),
);
let builder = readFileSync('scripts/build-electron.mjs', 'utf8');
for (const name of [
  'mikktspace-bundle-plugin.mjs',
  'copy-installed-authoring-fixtures.mjs',
])
  builder = builder.replace(
    `'./${name}'`,
    JSON.stringify(pathToFileURL(resolve('scripts', name)).href),
  );
const buildScript = join(out, 'build.mjs');
writeFileSync(buildScript, builder);
const probe = 'scripts/engine/r17-workbench-resource-probe.mjs',
  electron = createRequire(import.meta.url)('electron');
const all = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? all(join(dir, e.name)) : [join(dir, e.name)],
  );
const artifacts = [config, buildScript, ...all(bin)];
async function run(exe, args, env, name) {
  const child = spawn(exe, args, {
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (b) => (stdout += b));
  child.stderr.on('data', (b) => (stderr += b));
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise((res, rej) => {
    child.once('close', res);
    child.once('error', rej);
  }).finally(() => clearTimeout(timer));
  const log = join(out, name + '.json');
  writeFileSync(
    log,
    JSON.stringify({ exe, args, exit, stdout, stderr }, null, 2),
  );
  artifacts.push(log);
  return exit;
}
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-workbench-resource-review',
  process.argv.includes('--baseline')
    ? 'BASELINE'
    : 'ACTUAL_WORKBENCH_EXACT_RESOURCE_REVIEW',
  [
    {
      id: 'real-electron-resource-review',
      async run() {
        assert.equal(
          await run(
            process.execPath,
            [buildScript],
            { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
            'build',
          ),
          0,
        );
        artifacts.push(...all(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const exit = await run(
          electron,
          [resolve(probe), config],
          env,
          'process',
        );
        for (const file of readdirSync(out))
          if (
            /\.(png|json|txt)$/.test(file) &&
            !artifacts.includes(join(out, file))
          )
            artifacts.push(join(out, file));
        assert.equal(workspaceFingerprint(root), fingerprint);
        const ui = readJson(join(out, 'ui-result.json'));
        assert.equal(exit, 0, JSON.stringify(ui));
        assert.equal(ui.status, 'PASS');
        assert.equal(ui.cases.length, 8);
        assert(ui.cases.every((c) => c.status === 'PASS'));
        assert.equal(ui.formatCases.length, extraFormats.length);
        assert(ui.formatCases.every((c) => c.status === 'PASS'));
        return { ...ui, sourceUnchanged: true };
      },
    },
  ],
  [
    process.argv[1],
    probe,
    'scripts/engine/r17-workbench-media-format-probe.mjs',
    ...mediaInputs,
    'scripts/engine/r17-workbench-resource-fixtures.mjs',
    'scripts/fixtures/model-png.ts',
    'studio/model/model-glb.ts',
    config,
    buildScript,
    fixturePath,
    bindingPath,
    electron,
    process.execPath,
    'package-lock.json',
    'scripts/build-electron.mjs',
    'docs/design/R17-WORKBENCH-RESOURCE-REVIEW-CONTRACT-v2.json',
    ...Object.keys(nativeHashes),
    ...all('studio'),
    ...all(root).filter((p) => !p.replaceAll('\\', '/').includes('/.aigame/')),
  ],
  () => artifacts,
);
