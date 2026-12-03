import type { SharedAssetPreview } from '../studio/contracts/library-preview.ts';
/// <reference types="node" />
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  prepareSharedAnimationPreview,
  previewSharedAnimation,
} from '../studio/asset-library/animation-preview.ts';
import { compileNativeSceneSource } from '../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../studio/presentation/player-preflight.ts';
import { materialTextureIds } from '../studio/model/material-textures.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type {
  SharedAssetRecord,
  SharedAssetRelease,
} from '../studio/contracts/shared-assets.ts';

import { PreviewRequestOwner } from '../studio/electron/renderer/features/shared-assets/preview-request-owner.ts';
import { matchesSharedAnimationPreview } from '../studio/electron/renderer/features/shared-assets/shared-animation-preview.ts';

const [outputDirectory, projectDirectory, sourcePath] = process.argv.slice(2);
assert(
  outputDirectory && projectDirectory && sourcePath,
  'Usage: <fresh-output-directory> <project-directory> <animation-source-path>',
);
const out = resolve(outputDirectory);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(out, { recursive: true });
const root = resolve(projectDirectory);
const read = (path: string) => readFileSync(join(root, path));
const sourceBytes = read(sourcePath);
const source = JSON.parse(sourceBytes.toString('utf8'));
const manifest = JSON.parse(
  read('assets/asset-manifest.json').toString('utf8'),
) as { assets: SharedAssetRecord[] };
const skin = source.skins[0];
const mesh = manifest.assets.find((a) => a.id === skin.meshResourceId)!;
assert(mesh);
const modelPath = mesh.source!.path as string,
  modelBytes = read(modelPath),
  model = JSON.parse(modelBytes.toString('utf8'));
