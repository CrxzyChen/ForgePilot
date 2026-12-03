import type { ModelBuildStartInput, ModelJobCommand, ModelJobCompletionContext } from '../../contracts/commands/model-jobs.ts';
import { ModelBuildJobs } from '../../model/model-build-jobs.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { CommandRegistry } from '../registry.ts';

export type ModelJobContext = {
  projectRoot: string;
  signal?: AbortSignal;
  getCurrentCompletion?: () => ModelJobCompletionContext | null;
};

function stringFields(
  input: unknown,
  fields: readonly string[],
): Record<string, string> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !fields.includes(key)) ||
    fields.some(
      (key) => typeof (input as Record<string, unknown>)[key] !== 'string',
    )
  )
    throw new ModelDocumentError(
      'MODEL_JOB_ARGUMENT',
      '',
      'Invalid model task command or arguments.',
    );
  return input as Record<string, string>;
}

function parseId(input: unknown): { id: string } {
  const args = stringFields(input, ['id']);
  return { id: args.id };
}

export const modelJobCommands = new CommandRegistry<
  ModelJobCommand,
  ModelJobContext
>({
  'model.build.start': {
    parse(input): ModelBuildStartInput {
      const args = stringFields(input, [
        'path',
        'expectedSourceHash',
        'idempotencyKey',
      ]);
      return {
        path: args.path,
        expectedSourceHash: args.expectedSourceHash,
        idempotencyKey: args.idempotencyKey,
      };
    },
    execute(args, context) {
      const completion = context.getCurrentCompletion?.() ?? null;
      return new ModelBuildJobs(context.projectRoot, {
        signal: context.signal,
      }).start(
        args,
        completion,
        context.getCurrentCompletion
          ? () => {
              const current = context.getCurrentCompletion!();
              if (
                (current?.completionRunId ?? null) !==
                (completion?.completionRunId ?? null)
              )
                throw new ModelDocumentError(
                  'MODEL_JOB_GOAL_CHANGED',
                  '',
                  'Goal changed before task submission; retry with current context.',
                );
            }
          : undefined,
      );
    },
  },
  'model.build.status': {
    parse: parseId,
    execute: (args, context) =>
      new ModelBuildJobs(context.projectRoot).get(args.id),
  },
  'model.build.cancel': {
    parse: parseId,
    execute: (args, context) =>
      new ModelBuildJobs(context.projectRoot).cancel(args.id),
  },
  'model.build.resume': {
    parse: parseId,
    execute(args, context) {
      return new ModelBuildJobs(context.projectRoot, {
        signal: context.signal,
      }).resume(
        args.id,
        context.getCurrentCompletion
          ? (original) => {
              const current = context.getCurrentCompletion!();
              if (
                (current?.completionRunId ?? null) !==
                (original?.completionRunId ?? null)
              )
                throw new ModelDocumentError(
                  'MODEL_JOB_GOAL_CONFLICT',
                  '',
                  'Resume belongs to another Goal; reopen the original Goal or submit a new task.',
                );
            }
          : undefined,
      );
    },
  },
  'model.build.result': {
    parse: parseId,
    execute(args, context) {
      const artifact = new ModelBuildJobs(context.projectRoot).artifact(
        args.id,
      );
      return {
        id: args.id,
        modelId: artifact.modelId,
        sourceHash: artifact.sourceHash,
        artifactHash: artifact.artifactHash,
        adapterTuple: artifact.adapterTuple,
        partCount: artifact.partCount,
        triangleCount: artifact.triangleCount,
        materialCount: artifact.materialCount,
        bounds: artifact.geometry.bounds,
        published: false,
      };
    },
  },
});
