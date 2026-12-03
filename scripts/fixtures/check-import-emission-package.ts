import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ModelResourceService } from '../../studio/model/model-resource-service.ts';
import { buildModelResourcePreview } from '../../studio/model/model-resource-preview.ts';
import { modelSourceHash } from '../../studio/model/model-build.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { readRgbaCapture } from './read-rgba-capture.ts';

/** Isolated fixture: exercise the edited import through publication and the shipped Player. */
export async function checkImportEmissionPackage(
  root: string,
  evidence: string,
  path: string,
  changes: StudioChangeSetService,
  imageHash: string,
) {
  const transactions: string[] = [];
  const commit = async (command: string, input: Record<string, unknown>) => {
    const c = await changes.propose({
      summary: 'Imported emission delivery verification',
      operations: [{ command, input }],
    });
    changes.approve(c.id);
    changes.apply(c.id);
    transactions.push(c.id);
  };
  const scene = 'scenes/main.game.json',
    sceneBefore = readFileSync(join(root, scene));
  const manifestBefore = readFileSync(join(root, 'assets/asset-manifest.json'));
  try {
    const player = resolve('target/debug/ai-game-player.exe'),
      resources = new ModelResourceService(root, player);
    const resource = { path, resourceId: 'mesh:import-emission' },
      before = resources.query(resource);
    await commit('model.resource.publish', {
      ...resource,
      expectedSourceHash: before.sourceHash,
      expectedManifestHash: before.manifestHash,
      expectedArtifactHash: before.artifactHash,
    });
    const published = resources.query(resource);
    assert.equal(published.status, 'ready');
    const preview = buildModelResourcePreview({
      kind: 'resource-preview',
      projectRoot: root,
      resourceId: resource.resourceId,
      expectedArtifactHash: published.artifactHash!,
      requestId: 'import-emission-delivery',
      inspectorExecutable: player,
    });
    const material = preview.preview.draw.geometry.materials[0];
    assert.deepEqual(material.emissiveFactor, [0.2, 0.4, 0.6]);
    assert(
      material.emissiveTexture?.resourceId.startsWith(
        `image:sha256/${imageHash}/`,
      ),
    );
    const source = sceneBefore.toString('utf8'),
      object = JSON.parse(source).objects.find(
        (o: { id: string }) => o.id === 'test:toon',
      );
    const component = object.components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    );
    await commit('model.resource.bind', {
      ...resource,
      scene,
      objectId: object.id,
      componentId: component.id,
      expectedSceneHash: modelSourceHash(source),
      expectedSourceHash: published.sourceHash,
      expectedManifestHash: published.manifestHash,
      expectedArtifactHash: published.artifactHash,
    });
    const builder = new StudioGameBuildService({
      projectRoot: root,
      runtimeExecutablePath: player,
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
      engineVersion: '0.4.0-preview.1',
    });
    const report = await builder.build('release');
    assert.equal(
      createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
      report.zipSha256,
    );
    const run = (args: string[], directory = report.outputDirectory) => {
      const r = spawnSync(
        join(directory, report.executable),
        ['--package', join(directory, 'game/player-package.json'), ...args],
        { cwd: directory, windowsHide: true, encoding: 'utf8', timeout: 45000 },
      );
      assert.equal(r.status, 0, r.stderr || r.stdout || String(r.error));
      return JSON.parse(r.stdout);
    };
    assert(run(['--verify']).validatedMeshCount >= 1);
    const capture = join(evidence, 'import-emission-package.png');
    assert.equal(
      run(['--smoke', '3', '--smoke-capture', capture]).capturedGpuFrame,
      true,
    );
    const pixels = readRgbaCapture(capture).pixels;
    let blue = 0,
      oldEmission = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 3 && pixels[i + 1] < 3 && pixels[i + 2] > 100) blue++;
      if (
        (pixels[i] > 100 && pixels[i + 1] < 3 && pixels[i + 2] < 3) ||
        (pixels[i] < 3 && pixels[i + 1] > 100 && pixels[i + 2] < 3)
      )
        oldEmission++;
    }
    assert(blue > 1000, `Missing edited emission: ${blue}`);
    assert.equal(oldEmission, 0, 'Stale red/green emission reached package');
    // Fresh extraction with spaces in its path: catches archive/layout assumptions.
    // This is still the same host, not an independent clean-machine validation.
    const extracted = join(evidence, 'extracted game');
    mkdirSync(extracted);
    const listing = spawnSync('tar.exe', ['-tf', report.zipPath], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(listing.status, 0, listing.stderr);
    for (const entry of listing.stdout.trim().split(/\r?\n/u))
      assert(
        !entry.startsWith('/') &&
          !entry.includes(':') &&
          !entry.split(/[\\/]/u).includes('..'),
        'Unsafe archive entry',
      );
    const extraction = spawnSync(
      'tar.exe',
      ['-xf', report.zipPath, '-C', extracted],
      { encoding: 'utf8', windowsHide: true, timeout: 45000 },
    );
    assert.equal(extraction.status, 0, extraction.stderr);
    const extractedBundle = join(extracted, basename(report.outputDirectory));
    assert(run(['--verify'], extractedBundle).validatedMeshCount >= 1);
    const extractedCapture = join(evidence, 'import-emission-extracted.png');
    assert.equal(
      run(
        ['--smoke', '3', '--smoke-capture', extractedCapture],
        extractedBundle,
      ).capturedGpuFrame,
      true,
    );
    assert.deepEqual(
      readRgbaCapture(extractedCapture).pixels,
      pixels,
      'ZIP extraction changes rendered frame',
    );
    return {
      publishedPreviewPreservesEmission: true,
      packagedBluePixels: blue,
      staleEmissionPixels: oldEmission,
      zipSha256: report.zipSha256,
      freshZipExtraction: true,
      extractedFrameExact: true,
      independentMachineTested: false,
    };
  } finally {
    for (const id of transactions.reverse()) changes.rollback(id);
    assert.deepEqual(readFileSync(join(root, scene)), sceneBefore);
    assert.deepEqual(
      readFileSync(join(root, 'assets/asset-manifest.json')),
      manifestBefore,
    );
  }
}