const ids = new Set<string>(
  model.materials.flatMap((m: Parameters<typeof materialTextureIds>[0]) =>
    materialTextureIds(m),
  ),
);
const assets = [mesh, ...manifest.assets.filter((a) => ids.has(a.id))];
const files = new Map<string, Buffer>([
  [sourcePath, sourceBytes],
  [modelPath, modelBytes],
]);
for (const a of assets) {
  const bytes = read(a.path);
  assert.equal(bytes.length, a.bytes);
  assert.equal(hash(bytes), a.sha256);
  files.set(a.path, bytes);
  for (const path of [
    a.provenance,
    a.provenancePath,
    typeof a.importSettings === 'string' ? a.importSettings : undefined,
  ])
    if (path) files.set(path, read(path));
}
const release: SharedAssetRelease = {
  version: 'shared-asset-release/5',
  libraryId: 'library:preview-check',
  assetId: 'asset:preview-fixture',
  revision: 1,
  name: 'Animation fixture',
  tags: [],
  note: 'Test fixture; no publication',
  createdAt: '2026-11-06T00:00:00Z',
  previousHash: null,
  content: {
    kind: 'animation',
    resourceId: source.animationId,
    assets,
    files: [...files].map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: hash(bytes),
    })),
    sourceProject: { id: 'project:preview-fixture', name: 'Preview fixture' },
    provenance: [],
    sourceGuards: [],
    payloadBytes: [...files.values()].reduce((n, b) => n + b.length, 0),
    animation: {
      version: 'shared-animation-package/1',
      sourcePath,
      sourceHash: hash(sourceBytes),
      skinId: skin.id,
      meshResourceId: mesh.id,
      previewClipId: source.clips[0].id,
    },
  },
};
const binding = release.content.files;
writeFileSync(
  join(out, 'fixture-sources.json'),
  json({ projectRoot: root, files: binding, sourceUnchanged: true }),
);
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
async function check(id: string, run: () => unknown) {
  try {
    await run();
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    console.error('FAIL', id, error);
  }
  writeFileSync(
    join(out, 'result.json'),
    json({
      version: 'shared-animation-preview-check/1',
      cases,
      native: 'NOT_RUN',
      gpu: 'NOT_RUN',
      electron: 'NOT_RUN',
    }),
  );
}
await check(
  'ordinary-source-admits-four-paused-pbr-skin-phases-with-complete-clip-catalog',
  () => {
    const before = json(release),
      selected = source.clips[1].id;
    const prepared = prepareSharedAnimationPreview(release, files, selected);
    const project = join(out, 'compiled-source');
    mkdirSync(project);
    const write = (path: string, bytes: Buffer) => {
      const target = join(project, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    };
    for (const [path, bytes] of [...files, ...prepared.generated])
      write(path, bytes);
    assert.equal(prepared.phases.length, 4);
    const hashes = new Set<string>();
    for (const phase of prepared.phases) {
      write(prepared.path, phase.bytes);
      const compiled = compileNativeSceneSource(
        project,
        'scripts/runtime.json',
        undefined,
        validatePlayerPresentation,
      );
      const program = compiled.runtime.native.program;
      const clock = program.components.find(
        ([, c]) => c.component_type === 'animation:clock',
      )![1].value;
      assert.equal(clock.playing, false);
      assert.equal(clock.anchorTick, 0);
      assert.equal(clock.clipId, selected);
      assert.equal(
        clock.positionTick,
        (source.clips[1].durationTicks * phase.index) / 4,
      );
      assert.deepEqual(
        program.animation!.catalog[0].clips,
        source.clips.map((c: { id: string; durationTicks: number }) => ({
          id: c.id,
          duration_ticks: c.durationTicks,
        })),
      );
      const bound = program.components.find(
        ([, c]) => c.component_type === 'render:animation',
      )![1].value;
      assert.equal(bound.sourceHash, hash(sourceBytes));
      assert.equal(bound.skinId, skin.id);
      assert.deepEqual(program.modules, []);
      assert.deepEqual(program.systems, []);
      const resources = compiled.runtime.native.resources!;
      assert.equal(resources.filter((r) => r.kind === 'mesh').length, 1);
      assert.equal(resources.filter((r) => r.kind === 'image').length, 3);
      for (const a of assets)
        assert(
          resources.some(
            (r) =>
              r.id === a.id &&
              r.sourceHash === a.sha256 &&
              r.projectPath === a.path,
          ),
        );
      compiled.assertCurrent();
      hashes.add(hash(phase.bytes));
      writeFileSync(
        join(out, `compiled-phase-${phase.index}.json`),
        json({
          version: 'scene-preview-source/1',
          owner: `library_preview_check_${phase.index}`,
          native: compiled.runtime.native,
          scene: compiled.scene,
        }),
      );
    }
    assert.equal(hashes.size, 4);
    assert(json(release).equals(before));
  },
);
await check(
  'preview-rejects-unknown-clip-corrupt-source-and-legacy-version-before-native',
  () => {
    assert.throws(() =>
      prepareSharedAnimationPreview(release, files, 'clip:missing'),
    );
    assert.throws(() =>
      prepareSharedAnimationPreview(
        { ...release, version: 'shared-asset-release/4' },
        files,
      ),
    );
    const corrupt = new Map(files);
    corrupt.set(sourcePath, Buffer.from('{}'));
    assert.throws(() => prepareSharedAnimationPreview(release, corrupt));
  },
);
await check(
  'animation-preview-identity-and-generation-reject-stale-clip-release-and-close',
  () => {
    const releaseHash = hash(json(release)),
      clip = source.clips[0];
    const value: Extract<SharedAssetPreview, { kind: 'animation' }> = {
      kind: 'animation',
      name: release.name,
      identity: {
        libraryId: release.libraryId,
        assetId: release.assetId,
        revision: 1,
        releaseHash,
        resourceId: source.animationId,
        sourceHash: hash(sourceBytes),
        skinId: skin.id,
        meshResourceId: mesh.id,
        clipId: clip.id,
      },
      ticksPerSecond: source.ticksPerSecond,
      clips: source.clips.map((c: { id: string; durationTicks: number }) => ({
        id: c.id,
        durationTicks: c.durationTicks,
      })),
      samples: [0, 1, 2, 3].map((index) => ({
        index,
        positionTick: (clip.durationTicks * index) / 4,
        width: 960,
        height: 540,
        sourceHash: 'a'.repeat(64),
        stateHash: 'a'.repeat(64),
        dataUrl: 'data:image/png;base64,fixture',
      })),
    };
    assert(matchesSharedAnimationPreview(value, release, releaseHash));
    for (const field of [
      'libraryId',
      'assetId',
      'releaseHash',
      'sourceHash',
      'skinId',
      'meshResourceId',
      'clipId',
    ] as const) {
      const bad = structuredClone(value);
      bad.identity[field] = 'changed';
      assert(!matchesSharedAnimationPreview(bad, release, releaseHash), field);
    }
    assert(
      !matchesSharedAnimationPreview(
        value,
        release,
        releaseHash,
        source.clips[1].id,
      ),
    );
    const wrongPhase = structuredClone(value);
    wrongPhase.samples[1].positionTick = 0;
    assert(!matchesSharedAnimationPreview(wrongPhase, release, releaseHash));
    const owner = new PreviewRequestOwner(),
      first = owner.begin(),
      next = owner.begin();
    assert(!first());
    assert(next());
    owner.close();
    assert(!next());
    owner.open();
    assert(!next());
  },
);
await check(
  'pre-cancelled-animation-preview-does-not-read-or-launch-native',
  async () => {
    const signal = new AbortController();
    signal.abort();
    await assert.rejects(
      previewSharedAnimation(
        'missing-library',
        release,
        'must-not-launch.exe',
        signal.signal,
        hash(json(release)),
      ),
      /CANCELLED|取消/u,
    );
  },
);
for (const file of binding)
  assert.equal(hash(read(file.path)), file.sha256, 'Fixture source changed');
assert.equal(
  cases.filter((c) => c.status === 'FAIL').length,
  0,
  'See preserved result.json.',
);
