import { ModelDocumentError } from '../contracts/model-error.ts';
import { startModelBuild } from './model-build-executor.ts';
import type { TaskExecution } from '../tasks/index.ts';
import type { ModelBuildArtifact } from './model-build.ts';

export type ModelTaskPayload = {
  source: string;
  materialSources?: [string, string][];
};
export function parseModelTaskPayload(input: unknown): ModelTaskPayload {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ModelDocumentError(
      'MODEL_TASK_INPUT',
      '',
      'Expected model task payload.',
    );
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).some(
      (key) => !['source', 'materialSources'].includes(key),
    ) ||
    typeof value.source !== 'string' ||
    (value.materialSources !== undefined &&
      (!Array.isArray(value.materialSources) ||
        value.materialSources.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== 2 ||
            row.some((cell) => typeof cell !== 'string'),
        )))
  )
    throw new ModelDocumentError(
      'MODEL_TASK_INPUT',
      '',
      'Invalid model task payload.',
    );
  const materialSources = value.materialSources as
    | [string, string][]
    | undefined;
  if (
    materialSources &&
    new Set(materialSources.map((row) => row[0])).size !==
      materialSources.length
  )
    throw new ModelDocumentError(
      'MODEL_TASK_INPUT',
      '',
      'Duplicate material dependency.',
    );
  return {
    source: value.source,
    ...(materialSources === undefined ? {} : { materialSources }),
  };
}

/** Fixed registered adapter: clients supply data, never worker URLs or executable callbacks. */
export function executeModelTask(
  payload: ModelTaskPayload,
): TaskExecution<ModelBuildArtifact> {
  return startModelBuild(payload.source, {
    materialSources:
      payload.materialSources && new Map(payload.materialSources),
  });
}
