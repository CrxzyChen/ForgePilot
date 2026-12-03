import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { exportModelGlb } from '../../studio/model/model-glb.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import {
  bundledReviewLaunch,
  observeBundledReviewHost,
} from './r17-bundled-review-launch.mjs';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/design/R17-BINARY-REVIEW-CONTRACT-v2.json';
const parent = resolve('artifacts/engine-functional/r17-binary-review');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const launch = bundledReviewLaunch();
const bindingPath =
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json';
const binding = readJson(bindingPath);
assert.equal(hashFile(binding.executable), binding.executableSha256);
const bin = join(out, 'bin');
mkdirSync(bin);
const host = launch?.host ?? {
  kernelCliPath: join(bin, 'kernelctl.exe'),
  worldRuntimePath: join(bin, 'game-runtime.exe'),
  playerExecutable: join(bin, 'ai-game-player.exe'),
};
if (!launch) {
  cpSync(resolve('target/debug/kernelctl.exe'), host.kernelCliPath);
  cpSync(resolve('target/debug/game-runtime.exe'), host.worldRuntimePath);
  cpSync(binding.executable, host.playerExecutable);
  for (const [source, target] of [
    [resolve('target/debug/kernelctl.exe'), host.kernelCliPath],
    [resolve('target/debug/game-runtime.exe'), host.worldRuntimePath],
    [binding.executable, host.playerExecutable],
  ])
    assert.equal(hashFile(target), hashFile(source));
}
const nativeBindings = Object.fromEntries(
  Object.entries(binding.sourceHashes).filter(
    ([p]) =>
      /[/\\](?:crates|vendor|\.cargo)[/\\]/u.test(p) ||
      /[/\\](?:Cargo\.(?:toml|lock)|rust-toolchain\.toml)$/u.test(p),
  ),
);
for (const [p, h] of Object.entries(nativeBindings))
  assert.equal(hashFile(p), h, p);
