import { ModelResourceService } from './model-resource-service.ts';
import { readModelPreviewSettings } from './model-preview-settings-file.ts';
import { modelPreviewSettingsHash, modelPreviewObservation } from './model-preview-settings.ts';
import { checkerObservationGlb, modelObservationDiagnostic } from './model-observation-diagnostic.ts';
import type { ModelObservationFocus } from './model-observation-focus.ts';
import type { ModelObservationLighting } from './model-observation-lighting.ts';
import { buildModelArtifact, type ModelBuildArtifact } from './model-build.ts';
import { modelObservationViews, type ModelObservationViewName } from './model-observation-views.ts';
import { ModelImportService } from './model-import-service.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export type ModelObservationPrepareInput = {
  kind: 'observation-prepare';
  projectRoot: string;
  inspectorExecutable: string;
  requestId: string;
  path: string;
  expectedSourceHash: string;
  views?: ModelObservationViewName[];
  lighting?: ModelObservationLighting;
  focus?: ModelObservationFocus;
  diagnostic?: 'uv-checker';
  previewSettingsHash?: string;
};

/** Runs in the bounded model worker, not in Electron's main event loop. */
export function prepareModelObservation(input: ModelObservationPrepareInput) {
  const previewHash = modelPreviewSettingsHash(
    input.previewSettingsHash,
    input,
  );
  const preview = previewHash
    ? readModelPreviewSettings(input.projectRoot, previewHash)
    : undefined;
  process.send?.({ type: 'progress', phase: 'reading' });
  const service = new ModelResourceService(
    input.projectRoot,
    input.inspectorExecutable,
  );
  let artifact: ModelBuildArtifact;
  let candidate: {
    output: { sha256: string; bytes: Buffer };
    guards: { path: string; sha256: string; bytes: number }[];
  };
  if (input.path.endsWith('/model.import.json')) {
    if (
      !/^models\/imports\/[a-f0-9]{64}\/model\.import\.json$/.test(input.path)
    )
      throw new ModelDocumentError(
        'MODEL_OBSERVATION_PATH',
        '/path',
        'Expected a canonical imported model descriptor.',
      );
    assertModelTransactionPaths(input.projectRoot, [input.path]);
    const descriptorPath = join(input.projectRoot, input.path);
    if (statSync(descriptorPath).size > 2 * 1024 * 1024)
      throw new ModelDocumentError(
        'MODEL_OBSERVATION_INPUT',
        '/path',
        'Import descriptor exceeded budget.',
      );
    const descriptorBytes = readFileSync(descriptorPath);
    if (
      createHash('sha256').update(descriptorBytes).digest('hex') !==
      input.expectedSourceHash
    )
      throw new ModelDocumentError(
        'MODEL_OBSERVATION_SOURCE_CONFLICT',
        '/expectedSourceHash',
        'Imported source changed before observation.',
      );
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    const imported = new ModelImportService(
      input.projectRoot,
      input.inspectorExecutable,
    );
    const args = {
      importId: descriptor.importId,
      expectedDescriptorHash: input.expectedSourceHash,
    };
    const prepared = imported.preparePublication(args);
    if (prepared.descriptorPath !== input.path)
      throw new ModelDocumentError(
        'MODEL_OBSERVATION_PATH',
        '/path',
        'Imported source identity mismatch.',
      );
    const preview = imported.previewData(args);
    const geometry = buildImportedGeometry(
      prepared.modelId,
      preview.document,
    ).geometry;
    artifact = {
      schemaVersion: '1.0.0',
      modelId: prepared.modelId,
      sourceHash: prepared.descriptorHash,
      artifactHash: prepared.output.geometryHash,
      adapterTuple: prepared.output.adapterTuple,
      geometry,
      partCount: geometry.meshes.length,
      triangleCount: geometry.triangleCount,
      materialCount: geometry.materials.length,
    };
    candidate = {
      output: prepared.output,
      guards: prepared.guards.map((guard) => {
        const bytes = Buffer.from(guard.content, 'base64');
        return {
          path: guard.path,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          bytes: bytes.length,
        };
      }),
    };
  } else {
    const prepared = service.prepareObservation(
      input.path,
      input.expectedSourceHash,
    );
    artifact = buildModelArtifact(prepared.source.source, {
      materialSources: prepared.materialSources,
    });
    candidate = prepared;
  }
  process.send?.({ type: 'progress', phase: 'building' });
  if (modelObservationDiagnostic(input.diagnostic)) {
    const bytes = checkerObservationGlb(candidate.output.bytes);
    candidate = {
      ...candidate,
      output: {
        bytes,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    };
  }
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: input.expectedSourceHash,
    viewport: [512, 512],
    ...(preview
      ? modelPreviewObservation(preview.settings)
      : {
          views: input.views,
          lighting: input.lighting,
          focus: input.focus,
        }),
    asset: {
      id: 'mesh:model-observation',
      kind: 'mesh',
      sourceHash: candidate.output.sha256,
      projectPath: 'model.glb',
    },
  });
  if (preview) candidate.guards.push(preview.guard);
  service.verifyObservationGuards(candidate.guards);
  return {
    kind: 'observation-prepare' as const,
    requestId: input.requestId,
    path: input.path,
    sourceHash: input.expectedSourceHash,
    glb: candidate.output.bytes,
    views,
    guards: candidate.guards,
  };
}
