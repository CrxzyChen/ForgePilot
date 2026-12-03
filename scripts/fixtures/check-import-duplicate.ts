import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ModelImportService } from '../../studio/model/model-import-service.ts';
import type { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import type { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { ModelImportResourceService } from '../../studio/model/model-import-resource-service.ts';
import { authorCopyTextureHistory } from './check-import-copy-texture-history.ts';

export async function checkImportDuplicate(
  root: string,
  service: ModelImportService,
  registry: StudioCommandRegistry,
  changes: StudioChangeSetService,
  sourceImportId: string,
  texture: { resourceId: string; sha256: string; path: string },
) {
  const baseline = service.query({ importId: sourceImportId });
  const addition = await changes.propose({
    summary: 'Author a local parameter overlay before copying',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          importId: sourceImportId,
          expectedDescriptorHash: baseline.descriptorHash,
          operations: [
            {
              kind: 'material.texture',
              id: baseline.document.materials[0].id,
              value: { resourceId: texture.resourceId, sha256: texture.sha256 },
            },
            {
              kind: 'node.add-parametric',
              id: 'part:copy-local-box',
              value: {
                name: 'Local box',
                parentId: null,
                materialId: baseline.document.materials[0].id,
                geometry: {
                  kind: 'box',
                  size: [{ parameter: 'parameter:width' }, 1, 1],
                },
                parameters: [{ id: 'parameter:width', value: 2 }],
              },
            },
          ],
        },
      },
    ],
  });
  changes.approve(addition.id);
  changes.apply(addition.id);
  const textureHistory = await authorCopyTextureHistory(
    root,
    service,
    changes,
    sourceImportId,
    texture,
  );
  const source = service.query({ importId: sourceImportId });
  const sourceBytes = readFileSync(join(root, source.descriptorPath));
  const input = {
    sourceImportId,
    expectedDescriptorHash: source.descriptorHash,
    importId: 'import:independent-copy',
    modelId: 'model:independent-copy',
    resourceId: 'resource:independent-copy',
  };
  const preview = service.duplicate(input);
  assert.equal(
    registry.execute('model.import.preview_duplicate', input).changed,
    false,
  );
  assert(!existsSync(join(root, preview.data.descriptorPath)));
  assert.throws(() =>
    service.duplicate({ ...input, resourceId: source.resourceId }),
  );
  assert.throws(() =>
    service.duplicate({ ...input, expectedDescriptorHash: '0'.repeat(64) }),
  );
  const proposal = await changes.propose({
    summary: 'Independent imported model copy',
    operations: [{ command: 'model.import.duplicate', input }],
  });
  assert(!existsSync(join(root, preview.data.descriptorPath)));
  changes.approve(proposal.id);
  // A new owner appearing after preview must invalidate approved bytes too.
  const phantom = join(root, 'models/phantom.model.json');
  writeFileSync(phantom, JSON.stringify({ modelId: input.modelId }));
  assert.throws(() => changes.apply(proposal.id), {
    code: 'CHANGESET_BASE_CHANGED',
  });
  assert.throws(
    () => service.duplicate(input),
    /Copy identity is already owned/,
  );
  // Preserve the evidence outside the project, restoring its exact base.
  renameSync(phantom, join(dirname(root), 'duplicate-phantom-evidence.json'));
  changes.apply(proposal.id);
  const copy = service.query({ importId: input.importId });
  assert.equal(copy.modelId, input.modelId);
  assert.equal(copy.resourceId, input.resourceId);
  assert.deepEqual(copy.document.meshes, source.document.meshes);
  assert.deepEqual(
    copy.document.nodes.find((node) => node.id === 'part:copy-local-box')
      ?.localParametric,
    source.document.nodes.find((node) => node.id === 'part:copy-local-box')
      ?.localParametric,
  );
  assert.deepEqual(
    readFileSync(join(root, source.descriptorPath)),
    sourceBytes,
  );
  assert.throws(() => service.duplicate(input));
  const copyDescriptor = JSON.parse(
    readFileSync(join(root, copy.descriptorPath), 'utf8'),
  );
  assert.equal(copyDescriptor.origin.descriptorHash, source.descriptorHash);
  assert.deepEqual(copy.origin, copyDescriptor.origin);
  const copyOverrides = JSON.parse(
    readFileSync(join(root, copyDescriptor.overridesPath), 'utf8'),
  );
  assert.equal(copyOverrides.images.length, 3);
  const alias = copyOverrides.images.find(
    (image: { resourceId: string }) =>
      image.resourceId === textureHistory.aliasId,
  );
  const revision = copyOverrides.images.find(
    (image: { sha256: string }) => image.sha256 === textureHistory.revisedHash,
  );
  assert.equal(alias.projectPath, copyOverrides.images[0].projectPath);
  assert.notEqual(revision.projectPath, alias.projectPath);
  assert.deepEqual(
    readFileSync(join(root, revision.projectPath)),
    textureHistory.revisedBytes,
  );
  assert.equal(copyOverrides.images[0].sha256, texture.sha256);
  assert.equal(copyOverrides.images[0].license, 'CC0-1.0');
  assert(
    copyOverrides.images[0].projectPath.startsWith(
      dirname(copy.descriptorPath).replaceAll('\\', '/') + '/',
    ),
  );
  assert.deepEqual(
    readFileSync(join(root, copyOverrides.images[0].projectPath)),
    readFileSync(join(root, texture.path)),
  );
  assert(
    copyDescriptor.sources.every((file: { projectPath: string }) =>
      file.projectPath.startsWith(
        dirname(copy.descriptorPath).replaceAll('\\', '/') + '/',
      ),
    ),
  );
  const sourceDirectory = join(root, dirname(source.descriptorPath));
  const heldSource = join(dirname(root), 'duplicate-held-source');
  const heldTexture = join(dirname(root), 'duplicate-held-texture.png');
  renameSync(join(root, texture.path), heldTexture);
  renameSync(sourceDirectory, heldSource);
  try {
    assert.deepEqual(
      service.query({ importId: input.importId }).document,
      copy.document,
    );
    const publication = service.preparePublication({
      importId: input.importId,
      expectedDescriptorHash: copy.descriptorHash,
    });
    assert.equal(publication.textureSnapshots[0].sha256, texture.sha256);
    assert.equal(publication.textureSnapshots[0].license, 'CC0-1.0');
    assert.equal(publication.textureSnapshots.length, 3);
    assert(
      publication.textureSnapshots.some(
        (image) =>
          image.resourceId === textureHistory.aliasId &&
          image.sha256 === texture.sha256,
      ),
    );
    assert(
      publication.textureSnapshots.some(
        (image) =>
          image.resourceId === texture.resourceId &&
          image.sha256 === textureHistory.revisedHash,
      ),
    );
    assert(publication.output.bytes.length > 0);
  } finally {
    renameSync(heldSource, sourceDirectory);
    renameSync(heldTexture, join(root, texture.path));
  }
  const resources = new ModelImportResourceService(
    root,
    service.inspectorExecutable,
  );
  const resourceInput = {
    path: copy.descriptorPath,
    resourceId: input.resourceId,
  };
  const unpublished = resources.query(resourceInput);
  assert(unpublished.canPublish);
  assert.deepEqual(unpublished.sourceOrigin, copy.origin);
  const publish = await changes.propose({
    summary: 'Publish an independently owned copied model',
    operations: [
      {
        command: 'model.resource.publish',
        input: {
          ...resourceInput,
          expectedSourceHash: unpublished.sourceHash,
          expectedManifestHash: unpublished.manifestHash,
          expectedArtifactHash: unpublished.artifactHash,
        },
      },
    ],
  });
  assert.equal(resources.query(resourceInput).artifactHash, null);
  changes.approve(publish.id);
  changes.apply(publish.id);
  const published = resources.query(resourceInput);
  assert(published.metadata);
  const provenance = JSON.parse(
    readFileSync(join(root, published.metadata.provenance), 'utf8'),
  );
  assert.equal(provenance.textureSnapshots[0].sha256, texture.sha256);
  assert.equal(provenance.textureSnapshots[0].license, 'CC0-1.0');
  assert.equal(provenance.textureSnapshots.length, 3);
  assert(
    provenance.textureSnapshots.some(
      (image: { sha256: string }) =>
        image.sha256 === textureHistory.revisedHash,
    ),
  );
  assert.equal(provenance.licenseScope, 'source-model-only');
  assert.equal(provenance.resourceId, input.resourceId);
  assert.equal(provenance.sourcePath, copy.descriptorPath);
  assert.deepEqual(provenance.origin, copy.origin);
  assert.deepEqual(service.query({ importId: sourceImportId }), source);
  changes.rollback(publish.id);
  assert.deepEqual(resources.query(resourceInput), unpublished);
  const replacement = Buffer.from(
    readFileSync(join(root, copyDescriptor.sources[0].projectPath)),
  );
  const nameOffset = replacement.indexOf(Buffer.from('Fixture'));
  assert(nameOffset >= 0);
  replacement.write('CopyRev', nameOffset, 'utf8');
  const replacementPath = 'incoming/independent-copy-revision.glb';
  writeFileSync(join(root, replacementPath), replacement);
  const reimportInput = {
    importId: input.importId,
    expectedDescriptorHash: copy.descriptorHash,
    sourcePath: replacementPath,
    files: [replacementPath],
  };
  const reimportPreview = service.reimport(reimportInput, true);
  assert.equal(reimportPreview.data.status, 'ready-to-reimport');
  const reimport = await changes.propose({
    summary: 'Reimport only the independent copy',
    operations: [
      {
        command: 'model.import.reimport',
        input: {
          ...reimportInput,
          expectedSnapshotHash: reimportPreview.data.report.snapshotHash,
        },
      },
    ],
  });
  changes.approve(reimport.id);
  changes.apply(reimport.id);
  const revised = service.query({ importId: input.importId });
  assert.notEqual(revised.descriptorHash, copy.descriptorHash);
  assert.deepEqual(revised.origin, copy.origin);
  assert.equal(revised.resourceId, copy.resourceId);
  assert.deepEqual(revised.document.meshes, copy.document.meshes);
  assert.deepEqual(
    revised.document.nodes.find((node) => node.id === 'part:copy-local-box')
      ?.localParametric,
    copy.document.nodes.find((node) => node.id === 'part:copy-local-box')
      ?.localParametric,
  );
  assert.deepEqual(service.query({ importId: sourceImportId }), source);
  changes.rollback(reimport.id);
  assert.deepEqual(service.query({ importId: input.importId }), copy);
  const edit = await changes.propose({
    summary: 'Edit only the independent copy',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          importId: input.importId,
          expectedDescriptorHash: copy.descriptorHash,
          operations: [
            {
              kind: 'node.rename',
              id: copy.document.nodes[0].id,
              value: 'Independent copy name',
            },
          ],
        },
      },
    ],
  });
  changes.approve(edit.id);
  changes.apply(edit.id);
  assert.equal(
    service.query({ importId: input.importId }).document.nodes[0].name,
    'Independent copy name',
  );
  assert.deepEqual(service.query({ importId: sourceImportId }), source);
  changes.rollback(edit.id);
  assert.deepEqual(service.query({ importId: input.importId }), copy);
  changes.rollback(proposal.id);
  assert(!existsSync(join(root, preview.data.descriptorPath)));
  assert.deepEqual(service.query({ importId: sourceImportId }), source);
  for (const id of [...textureHistory.revisions].reverse())
    changes.rollback(id);
  changes.rollback(addition.id);
  assert.deepEqual(service.query({ importId: sourceImportId }), baseline);
}
