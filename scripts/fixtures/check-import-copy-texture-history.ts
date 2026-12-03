import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelImportService } from '../../studio/model/model-import-service.ts';
import type { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { modelPng } from './model-png.ts';

/** Real decoded images; global fixture inputs are restored before copy/publication. */
export async function authorCopyTextureHistory(
  root: string,
  service: ModelImportService,
  changes: StudioChangeSetService,
  importId: string,
  texture: { resourceId: string; sha256: string; path: string },
) {
  const manifestPath = join(root, 'assets/asset-manifest.json');
  const manifestBytes = readFileSync(manifestPath);
  const imagePath = join(root, texture.path);
  const imageBytes = readFileSync(imagePath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const asset = manifest.assets.find(
    (item: { id: string }) => item.id === texture.resourceId,
  );
  assert(asset);
  const aliasId = 'asset:copy-texture-alias';
  assert(!manifest.assets.some((item: { id: string }) => item.id === aliasId));
  const revisions: string[] = [];
  const revisedBytes = modelPng(2, 255, 1, [0, 100, 255]);
  const revisedHash = createHash('sha256').update(revisedBytes).digest('hex');
  assert.notEqual(revisedHash, texture.sha256);
  const bind = async (resourceId: string, sha256: string) => {
    const current = service.query({ importId });
    const proposal = await changes.propose({
      summary: 'Retain copied texture alias and revision history',
      operations: [
        {
          command: 'model.import.edit',
          input: {
            importId,
            expectedDescriptorHash: current.descriptorHash,
            operations: [
              {
                kind: 'material.texture',
                id: current.document.materials[0].id,
                value: { resourceId, sha256 },
              },
            ],
          },
        },
      ],
    });
    changes.approve(proposal.id);
    changes.apply(proposal.id);
    revisions.push(proposal.id);
  };
  try {
    manifest.assets.push({ ...asset, id: aliasId });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    await bind(aliasId, texture.sha256);
    asset.sha256 = revisedHash;
    asset.bytes = revisedBytes.length;
    writeFileSync(imagePath, revisedBytes);
    writeFileSync(manifestPath, JSON.stringify(manifest));
    await bind(texture.resourceId, revisedHash);
  } finally {
    writeFileSync(imagePath, imageBytes);
    writeFileSync(manifestPath, manifestBytes);
  }
  return { revisions, revisedBytes, revisedHash, aliasId };
}
