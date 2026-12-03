import { buildModelGeometry } from '../../model/model-geometry.ts';
import { prepareNormalMappedGeometry } from '../../model/model-normal-preparation.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { applyModelOperations } from '../../model/model-commands.ts';
import { materialPreviewModelSource } from '../../model/material-preview-model.ts';

self.onmessage = (
  event: MessageEvent<{
    source: string;
    revision: number;
    operations?: unknown[];
    materialSources?: Map<string, string>;
    previewMaterialSource?: string;
  }>,
) => {
  const { revision } = event.data;
  try {
    const source =
      event.data.previewMaterialSource === undefined
        ? event.data.source
        : materialPreviewModelSource(
            event.data.source,
            event.data.previewMaterialSource,
          );
    const rawGeometry = buildModelGeometry(
      event.data.operations
        ? applyModelOperations(source, event.data.operations)
        : source,
      { materialSources: event.data.materialSources },
    );
    const geometry = rawGeometry.materials.some((m) => m.normalTexture)
      ? prepareNormalMappedGeometry(rawGeometry).geometry
      : rawGeometry;
    self.postMessage({ revision, geometry });
  } catch (error) {
    self.postMessage({
      revision,
      error:
        error instanceof ModelDocumentError
          ? error.diagnostic
          : { code: 'MODEL_PREVIEW_FAILED', path: '', message: String(error) },
    });
  }
};
