import type { AssetCommand, AssetGenerationCapability, ProjectAsset, StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import { type StudioAssetJobBroker } from '../../workspace/asset-jobs/index.ts';
import { audioMasterSpec } from '../../workspace/audio-candidate-master.ts';
import { modelRevisionInput } from '../../workspace/asset-jobs/model-revision-source.ts';
import { ProjectError } from '../../contracts/project.ts';
import { CommandRegistry } from '../registry.ts';

export type AssetJobContext = {
  /** Request cancellation for local asynchronous candidate work only. */
  signal?: AbortSignal;
  jobs: Pick<
    StudioAssetJobBroker,
    | 'list'
    | 'providers'
    | 'estimate'
    | 'submit'
    | 'cancel'
    | 'registerToolOutput'
    | 'recommendCandidate'
    | 'regenerate'
    | 'masterCandidate'
    | 'registerModelRevision'
    | 'inspectCandidate'
  >;
  assets(): ProjectAsset[];
  authorizedRun?: (id: string) => Promise<StudioAssetJob>;
  authorizedRetry?: (id: string) => Promise<StudioAssetJob>;
};

function invalid(message: string): never {
  throw new ProjectError('ASSET_BROKER_ARGUMENT_INVALID', message);
}
function fields(
  input: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !names.includes(key))
  )
    return invalid('Invalid asset command arguments.');
  return input as Record<string, unknown>;
}
function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.length)
    return invalid(`${name} must be a non-empty string.`);
  return value;
}
function optionalText(value: unknown, name: string) {
  return value === undefined ? undefined : text(value, name);
}
function kind(value: unknown): AssetGenerationCapability {
  const checked = text(value, 'kind');
  if (
    checked !== 'image' &&
    checked !== 'soundEffect' &&
    checked !== 'music' &&
    checked !== 'speechGeneration' &&
    checked !== 'threeD'
  )
    throw new ProjectError(
      'ASSET_BROKER_KIND_INVALID',
      `Unsupported media capability: ${checked}`,
    );
  return checked;
}
function variants(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value))
    return invalid('variants must be a finite number.');
  return value;
}
function parameters(
  value: unknown,
): Record<string, string | number | boolean> | undefined {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some(
      (item) =>
        !['string', 'number', 'boolean'].includes(typeof item) ||
        (typeof item === 'number' && !Number.isFinite(item)),
    )
  )
    return invalid('parameters must contain scalar values.');
  return value as Record<string, string | number | boolean>;
}
function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) return invalid(`${name} must be an array.`);
  return value.map((item) => text(item, name));
}
function id(input: unknown) {
  const args = fields(input, ['id']);
  return { id: text(args.id, 'id') };
}
function empty(input: unknown): Record<string, never> {
  fields(input, []);
  return {};
}
function authority(action: AssetJobContext['authorizedRun']) {
  if (!action)
    throw new ProjectError(
      'ASSET_TOOL_AUTHORITY_REQUIRED',
      'An authorized tool host must approve provider execution.',
    );
  return action;
}

export const assetCommands = new CommandRegistry<
  AssetCommand,
  AssetJobContext,
  'async'
