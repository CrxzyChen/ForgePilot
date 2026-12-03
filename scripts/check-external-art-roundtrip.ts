/// <reference types="node" />
/** Isolated acceptance for a completed local authoring task; never writes the source project. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { readProjectManifest } from '../studio/project/project-schema.ts';
import { validateMpfbCharacterSpec } from '../studio/external-art/validation.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';

const sourceDirectory = resolve(process.argv[2] ?? '');
const outputDirectory = resolve(process.argv[3] ?? '');
assert(
  process.argv[2] && process.argv[3] && process.argv[4],
  'Usage: node scripts/check-external-art-roundtrip.ts <task-source-directory> <fresh-artifact-directory> <source-project>',
);
const sourceProject = resolve(process.argv[4]);
const scope = relative(resolve('artifacts'), outputDirectory);
assert(
  scope && !scope.startsWith('..') && !isAbsolute(scope),
  'Evidence must remain within artifacts/',
);
assert(
  !existsSync(outputDirectory),
  'Use a fresh evidence directory; existing evidence must not be overwritten',
);
mkdirSync(outputDirectory, { recursive: true });
const record = (name: string, value: unknown) =>
  writeFileSync(
    join(outputDirectory, `${name}.json`),
    JSON.stringify(value, null, 2),
  );
const hash = (data: Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
async function hashFile(path: string) {
  const digest = createHash('sha256');
  for await (const part of createReadStream(path))
    digest.update(part as Buffer);
  return digest.digest('hex');
}
const report: Record<string, unknown> = {
  version: 'external-art-roundtrip/1',
  sourceDirectory,
  status: 'running',
};
let registry: StudioCommandRegistry | undefined;
let changes: StudioChangeSetService | undefined;
let importedChangeSet: string | undefined;
let manifestBefore: Buffer | undefined;
let manifestPath: string | undefined;
let importedModelPath: string | undefined;
try {
  const source = JSON.parse(
    readFileSync(join(sourceDirectory, 'manifest.json'), 'utf8'),
  );
  assert.equal(source.version, 'external-art-source/1');
  const spec = validateMpfbCharacterSpec(source.spec);
  assert.equal(source.outputs.model.file, 'character.glb');
  assert.equal(source.outputs.recipe.file, 'recipe.json');
  assert.equal(source.outputs.source.file, 'source.blend');
  assert.equal(
    await hashFile(join(sourceDirectory, 'character.glb')),
    source.outputs.model.sha256,
  );
  assert.equal(
    await hashFile(join(sourceDirectory, 'recipe.json')),
    source.outputs.recipe.sha256,
  );
  assert.equal(
    await hashFile(join(sourceDirectory, 'source.blend')),
    source.outputs.source.sha256,
  );
  assert.equal(
    await hashFile(join(sourceDirectory, 'adapter.py')),
    source.adapterSha256,
  );
  report.source = source;

  const projectRoot = join(outputDirectory, 'project');
  mkdirSync(projectRoot);
  // Copy authority and installed authoring contracts only. No live session, task or audit stores.
  for (const entry of [
    'project.aigame.json',
    'assets',
    'capabilities',
    'input',
    'scenes',
    'scripts',
    'settings',
    'prefabs',
    'audio',
    '.ai',
    '.agents',
  ]) {
    const from = join(sourceProject, entry);
    if (existsSync(from))
      cpSync(from, join(projectRoot, entry), { recursive: true });
  }
  assert.equal(
    JSON.parse(readFileSync(join(projectRoot, 'scripts/runtime.json'), 'utf8'))
      .version,
    'game-project/7',
  );
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  registry = new StudioCommandRegistry({ projectRoot, kernelCliPath });
  changes = new StudioChangeSetService({
    projectRoot,
    kernelCliPath,
    registry,
    defaultReviewProtocol: 'changeset-review/2',
  });
  const broker = new StudioAssetJobBroker({ projectRoot, registry, changes });
  const sourcePath = `.aigame/local/asset-candidates/${spec.name}.glb`;
  const bytes = readFileSync(join(sourceDirectory, 'character.glb'));
  writeFileSync(join(projectRoot, sourcePath), bytes);
  const job = await broker.registerExternalModelOutput(
    {
      sourcePath,
      sha256: source.outputs.model.sha256,
      outputName: `${spec.name}.glb`,
      taskId: source.taskId,
      recipeSha256: source.outputs.recipe.sha256,
      sourceSha256: source.outputs.source.sha256,
      adapterSha256: source.adapterSha256,
      assetLicenses: source.assetLicenses,
      toolVersions: source.toolVersions,
    },
    { signal: registry.lifetimeSignal! },
  );
  assert.equal(job.status, 'awaitingReview');
  assert.equal(job.selectedCandidateId, null);
  assert.equal(job.importChangeSetId, null);
  record('registered', job);
  manifestPath = join(projectRoot, 'assets/asset-manifest.json');
  manifestBefore = readFileSync(manifestPath);
  const candidate = job.candidates[0];
  const review = await broker.prepareImportReview({
    requestId: 'external-art:isolated-roundtrip',
    jobId: job.id,
    candidateId: candidate.id,
    expectedSha256: candidate.sha256,
  });
  assert.deepEqual(
    readFileSync(manifestPath),
    manifestBefore,
    'Preparation must be read-only',
  );
  assert.equal(
    broker.list().find((item) => item.id === job.id)?.selectedCandidateId,
    null,
  );
  record('review', review);
  // The fixture's explicit confirmation is the only approval; no selection followed by another approval.
  const imported = await broker.confirmImportReview({
    reviewId: review.reviewId,
    jobId: job.id,
    candidateId: candidate.id,
    expectedSha256: candidate.sha256,
    scopeHash: review.scopeHash,
  });
  assert.equal(imported.status, 'imported');
  importedChangeSet = imported.importChangeSetId!;
  record('imported', imported);
  const provenance = JSON.parse(
    readFileSync(
      join(projectRoot, 'assets/provenance', `${spec.name}.json`),
      'utf8',
    ),
  );
  assert.equal(provenance.source, 'external-authoring-tool');
  assert.equal(provenance.license, source.assetLicenses.join(', '));
  const external = provenance.transformations[0];
  assert.equal(external.version, 'external-art-output/1');
  assert.equal(external.tool, 'blender-mpfb');
  assert.equal(external.recipeSha256, source.outputs.recipe.sha256);
  assert.equal(external.sourceSha256, source.outputs.source.sha256);
  assert.equal(external.adapterSha256, source.adapterSha256);
  assert.equal(external.blenderVersion, source.toolVersions.blender);
  assert.equal(external.mpfbVersion, source.toolVersions.mpfb);
  importedModelPath = join(projectRoot, 'assets/imported', `${spec.name}.glb`);
  assert.equal(
    hash(readFileSync(importedModelPath)),
    source.outputs.model.sha256,
  );
  const { document: originalGlb } = readGlbContainer(bytes);
  const skins = originalGlb.skins as unknown[];
  const clips = originalGlb.animations as { channels: unknown[] }[];
  const images = originalGlb.images as unknown[];
  assert(
    skins.length > 0 && clips.length > 0 && images.length > 0,
    'The character acceptance must exercise actual skins, clips and textures',
  );
  report.glbPreservation = {
    exactOriginalBytes: true,
    sha256: source.outputs.model.sha256,
    skins: skins.length,
    clips: clips.length,
    animationChannels: clips.reduce(
      (sum, clip) => sum + clip.channels.length,
      0,
    ),
    images: images.length,
    materials: (originalGlb.materials as unknown[]).length,
    scope:
      'Complete original GLB preserved by import; no material, skin or animation removal. This does not establish native game animation binding admission.',
  };
  assert.equal(
    existsSync(join(projectRoot, 'assets/imported/source.blend')),
    false,
  );
  record('provenance', provenance);
  const manifest = readProjectManifest(
    join(projectRoot, 'project.aigame.json'),
  );
  const built = prepareNativePlayerPackage(
    projectRoot,
    { id: manifest.id, name: manifest.name, version: '1' },
    manifest.entry.scene,
    manifest.engine.version,
  );
  record('player-package', built.payload);
  report.project = {
    root: projectRoot,
    contract: 'game-project/7',
    packageSchema: built.payload.schemaVersion,
    importBytes: bytes.length,
    importedFilename: basename(importedModelPath),
    confirmationCount: 1,
    noRuntimeBlenderDependency: !JSON.stringify(built.payload).includes(
      'source.blend',
    ),
    coverage:
      'Ordinary project compilation after import. The project entry scene is empty; native model animation binding is not exercised or qualified by this check.',
  };
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = {
    name: error instanceof Error ? error.name : 'Error',
    code:
      error && typeof error === 'object' && 'code' in error ? error.code : null,
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : null,
  };
  process.exitCode = 1;
} finally {
  try {
    if (importedChangeSet) {
      changes!.rollback(importedChangeSet);
      assert.deepEqual(
        readFileSync(manifestPath!),
        manifestBefore,
        'Rollback must restore manifest byte-for-byte',
      );
      if (importedModelPath) assert.equal(existsSync(importedModelPath), false);
      report.rollback = {
        exactManifest: true,
        importedModelRemoved: true,
        sourcePreserved: existsSync(join(sourceDirectory, 'source.blend')),
      };
    }
  } catch (error) {
    report.status = 'failed';
    report.rollbackError = String(error);
    process.exitCode = 1;
  }
  registry?.dispose();
  record('report', report);
  console.log(
    JSON.stringify({
      status: report.status,
      outputDirectory,
      error: report.error ?? null,
      rollback: report.rollback ?? null,
    }),
  );
}