const nativeRecord = join(out, 'native-inspector-binding.json');
writeFileSync(
  nativeRecord,
  JSON.stringify(
    {
      originalBinding: { path: bindingPath, sha256: hashFile(bindingPath) },
      executable: binding.executable,
      executableSha256: binding.executableSha256,
      sourceHashes: nativeBindings,
      scope:
        'Unchanged native decoder source/build reuse only; original full TS/runtime delivery binding is not declared current.',
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
const fixturePath =
  'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const sha = (b) => createHash('sha256').update(b).digest('hex');
function wav() {
  const samples = 16000,
    bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    bytes.writeInt16LE(
      Math.round(10000 * Math.sin((2 * Math.PI * 440 * i) / 16000)),
      44 + i * 2,
    );
  return bytes;
}
const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:review-fixture',
  name: 'Neutral box',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:plain', name: 'Plain', baseColor: [0.5, 0.5, 0.5, 1] },
  ],
  parts: [
    {
      id: 'part:box',
      name: 'Box',
      parentId: null,
      materialId: 'material:plain',
      geometry: { kind: 'box', size: [1, 1, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const specs = [
  {
    id: 'png-import-complete-review-inverse',
    name: 'review-fixture.png',
    bytes: modelPng(256, 255, 256, [0, 0, 0], (x, y) => [
      (x * 17 + y * 31) % 256,
      (x * 53 + y * 7) % 256,
      (x * 13 + y * 113) % 256,
    ]),
    flag: '--inspect-model-image-stdin',
    kind: 'model-image',
  },
  {
    id: 'wav-import-complete-review-inverse',
    name: 'review-fixture.wav',
    bytes: wav(),
    flag: '--inspect-audio-stdin',
    kind: 'audio',
  },
  {
    id: 'glb-import-complete-review-inverse',
    name: 'review-fixture.glb',
    bytes: exportModelGlb(JSON.stringify(recipe)).bytes,
    flag: '--inspect-static-glb-stdin',
    kind: 'static-glb',
  },
];
const artifacts = [nativeRecord],
  observations = [];
for (const s of specs) {
  s.root = join(out, s.id);
  cpSync(seed.root, s.root, { recursive: true });
  s.source = join(s.root, '.aigame/local/asset-candidates', s.name);
  mkdirSync(join(s.root, '.aigame/local/asset-candidates'), {
    recursive: true,
  });
  writeFileSync(s.source, s.bytes);
  const inspected = spawnSync(binding.executable, [s.flag], {
    input: s.bytes,
    timeout: 20000,
    windowsHide: true,
    maxBuffer: 16384,
  });
  assert.equal(inspected.status, 0, inspected.stderr?.toString());
  s.native = JSON.parse(inspected.stdout.toString());
  assert.equal(s.native.kind, s.kind);
}
async function full(c, p) {
  const m = await c('change.review_open', {
    id: p.id,
    proposalHash: p.proposalHash,
  });
  assert.equal(m.version, 'changeset-review/2');
  assert.equal(m.approvalGranted, false);
  const d = m.delivery;
  let json = '';
  await c(
    'change.review_complete',
    {
      id: p.id,
      proposalHash: p.proposalHash,
      session: d.session,
      snapshotHash: d.snapshotHash,
    },
    'REVIEW_DELIVERY_INCOMPLETE',
  );
  for (let index = 0; index < d.pageCount; index++) {
    const page = await c('change.review_page', {
      id: p.id,
      proposalHash: p.proposalHash,
      session: d.session,
      index,
    });
    assert.equal(page.fragmentHash, sha(page.jsonFragment));
    assert.equal(page.offset, json.length);
    json += page.jsonFragment;
  }
  assert.equal(sha(json), d.snapshotHash);
  const r = await c('change.review_complete', {
    id: p.id,
    proposalHash: p.proposalHash,
    session: d.session,
    snapshotHash: d.snapshotHash,
  });
  assert.equal(r.approvalGranted, false);
  return {
    snapshot: JSON.parse(json),
    proof: { reviewReceipt: r.receipt, reviewSnapshotHash: r.snapshotHash },
    pages: d.pageCount,
  };
}
const cases = specs.map((s) => ({
  id: s.id,
  async run() {
    const original = workspaceFingerprint(s.root),
      transcript = join(out, `${s.id}.jsonl`);
    writeFileSync(transcript, '');
    artifacts.push(transcript);
    const client = envelopeClient(s.root, transcript, host);
    const observation = {
      id: s.id,
      nativeValidity: s.native,
      sourceUnchangedOnFailure: null,
    };
    observations.push(observation);
    const c = async (name, args, code) => {
      const r = await client.call(name, args);
      assert(r.bytes <= 262144);
      const v = r.result.structuredContent;
      if (r.result.isError && !code) observation.failure = v;
      assert.equal(Boolean(r.result.isError), Boolean(code), JSON.stringify(v));
      if (code) assert.equal(v.code, code);
      return v;
    };
    try {
      const p = await c('change.propose', {
        summary: 'Owned synthetic neutral asset fixture import',
        operations: [
          {
            command: 'asset.generated.import',
            input: {
              sourcePath: s.source,
              expectedSha256: sha(s.bytes),
              outputName: s.name,
              provenance: {
                providerId: 'owned-test-fixture-no-provider',
                modelId: 'deterministic-test',
                jobId: 'fixture-job',
                candidateId: s.id,
                reviewDecisionId: 'automated-fixture-decode-only',
                promptSha256: sha('fixture'),
                parametersSha256: sha('fixture'),
                reviewedAt: '2026-10-11T00:00:00Z',
                reviewedBy: 'configured-policy',
                license: 'owned-neutral-test-fixture',
                restrictions: ['No human or external-provider review claimed'],
              },
            },
          },
        ],
      });
      await c(
        'change.apply',
        { id: p.id, proposalHash: p.proposalHash },
        'CHANGESET_REVIEW_REQUIRED',
      );
      observeBundledReviewHost(launch, out, artifacts);
      const review = await full(c, p);
      assert.equal(review.snapshot.binaryAssets.length, 1);
      const b = review.snapshot.binaryAssets[0];
      assert.equal(b.path, `assets/imported/${s.name}`);
      assert.equal(b.side, 'after');
      assert.equal(b.fileHash, sha(s.bytes));
      assert.equal(b.encoding, 'base64');
      assert.equal(b.byteLength, s.bytes.length);
      assert.deepEqual(Buffer.from(b.content, 'base64'), s.bytes);
      assert.equal(b.inspection.kind, s.kind);
      assert.equal(b.visualReviewPerformed, false);
      assert.equal(b.audioPlaybackPerformed, false);
      assert.equal(b.runtimeAdmission, 'NOT_RUN');
      await c(
        'change.read_file',
        { id: p.id, proposalHash: p.proposalHash, path: b.path, side: 'after' },
        'CHANGESET_REVIEW_BINARY',
      );
      const applied = await c('change.apply', {
        id: p.id,
        proposalHash: p.proposalHash,
        ...review.proof,
      });
      assert.equal(applied.status, 'applied');
      assert.deepEqual(readFileSync(join(s.root, b.path)), s.bytes);
      const inverse = await c('change.propose_rollback', {
        id: applied.id,
        expectedProposalHash: applied.proposalHash,
        summary: 'Restore owned fixture source',
      });
      const back = await full(c, inverse);
      assert.equal(back.snapshot.binaryAssets.length, 1);
      assert.equal(back.snapshot.binaryAssets[0].side, 'before');
      assert.deepEqual(
        Buffer.from(back.snapshot.binaryAssets[0].content, 'base64'),
        s.bytes,
      );
      await c('change.apply', {
        id: inverse.id,
        proposalHash: inverse.proposalHash,
        ...back.proof,
      });
      assert.equal(workspaceFingerprint(s.root), original);
      return {
        bytes: s.bytes.length,
        inspection: b.inspection,
        pages: review.pages + back.pages,
        restored: true,
      };
    } finally {
      observation.sourceUnchangedOnFailure =
        workspaceFingerprint(s.root) === original;
      await client.close();
    }
  },
}));
let service;
const ownedConnection = launch
  ? null
  : await discoverTaskService({
      directory: process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY,
      endpoint: (identity) => `\\\\.\\pipe\\forgepilot-tasks-${identity}`,
      start: async (connection) => {
        service = await serveComputeService(connection, {
          worldRuntimePath: host.worldRuntimePath,
        });
      },
    });
const deps = await build({
  entryPoints: [
    process.argv[1],
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/compute-service-host.ts',
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
try {
  await runEngineGate(
    'R17',
    'r17-studio-ai-delivery/1',
    launch ? 'P88-01-bundled-binary-review-v2' : 'P88-01-binary-review-v2',
    baseline
      ? 'BASELINE'
      : launch
        ? 'ACTUAL_ORDINARY_BUNDLED_BINARY_DECODE_REVIEW_APPLY_AND_INVERSE'
        : 'ACTUAL_MCP_BINARY_DECODE_REVIEW_APPLY_AND_INVERSE',
    cases,
    [
      contract,
      'scripts/engine/observe-r17-bundled-review.ps1',
      ...(launch
        ? [
            launch.path,
            ...Object.keys(launch.hashes),
            ...Object.keys(launch.sources),
          ]
        : []),
      process.argv[1],
      process.execPath,
      fixturePath,
      bindingPath,
      binding.executable,
      host.kernelCliPath,
      host.worldRuntimePath,
      host.playerExecutable,
      ...Object.keys(deps.metafile.inputs),
      ...specs.flatMap((s) => [
        s.source,
        ...Object.keys(seed.sourceHashes).map((p) => join(s.root, p)),
      ]),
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
      return [...artifacts, path];
    },
  );
} finally {
  ownedConnection?.close();
  await service?.close();
}