>({
  'asset.list': {
    parse: empty,
    async execute(_input, context) {
      return { assets: context.assets() };
    },
  },
  'asset.job_list': {
    parse: empty,
    async execute(_input, context) {
      return { jobs: context.jobs.list() };
    },
  },
  'asset.provider_health': {
    parse: empty,
    async execute(_input, context) {
      return { providers: context.jobs.providers() };
    },
  },
  'asset.inspect': {
    parse: id,
    async execute(input, context) {
      const asset = context.assets().find((item) => item.id === input.id);
      if (!asset)
        throw new ProjectError(
          'ENGINE_MCP_ASSET_NOT_FOUND',
          `资源不存在：${input.id}`,
        );
      return asset;
    },
  },
  'asset.cancel': {
    parse: id,
    async execute(input, context) {
      return context.jobs.cancel(input.id);
    },
  },
  'asset.resume': {
    parse: id,
    async execute(input, context) {
      return authority(context.authorizedRun)(input.id);
    },
  },
  'asset.retry': {
    parse: id,
    async execute(input, context) {
      return authority(context.authorizedRetry)(input.id);
    },
  },
  'asset.estimate': {
    parse(input) {
      const args = fields(input, ['kind', 'providerId', 'modelId', 'variants']);
      return {
        kind: args.kind === undefined ? 'image' : kind(args.kind),
        providerId: optionalText(args.providerId, 'providerId'),
        modelId: optionalText(args.modelId, 'modelId'),
        variants: variants(args.variants),
      };
    },
    async execute(input, context) {
      return context.jobs.estimate(input);
    },
  },
  'asset.generate': {
    parse(input) {
      const args = fields(input, [
        'kind',
        'providerId',
        'modelId',
        'parameters',
        'prompt',
        'outputName',
        'variants',
      ]);
      return {
        kind: kind(args.kind),
        providerId: optionalText(args.providerId, 'providerId'),
        modelId: optionalText(args.modelId, 'modelId'),
        parameters: parameters(args.parameters),
        prompt: text(args.prompt, 'prompt'),
        outputName: text(args.outputName, 'outputName'),
        variants: variants(args.variants),
      };
    },
    async execute(input, context) {
      const run = authority(context.authorizedRun);
      return run(context.jobs.submit(input).id);
    },
  },
  'asset.register_tool_output': {
    parse(input) {
      const args = fields(input, [
        'kind',
        'providerId',
        'modelId',
        'parameters',
        'prompt',
        'outputName',
        'sourcePath',
        'expectedSha256',
        'toolCallId',
        'idempotencyKey',
      ]);
      return {
        kind: kind(args.kind),
        providerId: text(args.providerId, 'providerId'),
        modelId: text(args.modelId, 'modelId'),
        parameters: parameters(args.parameters),
        prompt: text(args.prompt, 'prompt'),
        outputName: text(args.outputName, 'outputName'),
        sourcePath: text(args.sourcePath, 'sourcePath'),
        expectedSha256: text(args.expectedSha256, 'expectedSha256'),
        toolCallId: text(args.toolCallId, 'toolCallId'),
        idempotencyKey: text(args.idempotencyKey, 'idempotencyKey'),
      };
    },
    async execute(input, context) {
      return context.jobs.registerToolOutput(input);
    },
  },
  'asset.register_model_revision': {
    parse: modelRevisionInput,
    async execute(input, context) {
      return context.jobs.registerModelRevision(input, { signal: context.signal });
    },
  },
  'asset.recommend': {
    parse(input) {
      const args = fields(input, [
        'id',
        'candidateId',
        'reasons',
        'evidenceIds',
      ]);
      return {
        id: text(args.id, 'id'),
        candidateId: text(args.candidateId, 'candidateId'),
        reasons: strings(args.reasons, 'reasons'),
        evidenceIds:
          args.evidenceIds === undefined
            ? undefined
            : strings(args.evidenceIds, 'evidenceIds'),
      };
    },
    async execute(input, context) {
      return context.jobs.recommendCandidate(
        input.id,
        input.candidateId,
        input.reasons,
        input.evidenceIds ?? [],
      );
    },
  },
  'asset.regenerate': {
    parse(input) {
      const args = fields(input, ['id', 'candidateId', 'instruction']);
      return {
        id: text(args.id, 'id'),
        candidateId: text(args.candidateId, 'candidateId'),
        instruction: text(args.instruction, 'instruction'),
      };
    },
    async execute(input, context) {
      const run = authority(context.authorizedRun);
      return run(
        context.jobs.regenerate(input.id, input.candidateId, input.instruction)
          .id,
      );
    },
  },
  'asset.inspect_candidate': {
    parse(input) {
      const args = fields(input, ['id', 'candidateId']);
      return {
        id: text(args.id, 'id'),
        candidateId: text(args.candidateId, 'candidateId'),
      };
    },
    async execute(input, context) {
      return context.jobs.inspectCandidate(input.id, input.candidateId);
    },
  },
  'asset.master_audio': {
    parse(input) {
      const args = fields(input, [
        'id',
        'candidateId',
        'expectedSha256',
        'spec',
      ]);
      return {
        id: text(args.id, 'id'),
        candidateId: text(args.candidateId, 'candidateId'),
        expectedSha256: text(args.expectedSha256, 'expectedSha256'),
        spec: audioMasterSpec(args.spec),
      };
    },
    async execute(input, context) {
      return context.jobs.masterCandidate(
        input.id,
        input.candidateId,
        input.expectedSha256,
        input.spec,
      );
    },
  },
});

/** The bridge excludes workspace-only reads and all native review/approval operations. */
export const bridgedAssetCommands: ReadonlySet<AssetCommand> = new Set(
  assetCommands.commands.filter(
    (command) => command !== 'asset.list' && command !== 'asset.inspect',
  ),
);
