import type { SharedAssetWorkerInput } from '../contracts/library-operations.ts';
import { ProjectError } from '../contracts/project.ts';
import { commandError } from '../commands/command-result.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { buildAnimationResourcePreview } from '../animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from './model-resource-preview.ts';
import type { ImportWorkerInput } from './model-import-preview-builders.ts';

export type * from './model-import-preview-builders.ts';

process.once(
  'message',
  async (input:ImportWorkerInput | SharedAssetWorkerInput) => {
    const lifetime=new AbortController();
    const cancel=(message:unknown)=>{if(message&&typeof message==='object'&&'type'in message&&message.type==='cancel')lifetime.abort();};
    const disconnect=()=>lifetime.abort();
    process.on('message',cancel);process.once('disconnect',disconnect);
    let response;
    try {
      response = {
        type: 'result',
        result:
          'kind' in input && input.kind === 'shared-assets' ? await (await import('../asset-library/operations.ts')).executeSharedAssetOperation(input,lifetime.signal)
          : 'kind' in input && input.kind === 'animation-resource-preview' ? buildAnimationResourcePreview(input)
          : 'kind' in input && input.kind === 'resource-preview' ? buildModelResourcePreview(input)
          : (await import('./model-import-preview-builders.ts')).buildImportWorkerRequest(input),
      };
    } catch (error) {
      response = {
        type: 'error',
        ...(error instanceof ProjectError
          ? { projectError: commandError(error) }
          : {}),
        ...(error instanceof AnimationSourceError
          ? { animationDiagnostics: error.diagnostics }
          : {}),
        diagnostic:
          error instanceof ModelDocumentError
            ? error.diagnostic
            : {
                code: 'MODEL_IMPORT_PREVIEW_FAILED',
                path: '/import',
                message: error instanceof Error ? error.message : String(error),
              },
      };
    }
    process.removeListener('message',cancel);process.removeListener('disconnect',disconnect);
    if(process.connected)process.send?.(response, () => {if(process.connected)process.disconnect();});
  },
);
