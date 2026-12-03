import { generateTripo, inspectGlb, tripoModels, tripoParameterNames, validateTripoParameters } from './tripo.ts';
import type { AssetCandidateModelPreview, AssetCandidateModelPreviewRequest } from '../../contracts/asset-candidate-preview.ts';
import type { AssetCandidateModelPreviewSource } from '../../model/asset-candidate-preview.ts';
import { startAssetCandidateModelPreview } from '../../model/model-import-preview-executor.ts';
import type { AssetEstimate, AssetCandidateInspection } from '../../contracts/commands/asset-jobs.ts';
import type { AssetEstimateInput, AssetSubmitInput, AssetToolOutputInput, AssetModelRevisionInput } from '../../contracts/commands/asset-jobs.ts';
import type { AssetJobKind, AssetFailureCategory, AssetJobFailure, AssetJobAttempt, AssetCandidateMedia, AssetCandidate, StudioAssetJob, AssetModelDefinition, ProviderDefinition, AssetProviderConnection, AssetGenerationApprovalPolicy, AssetProviderHealth } from '../../contracts/commands/asset-jobs.ts';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

import { ProjectError } from '../../contracts/project.ts';
import { localProjectNamespace } from '../../project/project-schema.ts';
import type { StudioChangeSetService } from '../changesets/index.ts';
import type { StudioCommandRegistry } from '../studio-command-registry.ts';
import { readElevenLabsProviderFailure } from '../elevenlabs-provider-error.ts';
import { inspectAudioCandidate, inspectAudioCandidateDetails } from '../audio-candidate-inspection.ts';
import { audioMasterSpec, masterAudioCandidate } from '../audio-candidate-master.ts';
import { assertModelTransactionPaths } from '../../compiler/resource-path.ts';
import { withWorkspaceWriteLock } from '../workspace-write-lock.ts';
import { writeAtomicJson } from '../transactions/persistence.ts';
import { modelRevisionInput, readModelRevisionSource, readCandidateSource } from './model-revision-source.ts';
import { externalModelOutputJob } from './external-model-output.ts';
import type { ExternalArtLocalModel } from '../../contracts/external-art.ts';
import type { AssetImportReview, AssetImportReviewRequest, AssetImportReviewConfirm, AssetImportReviewCancel } from '../../contracts/asset-import-review.ts';
import type { StudioChangeSet, ChangeSetProposalInput } from '../../contracts/commands/changesets.ts';
import type { ReviewRevision } from '../changesets/review-revision.ts';
import { fingerprintChangeSetAssetSourceAsync } from '../changesets/asset-source-snapshot.ts';

type JobStore = { schemaVersion: '2.0.0'; jobs: StudioAssetJob[] };

type CandidateSelectionOptions = {
  reason?: string;
  artDirectionSkillId?: string;
  artDirectionSkillHash?: string;
  assetBriefId?: string;
  assetBriefHash?: string;
  sourceHashes?: string[];
  derivedContentHashes?: string[];
  license?: string;
  restrictions?: string[];
  importSettings?: Record<string, unknown>;
  references?: Array<{ scene?: string; objectId: string; componentId: string; property: string }>;
};
type CandidateImportSelection = {
  job: StudioAssetJob;
  candidate: AssetCandidate;
  reviewedBy: 'human' | 'configured-policy';
  options: CandidateSelectionOptions;
  decidedAt: string;
  reviewDecisionId: string;
  outputName: string;
  proposal: ChangeSetProposalInput;
};
type CandidateImportReviewSession = {
  request: AssetImportReviewRequest;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  signal: AbortSignal;
  expiresAt: number;
  preparation?: Promise<AssetImportReview>;
  review?: AssetImportReview;
  selection?: CandidateImportSelection;
  change?: StudioChangeSet;
  existing?: { change: StudioChangeSet; revision: ReviewRevision };
  expectedJob?: string;
  confirmation?: Promise<StudioAssetJob>;
  applied?: boolean;
};
const IMPORT_REVIEW_TTL_MS = 10 * 60 * 1000;
const IMPORT_REVIEW_LIMIT = 16;

export type StudioAssetJobBrokerOptions = {
  projectRoot: string;
  audioInspectorPath?: string;
  registry: StudioCommandRegistry;
  changes?: StudioChangeSetService;
  resolveCredential?: (id: string) => string;
  getCredentialRef?: (providerId: string) => string | null;
  getProviderConnection?: (
    providerId: string,
    credentialRef?: string,
  ) => AssetProviderConnection;
  getApprovalPolicy?: () => AssetGenerationApprovalPolicy;
  getCompletionContext?: () => {
    completionRunId: string;
    planStepId: string | null;
  } | null;
  onExternalLink?: (
    completionRunId: string,
    kind: 'toolCalls' | 'assetJobs' | 'reviewDecisions' | 'changeSets',
    id: string,
  ) => void;
  fetchImpl?: typeof fetch;
};

const safeName = /^[a-z0-9][a-z0-9._-]{0,95}$/u;
const workspaceIdPattern = /^[a-z0-9][a-z0-9-]{0,63}$/u;

const localModels: AssetModelDefinition[] = [
  {
    id: 'deterministic-image',
    label: '本地确定性图片（测试）',
    kind: 'image',
    adapter: 'local-placeholder',
    maxVariants: 4,
    costPerCandidateCny: 0,
    defaults: {},
  },
  {
    id: 'deterministic-sound-effect',
    label: '本地确定性音效（测试）',
    kind: 'soundEffect',
    adapter: 'local-placeholder',
    maxVariants: 4,
    costPerCandidateCny: 0,
    defaults: {},
  },
  {
    id: 'deterministic-music',
    label: '本地确定性音乐（测试）',
    kind: 'music',
    adapter: 'local-placeholder',
    maxVariants: 4,
    costPerCandidateCny: 0,
    defaults: {},
  },
  {
    id: 'deterministic-speech',
    label: '本地确定性语音（测试）',
    kind: 'speechGeneration',
    adapter: 'local-placeholder',
    maxVariants: 4,
    costPerCandidateCny: 0,
    defaults: {},
  },
];

const bailianModels: AssetModelDefinition[] = [
  {
    id: 'wan2.7-image-pro',
    label: 'Wan 2.7 Image Pro（高质量）',
    kind: 'image',
    adapter: 'aliyun-bailian-image',
    maxVariants: 4,
    defaults: { size: '2048*2048', watermark: false, promptExtend: true },
  },
  {
    id: 'wan2.7-image',
    label: 'Wan 2.7 Image（均衡）',
    kind: 'image',
    adapter: 'aliyun-bailian-image',
    maxVariants: 4,
    defaults: { size: '2048*2048', watermark: false, promptExtend: true },
  },
  {
    id: 'wan2.6-t2i',
    label: 'Wan 2.6 T2I（兼容）',
    kind: 'image',
    adapter: 'aliyun-bailian-image',
    maxVariants: 4,
    costPerCandidateCny: 0.14,
    defaults: { size: '1280*1280', watermark: false, promptExtend: true },
  },
  {
    id: 'wan2.5-t2i-preview',
    label: 'Wan 2.5 T2I Preview',
    kind: 'image',
    adapter: 'aliyun-bailian-image',
    maxVariants: 4,
    defaults: { size: '1280*1280', watermark: false, promptExtend: true },
  },
  {
    id: 'qwen-audio-3.0-tts-plus',
    label: 'Qwen Audio 3.0 TTS Plus（高质量）',
    kind: 'speechGeneration',
    adapter: 'aliyun-bailian-tts',
    maxVariants: 1,
    defaults: { voice: 'longanhuan_v3.6', format: 'wav', sampleRate: 24000 },
  },
  {
    id: 'qwen-audio-3.0-tts-flash',
    label: 'Qwen Audio 3.0 TTS Flash（快速）',
    kind: 'speechGeneration',
    adapter: 'aliyun-bailian-tts',
    maxVariants: 1,
    defaults: { voice: 'longanhuan_v3.6', format: 'wav', sampleRate: 24000 },
  },
];

const elevenLabsModels: AssetModelDefinition[] = [
  {
    id: 'eleven_text_to_sound_v2',
    label: 'ElevenLabs Text to Sound v2',
    kind: 'soundEffect',
    adapter: 'elevenlabs-sound-effect',
    maxVariants: 1,
    defaults: {
      durationSeconds: 1,
      loop: false,
      promptInfluence: 0.3,
      outputFormat: 'mp3_44100_128',
    },
  },
  {
    id: 'music_v2',
    label: 'Eleven Music v2',
    kind: 'music',
    adapter: 'elevenlabs-music',
    maxVariants: 1,
    defaults: { musicLengthMs: 30_000, outputFormat: 'mp3_48000_192' },
  },
];

const openAiModels: AssetModelDefinition[] = [
  {
    id: 'gpt-image-2',
    label: 'OpenAI GPT Image 2',
    kind: 'image',
    adapter: 'openai-image',
    maxVariants: 4,
    defaults: {
      size: '1024x1024',
      quality: 'medium',
      format: 'png',
      background: 'transparent',
    },
  },
];

function modelsFor(provider: ProviderDefinition): AssetModelDefinition[] {
  if (provider.id === 'tripo') return tripoModels;
  if (provider.models?.length) {
    return provider.models.map((model) => ({
      ...model,
      kind: model.kind,
    }));
  }
  if (
    provider.id === 'aliyun-bailian' ||
    provider.kind?.startsWith('aliyun-bailian')
  ) {
    return bailianModels.map((model) =>
      model.id === (provider.model ?? 'wan2.6-t2i')
        ? {
            ...model,
            costPerCandidateCny:
              provider.costPerCandidateCny ?? model.costPerCandidateCny,
          }
        : model,
    );
  }
  if (provider.id === 'openai' || provider.kind === 'openai') {
    return openAiModels;
  }
  if (provider.id === 'elevenlabs' || provider.kind === 'elevenlabs') {
    return elevenLabsModels;
  }
  if (
    provider.kind === 'local-placeholder' ||
    provider.kind === 'test-fixture'
  ) {
    return localModels;
  }
  return [];
}

function providerKind(provider: ProviderDefinition): string {
  if (provider.id === 'tripo') return 'tripo';
  if (
    provider.id === 'aliyun-bailian' ||
    provider.kind?.startsWith('aliyun-bailian')
  ) {
    return 'aliyun-bailian';
  }
  if (provider.id === 'openai' || provider.kind === 'openai') return 'openai';
  if (provider.id === 'elevenlabs' || provider.kind === 'elevenlabs') {
    return 'elevenlabs';
  }
  return provider.kind ?? 'unknown';
}

function builtInExternalProvider(
  id: 'openai' | 'aliyun-bailian' | 'elevenlabs' | 'tripo',
): ProviderDefinition {
  if (id === 'tripo')
    return {
      id,
      kind: 'tripo',
      paid: true,
      enabled: true,
      models: tripoModels,
      defaultModelByKind: { threeD: tripoModels[0]!.id },
    };
  if (id === 'openai') {
    return {
      id,
      kind: 'openai',
      paid: true,
      enabled: true,
      defaultModelByKind: { image: 'gpt-image-2' },
      models: structuredClone(openAiModels),
    };
  }
  if (id === 'elevenlabs') {
    return {
      id,
      kind: 'elevenlabs',
      paid: true,
      enabled: true,
      defaultModelByKind: {
        soundEffect: 'eleven_text_to_sound_v2',
        music: 'music_v2',
      },
      models: structuredClone(elevenLabsModels),
    };
  }
  return {
    id,
    kind: 'aliyun-bailian',
    paid: true,
    enabled: true,
    defaultModelByKind: {
      image: 'wan2.6-t2i',
      speechGeneration: 'qwen-audio-3.0-tts-flash',
    },
    models: structuredClone(bailianModels),
  };
}

function hash(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function atomicJson(path: string, value: unknown): void {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  if (existsSync(path)) rmSync(path, { force: true });
  renameSync(temporary, path);
}

function svgCandidate(prompt: string, variant: number): Buffer {
  const digest = createHash('sha256').update(`${prompt}:${variant}`).digest();
  const color = `#${digest.subarray(0, 3).toString('hex')}`;
  const accent = `#${digest.subarray(3, 6).toString('hex')}`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" shape-rendering="crispEdges"><rect width="64" height="64" fill="#101827"/><rect x="12" y="16" width="40" height="40" fill="${color}"/><rect x="28" y="4" width="8" height="32" fill="${accent}"/><rect x="5" y="20" width="9" height="32" fill="#758fff"/><rect x="50" y="20" width="9" height="32" fill="#758fff"/></svg>\n`,
    'utf8',
  );
}

function wavCandidate(prompt: string, variant: number): Buffer {
  const sampleRate = 8_000;
  const sampleCount = 1_600;
  const dataSize = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  const digest = createHash('sha256').update(`${prompt}:${variant}`).digest();
  const frequency = 110 + digest[0]!;
  for (let index = 0; index < sampleCount; index += 1) {
    const phase = (index * frequency) % sampleRate;
    const envelope = 1 - index / sampleCount;
    const sample = (phase < sampleRate / 2 ? 1 : -1) * 5_000 * envelope;
    buffer.writeInt16LE(Math.round(sample), 44 + index * 2);
  }
  return buffer;
}

export class StudioAssetJobBroker {
  readonly #root: string;
  readonly #registry: StudioCommandRegistry;
  readonly #changes?: StudioChangeSetService;
  readonly #storePath: string;
  readonly #auditPath: string;
  readonly #candidateRoot: string;
  readonly #audioInspectorPath: string;
  readonly #resolveCredential?: (id: string) => string;
  readonly #getCredentialRef?: (providerId: string) => string | null;
  readonly #getProviderConnection?: (
    providerId: string,
    credentialRef?: string,
  ) => AssetProviderConnection;
  readonly #getApprovalPolicy?: () => AssetGenerationApprovalPolicy;
  readonly #getCompletionContext?: StudioAssetJobBrokerOptions['getCompletionContext'];
  readonly #onExternalLink?: StudioAssetJobBrokerOptions['onExternalLink'];
  readonly #fetch: typeof fetch;
  readonly #abortControllers = new Map<
    string,
    { attemptId: string; controller: AbortController }
  >();
  #store: JobStore;
  #modelRevisionActive = false;
  readonly #importReviews = new Map<string, CandidateImportReviewSession>();

  constructor(options: StudioAssetJobBrokerOptions) {
    this.#root = resolve(options.projectRoot);
    this.#audioInspectorPath =
      options.audioInspectorPath ??
      resolve(
        import.meta.dirname,
        '../../../target/debug',
        process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
      );
    this.#registry = options.registry;
    this.#registry.lifetimeSignal?.addEventListener('abort', () => {
      for (const session of this.#importReviews.values()) {
        session.controller.abort();
        clearTimeout(session.timer);
      }
      this.#importReviews.clear();
    }, { once: true });
    this.#changes = options.changes;
    const localRoot = join(this.#root, '.aigame', 'local', 'asset-jobs');
    this.#candidateRoot = join(
      this.#root,
      '.aigame',
      'local',
      'asset-candidates',
    );
    this.#resolveCredential = options.resolveCredential;
    this.#getCredentialRef = options.getCredentialRef;
    this.#getProviderConnection = options.getProviderConnection;
    this.#getApprovalPolicy = options.getApprovalPolicy;
    this.#getCompletionContext = options.getCompletionContext;
    this.#onExternalLink = options.onExternalLink;
    this.#fetch = options.fetchImpl ?? fetch;
    this.#storePath = join(localRoot, 'jobs.json');
    this.#auditPath = join(localRoot, 'audit.jsonl');
    mkdirSync(localRoot, { recursive: true });
    mkdirSync(this.#candidateRoot, { recursive: true });
    const stored: unknown = existsSync(this.#storePath)
      ? JSON.parse(readFileSync(this.#storePath, 'utf8'))
      : { schemaVersion: '2.0.0', jobs: [] };
    if (
      !stored ||
      typeof stored !== 'object' ||
      (stored as JobStore).schemaVersion !== '2.0.0' ||
      !Array.isArray((stored as JobStore).jobs)
    ) {
      throw new ProjectError(
        'ASSET_JOB_STORE_VERSION_UNSUPPORTED',
        '资产任务存储版本不受支持；原文件未修改，请使用当前格式的新项目夹具。',
      );
    }
    this.#store = stored as JobStore;
    for (const job of this.#store.jobs) {
      if (
        !job ||
        ![
          'image',
          'soundEffect',
          'music',
          'speechGeneration',
          'threeD',
        ].includes(job.kind) ||
        'legacyMigration' in job ||
        typeof job.idempotencyKey !== 'string' ||
        typeof job.toolCallId !== 'string' ||
        !Array.isArray(job.attemptHistory) ||
        !Array.isArray(job.candidates) ||
        !job.retryPolicy ||
        !job.progress ||
        job.candidates.some(
          (candidate) => !candidate.media || !candidate.artifactId,
        )
      ) {
        throw new ProjectError(
          'ASSET_JOB_STORE_INVALID',
          '资产任务记录不完整；原文件未修改。',
        );
      }
    }
  }

  list(): StudioAssetJob[] {
    this.#reconcileImports();
    return structuredClone(this.#store.jobs).sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
  }

  providers(): AssetProviderHealth[] {
    return this.#providerDocument().providers.map((provider) =>
      this.health(provider.id),
    );
  }

  health(id: string): AssetProviderHealth {
    const provider = this.#provider(id);
    const kind = providerKind(provider);
    const testOnly = kind === 'local-placeholder' || kind === 'test-fixture';
    const connection = this.#connection(id);
    let available = provider.enabled !== false;
    let reason = available
      ? 'ready'
      : 'provider is disabled in project configuration';
    if (testOnly) {
      available = true;
      reason = 'test-only deterministic generator; not a production AI service';
    } else if (
      kind === 'aliyun-bailian' ||
      kind === 'openai' ||
      kind === 'elevenlabs' ||
      kind === 'tripo'
    ) {
      const credentialRef = connection.credentialRef;
      if (!credentialRef) {
        available = false;
        reason =
          'select an encrypted OS credential reference in AI Tools settings';
      } else if (!this.#resolveCredential) {
        available = false;
        reason = 'credential vault is unavailable in this host';
      }
    } else {
      available = false;
      reason = `unsupported provider adapter: ${kind}`;
    }
    const models = modelsFor(provider).map((model) => {
      let modelAvailable = model.enabled !== false && available;
      let modelReason = modelAvailable ? 'ready' : reason;
      if (
        model.adapter === 'aliyun-bailian-tts' &&
        (!connection.workspaceId || connection.region !== 'cn-beijing')
      ) {
        modelAvailable = false;
        modelReason = '非实时语音需要北京地域的百炼 Workspace ID';
      }
      return {
        id: model.id,
        label: model.label ?? model.id,
        kind: model.kind,
        available: modelAvailable,
        reason: modelReason,
        maxVariants: Math.max(1, Math.min(6, model.maxVariants ?? 4)),
        promptMaxCharacters: this.#promptLimit(model),
        costPerCandidateCny: Math.max(
          0,
          model.costPerCandidateCny ?? provider.costPerCandidateCny ?? 0,
        ),
        costConfigured:
          typeof model.costPerCandidateCny === 'number' ||
          typeof provider.costPerCandidateCny === 'number',
        defaults: structuredClone(model.defaults ?? {}),
      };
    });
    return {
      id,
      kind,
      model: provider.model ?? null,
      available,
      paid: provider.paid === true,
      testOnly,
      reason,
      costPerCandidateCny: Math.max(0, provider.costPerCandidateCny ?? 0),
      models,
    };
  }

  estimate(input: AssetEstimateInput): AssetEstimate {
    const kind = input.kind ?? 'image';
    const route = this.#resolveRoute(kind, input.providerId);
    const provider = route.provider;
    const requestedKind = modelsFor(provider).find(
      (candidate) => candidate.id === input.modelId,
    )?.kind;
    const model = this.#model(
      provider,
      input.modelId ?? route.modelId,
      requestedKind ?? kind,
    );
    const variants = Math.max(
      1,
      Math.min(model.maxVariants ?? 4, input.variants ?? 2),
    );
    return {
      providerId: provider.id,
      modelId: model.id,
      variants,
      promptMaxCharacters: this.#promptLimit(model),
      currency: 'CNY',
      estimatedCostCny: Number(
        (
          variants *
          Math.max(
            0,
            model.costPerCandidateCny ?? provider.costPerCandidateCny ?? 0,
          )
        ).toFixed(4),
      ),
      costConfigured:
        typeof model.costPerCandidateCny === 'number' ||
        typeof provider.costPerCandidateCny === 'number',
    };
  }

  submit(input: AssetSubmitInput): StudioAssetJob {
    if (
      !['image', 'soundEffect', 'music', 'speechGeneration', 'threeD'].includes(
        input.kind,
      )
    ) {
      throw new ProjectError(
        'ASSET_JOB_KIND_INVALID',
        '资源任务类型必须是 image、soundEffect、music、speechGeneration 或 threeD。',
      );
    }
    if (!input.prompt.trim() || input.prompt.length > 4_000) {
      throw new ProjectError(
        'ASSET_JOB_PROMPT_INVALID',
        '资源提示词必须为 1–4000 字符。',
      );
    }
    if (!safeName.test(input.outputName)) {
      throw new ProjectError(
        'ASSET_JOB_NAME_INVALID',
        '输出文件名必须是安全的小写文件名。',
      );
    }
    const kind = input.kind;
    const route = this.#resolveRoute(
      kind,
      input.providerId,
      input.modelId,
      input.credentialRef,
    );
    const provider = route.provider;
    const model = this.#model(provider, route.modelId, kind);
    const effectiveConnection = this.#connection(
      provider.id,
      route.credentialRef,
    );
    if (model.kind !== kind) {
      throw new ProjectError(
        'ASSET_JOB_MODEL_KIND_MISMATCH',
        `模型 ${model.id} 不支持 ${kind} 任务。`,
      );
    }
    const now = new Date().toISOString();
    const estimate = this.estimate({
      kind,
      providerId: provider.id,
      modelId: model.id,
      variants: input.variants,
    });
    const parameters = {
      ...structuredClone(model.defaults ?? {}),
      ...structuredClone(input.parameters ?? {}),
    };
    this.#validateParameters(model, parameters);
    if (model.adapter === 'tripo' && parameters.imagePath) {
      parameters.imageSha256 = hash(
        this.#tripoReference(String(parameters.imagePath)).bytes,
      );
    }
    this.#validatePrompt(model, input.prompt);
    const completionContext = this.#getCompletionContext?.() ?? null;
    const jobId = `asset-job:${randomUUID()}`;
    const job: StudioAssetJob = {
      id: jobId,
      idempotencyKey: `idem:${randomUUID()}`,
      completionRunId:
        input.completionRunId ?? completionContext?.completionRunId ?? null,
      planStepId: input.planStepId ?? completionContext?.planStepId ?? null,
      toolCallId:
        input.toolCallId ??
        `tool-call:asset/${jobId.replace(/^asset-job:/u, '')}`,
      executionSource: 'broker-provider',
      kind,
      requestedKind: input.kind,
      providerId: provider.id,
      credentialRef: effectiveConnection.credentialRef ?? null,
      modelId: model.id,
      endpointClass:
        providerKind(provider) === 'local-placeholder'
          ? 'local'
          : model.adapter === 'aliyun-bailian-image' ||
              model.adapter === 'tripo'
            ? 'asynchronous'
            : 'synchronous',
      parameterSchemaId: `media-parameters:${provider.id}/${model.id}`,
      routeSource: input.providerId ? 'request-override' : route.routeSource,
      parameters,
      prompt: input.prompt.trim(),
      outputName: input.outputName,
      variants: estimate.variants,
      attempts: 0,
      attemptHistory: [],
      retryPolicy: {
        maxAttempts: 3,
        backoffBaseMs: 1_000,
        backoffCapMs: 30_000,
        nextRetryAt: null,
      },
      status: provider.paid === true ? 'awaitingApproval' : 'queued',
      candidates: [],
      selectedCandidateId: null,
      importedAssetId: null,
      importChangeSetId: null,
      reviewDecisionId: null,
      rejectedCandidateIds: [],
      regeneration: null,
      error: null,
      failure: null,
      progress: {
        stage: 'queued',
        fraction: 0,
        message: provider.paid === true ? '等待供应商调用审批' : '任务已排队',
      },
      providerOperationId: null,
      remoteCancellationGuaranteed: false,
      estimatedCostCny: estimate.estimatedCostCny,
      costEstimateConfigured: estimate.costConfigured,
      actualCostCny: null,
      approval: null,
      createdAt: now,
      updatedAt: now,
    };
    this.#store.jobs.push(job);
    this.#save();
    this.#publishCompletionLinks(job);
    this.#audit('asset-job.submitted', job, {
      capability: job.kind,
      routeSource: job.routeSource,
    });
    return structuredClone(job);
  }

  registerToolOutput(input: AssetToolOutputInput): StudioAssetJob {
    if (
      !['image', 'soundEffect', 'music', 'speechGeneration'].includes(
        input.kind,
      )
    ) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_KIND_INVALID',
        'Codex 媒体工具输出类型无效。',
      );
    }
    if (!input.prompt.trim() || input.prompt.length > 4_000) {
      throw new ProjectError(
        'ASSET_JOB_PROMPT_INVALID',
        '资源提示词必须为 1–4000 字符。',
      );
    }
    if (!safeName.test(input.outputName)) {
      throw new ProjectError(
        'ASSET_JOB_NAME_INVALID',
        '输出文件名必须是安全的小写文件名。',
      );
    }
    if (!/^idem:[a-z0-9][a-z0-9_-]*$/u.test(input.idempotencyKey)) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_IDEMPOTENCY_INVALID',
        'Codex 媒体工具输出需要稳定的 idem: 幂等键。',
      );
    }
    if (!/^tool-call:[a-z0-9][a-z0-9_./-]*$/u.test(input.toolCallId)) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_CALL_ID_INVALID',
        'Codex 媒体工具输出需要稳定的 tool-call: ID。',
      );
    }
    const existing = this.#store.jobs.find(
      (job) => job.idempotencyKey === input.idempotencyKey,
    );
    if (existing) return structuredClone(existing);
    if (!/^[a-z][a-z0-9._-]{1,95}$/u.test(input.providerId)) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_PROVIDER_INVALID',
        'Codex 媒体工具 Provider ID 无效。',
      );
    }
    const provider = this.#provider(input.providerId);
    const model = this.#model(provider, input.modelId, input.kind);
    if (model.kind !== input.kind) {
      throw new ProjectError(
        'ASSET_JOB_MODEL_KIND_MISMATCH',
        `模型 ${model.id} 不支持 ${input.kind} 任务。`,
      );
    }
    const sourcePath = resolve(input.sourcePath);
    const candidateRelative = relative(this.#candidateRoot, sourcePath);
    if (
      !candidateRelative ||
      candidateRelative.startsWith('..') ||
      candidateRelative.includes(':')
    ) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_SOURCE_REJECTED',
        'Codex 媒体工具输出必须先写入 Studio 受控候选目录。',
      );
    }
    if (!existsSync(sourcePath)) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_SOURCE_MISSING',
        'Codex 媒体工具输出文件不存在。',
      );
    }
    const stats = statSync(sourcePath);
    if (!stats.isFile() || stats.size === 0 || stats.size > 32 * 1024 * 1024) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_SOURCE_INVALID',
        'Codex 媒体工具输出必须是小于 32 MiB 的非空普通文件。',
      );
    }
    const bytes = readFileSync(sourcePath);
    const actualSha256 = hash(bytes);
    if (
      !/^[a-f0-9]{64}$/u.test(input.expectedSha256) ||
      actualSha256 !== input.expectedSha256
    ) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_HASH_MISMATCH',
        'Codex 媒体工具输出哈希不匹配。',
      );
    }
    const extension = extname(sourcePath).toLowerCase();
    const mime =
      extension === '.png'
        ? 'image/png'
        : extension === '.jpg' || extension === '.jpeg'
          ? 'image/jpeg'
          : extension === '.webp'
            ? 'image/webp'
            : extension === '.svg'
              ? 'image/svg+xml'
              : extension === '.wav'
                ? 'audio/wav'
                : extension === '.mp3'
                  ? 'audio/mpeg'
                  : '';
    if (
      !mime ||
      (input.kind === 'image' && !mime.startsWith('image/')) ||
      (input.kind !== 'image' && !mime.startsWith('audio/'))
    ) {
      throw new ProjectError(
        'ASSET_TOOL_OUTPUT_MIME_REJECTED',
        'Codex 媒体工具输出格式与声明能力不匹配。',
      );
    }
    const now = new Date().toISOString();
    const completionContext = this.#getCompletionContext?.() ?? null;
    const job: StudioAssetJob = {
      id: `asset-job:${randomUUID()}`,
      idempotencyKey: input.idempotencyKey,
      completionRunId:
        input.completionRunId ?? completionContext?.completionRunId ?? null,
      planStepId: input.planStepId ?? completionContext?.planStepId ?? null,
      toolCallId: input.toolCallId,
      executionSource: 'codex-media-tool',
      kind: input.kind,
      requestedKind: input.kind,
      providerId: provider.id,
      credentialRef: null,
      modelId: model.id,
      endpointClass: 'local',
      parameterSchemaId: `media-parameters:${provider.id}/${model.id}`,
      routeSource: 'request-override',
      parameters: structuredClone(input.parameters ?? {}),
      prompt: input.prompt.trim(),
      outputName: input.outputName,
      variants: 1,
      attempts: 1,
      attemptHistory: [
        {
          id: `asset-attempt:${randomUUID()}`,
          number: 1,
          status: 'succeeded',
          startedAt: now,
          finishedAt: now,
          reconciliation: 'not-required',
        },
      ],
      retryPolicy: {
        maxAttempts: 3,
        backoffBaseMs: 1_000,
        backoffCapMs: 30_000,
        nextRetryAt: null,
      },
      status: 'awaitingReview',
      candidates: [],
      selectedCandidateId: null,
      importedAssetId: null,
      importChangeSetId: null,
      reviewDecisionId: null,
      rejectedCandidateIds: [],
      regeneration: null,
      error: null,
      failure: null,
      progress: {
        stage: 'finalizing',
        fraction: 1,
        message: 'Codex 媒体工具输出已登记，等待审核',
      },
      providerOperationId: null,
      remoteCancellationGuaranteed: false,
      estimatedCostCny: 0,
      costEstimateConfigured: false,
      actualCostCny: null,
      approval: null,
      createdAt: now,
      updatedAt: now,
    };
    job.candidates = [this.#candidateRecord(job, sourcePath, bytes, mime)];
    this.#store.jobs.push(job);
    this.#save();
    this.#publishCompletionLinks(job);
    this.#audit('asset-job.tool-output-registered', job, {
      toolCallId: input.toolCallId,
      candidateId: job.candidates[0]?.id,
      sourceSha256: actualSha256,
      authorizationInference: 'none',
    });
    return structuredClone(job);
  }

  run(id: string): StudioAssetJob {
    const job = this.#job(id);
    this.#assertRunnable(job);
    const provider = this.#provider(job.providerId);
    if (provider.paid === true) {
      job.status = 'awaitingApproval';
      job.error = null;
      job.failure = null;
      job.progress = {
        stage: 'queued',
        fraction: 0,
        message: '等待供应商调用审批',
      };
      job.updatedAt = new Date().toISOString();
      this.#save();
      return structuredClone(job);
    }
    job.status = 'running';
    job.attempts += 1;
    this.#beginAttempt(job);
    job.progress = {
      stage: 'processing',
      fraction: 0.25,
      message: '本地确定性生成器正在创建候选',
    };
    job.updatedAt = new Date().toISOString();
    job.error = null;
    this.#save();
    if (
      provider.kind !== 'local-placeholder' &&
      provider.kind !== 'test-fixture'
    ) {
      return this.#fail(
        job,
        'ASSET_PROVIDER_NOT_CONNECTED: provider adapter is not installed',
      );
    }
    if (job.attempts <= (provider.failFirstAttempts ?? 0)) {
      return this.#fail(
        job,
        'ASSET_PROVIDER_TRANSIENT: simulated provider failure',
      );
    }
    const directory = join(this.#candidateRoot, id.replace(':', '_'));
    mkdirSync(directory, { recursive: true });
    job.candidates = Array.from({ length: job.variants }, (_, offset) => {
      const variant = offset + 1;
      const extension = job.kind === 'image' ? '.svg' : '.wav';
      const stem = job.outputName.replace(/\.[^.]+$/u, '');
      const path = join(directory, `${stem}-v${variant}${extension}`);
      const bytes =
        job.kind === 'image'
          ? svgCandidate(job.prompt, variant)
          : wavCandidate(job.prompt, variant);
      writeFileSync(path, bytes);
      return this.#candidateRecord(
        job,
        path,
        bytes,
        job.kind === 'image' ? 'image/svg+xml' : 'audio/wav',
      );
    });
    job.status = 'awaitingReview';
    job.progress = {
      stage: 'finalizing',
      fraction: 1,
      message: '候选已就绪，等待审核',
    };
    job.updatedAt = new Date().toISOString();
    this.#finishAttempt(job, 'succeeded', 'not-required');
    this.#save();
    return structuredClone(job);
  }

  async runAsync(id: string): Promise<StudioAssetJob> {
    return this.#runAsync(id, false);
  }

  async approveAndRun(
    id: string,
    authority: 'human' | 'codex' = 'human',
  ): Promise<StudioAssetJob> {
    const job = this.#job(id);
    if (
      job.providerId === 'tripo' &&
      ['awaitingReview', 'awaitingImportApproval', 'imported'].includes(
        job.status,
      )
    )
      return structuredClone(job);
    if (job.providerId === 'tripo' && job.status === 'running')
      return this.resumeWithPolicy(id);
    this.#assertRunnable(job);
    const provider = this.#provider(job.providerId);
    if (provider.paid === true) {
      job.approval = {
        approvedBy: authority,
        policy: 'always',
        approvedAt: new Date().toISOString(),
        estimateCny: job.estimatedCostCny,
        estimateConfigured: job.costEstimateConfigured,
        modelId: job.modelId,
        parametersSha256: hash(JSON.stringify(job.parameters)),
      };
      this.#save();
    }
    return this.#runAsync(id, true);
  }

  async runWithPolicy(id: string): Promise<StudioAssetJob> {
    const job = this.#job(id);
    this.#assertRunnable(job);
    const provider = this.#provider(job.providerId);
    if (provider.paid !== true) return this.#runAsync(id, false);
    const policy = this.#approvalPolicy();
    // A task grant must never authorize an old or unrelated paid test job.
    if (
      policy.authorizationId &&
      (!policy.completionRunId ||
        job.completionRunId !== policy.completionRunId)
    ) {
      return this.#runAsync(id, false);
    }
    const approved =
      policy.mode === 'auto' ||
      (policy.mode === 'budget' &&
        job.costEstimateConfigured &&
        job.estimatedCostCny <= policy.autoApproveMaxCny);
    if (!approved) return this.#runAsync(id, false);
    job.approval = {
      approvedBy: 'policy',
      ...(policy.authorizationId
        ? { authorizationId: policy.authorizationId }
        : {}),
      policy: policy.mode,
      approvedAt: new Date().toISOString(),
      estimateCny: job.estimatedCostCny,
      estimateConfigured: job.costEstimateConfigured,
      modelId: job.modelId,
      parametersSha256: hash(JSON.stringify(job.parameters)),
    };
    this.#save();
    return this.#runAsync(id, true);
  }

  async resumeWithPolicy(id: string): Promise<StudioAssetJob> {
    const job = this.#job(id);
    if (
      job.providerId === 'tripo' &&
      job.status === 'running' &&
      !this.#abortControllers.has(id)
    ) {
      if (!job.providerOperationId && job.providerSubmissionPending)
        return this.#fail(
          job,
          'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS: 原提交结果未知，禁止自动重提。',
        );
      this.#finishAttempt(job, 'failed', 'not-required');
      job.status = 'queued';
      this.#save();
      return this.#runAsync(id, Boolean(job.approval));
    }
    if (['running', 'awaitingReview', 'imported'].includes(job.status)) {
      return structuredClone(job);
    }
    if (job.status !== 'queued' && job.status !== 'awaitingApproval') {
      throw new ProjectError(
        'ASSET_JOB_NOT_RESUMABLE',
        '仅排队或等待授权的任务可恢复；失败任务须走安全重试。',
      );
    }
    return this.runWithPolicy(id);
  }

  async #runAsync(id: string, humanApproved: boolean): Promise<StudioAssetJob> {
    const job = this.#job(id);
    this.#assertRunnable(job);
    const provider = this.#provider(job.providerId);
    const model = this.#model(provider, job.modelId, job.kind);
    try {
      // Recheck queued jobs created by an older Studio before resolving secrets
      // or spending an attempt. Never silently truncate an approved prompt.
      this.#validatePrompt(model, job.prompt);
    } catch (error) {
      if (error instanceof ProjectError)
        return this.#fail(job, `${error.code}: ${error.message}`);
      throw error;
    }
    if (
      provider.kind === 'local-placeholder' ||
      provider.kind === 'test-fixture'
    ) {
      return this.run(id);
    }
    if (provider.paid === true && !humanApproved) {
      job.status = 'awaitingApproval';
      job.error = null;
      job.updatedAt = new Date().toISOString();
      this.#save();
      return structuredClone(job);
    }
    if (
      !['aliyun-bailian', 'openai', 'elevenlabs', 'tripo'].includes(
        providerKind(provider),
      )
    ) {
      return this.#fail(
        job,
        `ASSET_PROVIDER_NOT_CONNECTED: unsupported adapter ${provider.kind ?? 'unknown'}`,
      );
    }
    if (
      model.adapter !== 'aliyun-bailian-image' &&
      model.adapter !== 'aliyun-bailian-tts' &&
      model.adapter !== 'openai-image' &&
      model.adapter !== 'elevenlabs-sound-effect' &&
      model.adapter !== 'elevenlabs-music' &&
      model.adapter !== 'tripo'
    ) {
      return this.#fail(
        job,
        `ASSET_PROVIDER_KIND_UNSUPPORTED: ${model.id} has no production adapter`,
      );
    }
    const health = this.health(provider.id);
    if (!health.available) {
      return this.#fail(job, `ASSET_PROVIDER_UNAVAILABLE: ${health.reason}`);
    }
    const connection = this.#connection(
      provider.id,
      job.credentialRef ?? undefined,
    );
    const credentialRef = connection.credentialRef;
    if (!credentialRef || !this.#resolveCredential) {
      return this.#fail(job, 'ASSET_PROVIDER_CREDENTIAL_MISSING');
    }
    const controller = new AbortController();
    job.status = 'running';
    job.attempts += 1;
    this.#beginAttempt(job);
    const attemptId = job.attemptHistory.at(-1)!.id;
    this.#abortControllers.set(id, { attemptId, controller });
    const current = () =>
      !controller.signal.aborted &&
      job.status === 'running' &&
      job.attemptHistory.at(-1)?.id === attemptId &&
      this.#abortControllers.get(id)?.attemptId === attemptId;
    job.error = null;
    job.failure = null;
    job.progress = {
      stage: 'submitted',
      fraction: 0.1,
      message: '正在向供应商提交任务',
    };
    job.updatedAt = new Date().toISOString();
    this.#save();
    let resolvedCredentialSecret: string | null = null;
    try {
      resolvedCredentialSecret = this.#resolveCredential(credentialRef);
      const apiKey = resolvedCredentialSecret;
      if (model.adapter === 'tripo') {
        let image:
          | { bytes: Uint8Array; name: string; mime: string }
          | undefined;
        if (!job.providerOperationId && job.parameters.imagePath) {
          image = this.#tripoReference(String(job.parameters.imagePath));
          if (hash(image.bytes) !== job.parameters.imageSha256)
            throw new ProjectError(
              'ASSET_JOB_PARAMETER_INVALID',
              '参考图片在审批后已改变，请重新创建生成任务。',
            );
        }
        const result = await generateTripo({
          fetch: this.#fetch,
          apiKey,
          model: model.id,
          prompt: job.prompt,
          parameters: job.parameters,
          signal: controller.signal,
          operationId: job.providerOperationId,
          submissionPending: job.providerSubmissionPending === true,
          image,
          submitting: () => {
            job.providerSubmissionPending = true;
            this.#save();
          },
          rejected: () => {
            job.providerSubmissionPending = false;
            this.#save();
          },
          submitted: (operationId) => {
            job.providerOperationId = operationId;
            job.providerSubmissionPending = false;
            this.#save();
          },
          progress: (fraction) => {
            if (current()) {
              job.progress = {
                stage: 'processing',
                fraction,
                message: job.parameters.operation ? 'Tripo 正在处理模型' : 'Tripo 正在生成模型',
              };
              this.#save();
            }
          },
        });
        if (!current()) return structuredClone(job);
        const { bytes } = result;
        const directory = join(this.#candidateRoot, id.replace(':', '_'));
        mkdirSync(directory, { recursive: true });
        const path = join(
          directory,
          this.#outputNameForCandidate(job.outputName, 'model/gltf-binary'),
        );
        writeFileSync(path, bytes);
        job.candidates = [
          this.#candidateRecord(job, path, bytes, 'model/gltf-binary'),
        ];
        if (result.preview) {
          const previewPath = join(
            directory,
            'preview.' +
              (result.preview.mime === 'image/png'
                ? 'png'
                : result.preview.mime === 'image/webp'
                  ? 'webp'
                  : 'jpg'),
          );
          writeFileSync(previewPath, result.preview.bytes);
          job.candidates[0]!.previewImage = {
            path: relative(this.#root, previewPath).replaceAll('\\', '/'),
            sha256: hash(result.preview.bytes),
            mime: result.preview.mime,
          };
        }
        job.status = 'awaitingReview';
        job.progress = {
          stage: 'finalizing',
          fraction: 1,
          message: 'GLB 候选已就绪，等待审核',
        };
        job.actualCostCny = null;
        job.updatedAt = new Date().toISOString();
        this.#finishAttempt(job, 'succeeded', 'not-required');
        this.#save();
        return structuredClone(job);
      }
      const endpoint = this.#trustedEndpoint(
        this.#endpoint(provider, model, connection, job.parameters),
      );
      const body =
        model.adapter === 'elevenlabs-sound-effect'
          ? {
              text: job.prompt,
              model_id: model.id,
              duration_seconds: Number(job.parameters.durationSeconds ?? 1),
              prompt_influence: Number(job.parameters.promptInfluence ?? 0.3),
              loop: job.parameters.loop === true,
            }
          : model.adapter === 'elevenlabs-music'
            ? {
                prompt: job.prompt,
                music_length_ms: Number(job.parameters.musicLengthMs ?? 30_000),
              }
            : model.adapter === 'aliyun-bailian-tts'
              ? {
                  model: model.id,
                  input: {
                    text: job.prompt,
                    voice: String(job.parameters.voice ?? 'longanhuan_v3.6'),
                    format: 'wav',
                    sample_rate: Number(job.parameters.sampleRate ?? 24000),
                  },
                }
              : model.adapter === 'openai-image'
                ? {
                    model: model.id,
                    prompt: job.prompt,
                    n: job.variants,
                    size: String(job.parameters.size ?? '1024x1024'),
                    quality: String(job.parameters.quality ?? 'medium'),
                    output_format: String(job.parameters.format ?? 'png'),
                    background: String(
                      job.parameters.background ?? 'transparent',
                    ),
                  }
                : {
                    model: model.id,
                    input: {
                      messages: [
                        { role: 'user', content: [{ text: job.prompt }] },
                      ],
                    },
                    parameters: {
                      n: job.variants,
                      size: String(job.parameters.size ?? '1280*1280'),
                      watermark: job.parameters.watermark === true,
                      prompt_extend: job.parameters.promptExtend !== false,
                    },
                  };
      const elevenLabs = model.adapter.startsWith('elevenlabs-');
      const response = await this.#fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          ...(elevenLabs
            ? { 'xi-api-key': apiKey }
            : { Authorization: `Bearer ${apiKey}` }),
          'Content-Type': 'application/json',
          Accept: elevenLabs ? 'audio/mpeg' : 'application/json',
          'Idempotency-Key': job.idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      if (!current()) return structuredClone(job);
      if (!response.ok) {
        const retryAfter = Number(response.headers.get('retry-after'));
        let failure = this.#httpFailure(
          provider.id,
          response.status,
          retryAfter,
        );
        if (elevenLabs) {
          const detail = await readElevenLabsProviderFailure(response);
          if (!current()) return structuredClone(job);
          if (detail) failure = { ...failure, ...detail };
          else if (response.status === 400) {
            failure = {
              ...failure,
              code: 'ASSET_PROVIDER_REQUEST_REJECTED',
              category: 'internal',
              retryable: false,
              message:
                'elevenlabs request failed with HTTP 400; no recognized safe error category was returned. The cause is unconfirmed; do not blindly retry.',
            };
          }
        }
        return this.#failDetailed(job, failure);
      }
      job.progress = {
        stage: 'downloading',
        fraction: 0.7,
        message: '供应商已返回，正在校验候选',
      };
      this.#save();
      if (elevenLabs) {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!current()) return structuredClone(job);
        if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) {
          throw new ProjectError(
            'ASSET_PROVIDER_CANDIDATE_TOO_LARGE',
            'Candidate is empty or exceeds the 25 MiB safety limit.',
          );
        }
        const contentType =
          response.headers.get('content-type') ?? 'audio/mpeg';
        if (!/^audio\/(?:mpeg|mp3|wav|x-wav|wave)(?:;|$)/iu.test(contentType)) {
          throw new ProjectError(
            'ASSET_PROVIDER_MIME_REJECTED',
            `Candidate MIME is not supported: ${contentType}`,
          );
        }
        const extension = /^audio\/(?:wav|x-wav|wave)(?:;|$)/iu.test(
          contentType,
        )
          ? '.wav'
          : '.mp3';
        const directory = join(this.#candidateRoot, id.replace(':', '_'));
        mkdirSync(directory, { recursive: true });
        const stem = job.outputName.replace(/\.[^.]+$/u, '');
        const path = join(directory, `${stem}-v1${extension}`);
        writeFileSync(path, bytes);
        job.candidates = [
          this.#candidateRecord(
            job,
            path,
            bytes,
            contentType.split(';')[0] || 'audio/mpeg',
          ),
        ];
        job.status = 'awaitingReview';
        job.progress = {
          stage: 'finalizing',
          fraction: 1,
          message: '候选已就绪，等待审核',
        };
        job.actualCostCny = job.costEstimateConfigured
          ? job.estimatedCostCny
          : null;
        job.updatedAt = new Date().toISOString();
        this.#finishAttempt(job, 'succeeded', 'not-required');
        this.#save();
        return structuredClone(job);
      }
      const value = (await response.json()) as unknown;
      if (!current()) return structuredClone(job);
      const encoded = this.#base64Candidates(value).slice(0, job.variants);
      const urls = this.#candidateUrls(value).slice(0, job.variants);
      if (urls.length === 0 && encoded.length === 0) {
        throw new ProjectError(
          'ASSET_PROVIDER_RESPONSE_INVALID',
          `${provider.id} response did not contain supported candidates.`,
        );
      }
      const directory = join(this.#candidateRoot, id.replace(':', '_'));
      mkdirSync(directory, { recursive: true });
      const stem = job.outputName.replace(/\.[^.]+$/u, '');
      const candidates: AssetCandidate[] = [];
      for (const [offset, base64] of encoded.entries()) {
        if (base64.length > 36 * 1024 * 1024)
          throw new ProjectError(
            'ASSET_PROVIDER_CANDIDATE_TOO_LARGE',
            'Candidate exceeds the encoded safety limit.',
          );
        const bytes = Buffer.from(base64, 'base64');
        if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024)
          throw new ProjectError(
            'ASSET_PROVIDER_CANDIDATE_TOO_LARGE',
            'Candidate is empty or exceeds the 25 MiB safety limit.',
          );
        const format = String(job.parameters.format ?? 'png').toLowerCase();
        const extension = format === 'jpeg' ? '.jpg' : `.${format}`;
        const mime = format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime))
          throw new ProjectError(
            'ASSET_PROVIDER_MIME_REJECTED',
            `Candidate format is not supported: ${format}`,
          );
        const path = join(directory, `${stem}-v${offset + 1}${extension}`);
        writeFileSync(path, bytes);
        candidates.push(this.#candidateRecord(job, path, bytes, mime));
      }
      for (const [offset, imageUrl] of urls.entries()) {
        const trusted = this.#trustedCandidateUrl(imageUrl);
        const imageResponse = await this.#fetch(trusted, {
          redirect: 'error',
          signal: controller.signal,
        });
        if (!current()) return structuredClone(job);
        if (!imageResponse.ok)
          throw new ProjectError(
            'ASSET_PROVIDER_DOWNLOAD_FAILED',
            `Candidate download failed with HTTP ${imageResponse.status}`,
          );
        const contentType = imageResponse.headers.get('content-type') ?? '';
        const accepted =
          job.kind === 'image'
            ? /^image\/(?:png|jpeg|webp)(?:;|$)/iu.test(contentType)
            : /^audio\/(?:wav|x-wav|wave)(?:;|$)/iu.test(contentType);
        if (!accepted)
          throw new ProjectError(
            'ASSET_PROVIDER_MIME_REJECTED',
            `Candidate MIME is not supported: ${contentType || 'missing'}`,
          );
        const bytes = Buffer.from(await imageResponse.arrayBuffer());
        if (!current()) return structuredClone(job);
        if (bytes.byteLength > 25 * 1024 * 1024)
          throw new ProjectError(
            'ASSET_PROVIDER_CANDIDATE_TOO_LARGE',
            'Candidate exceeds the 25 MiB safety limit.',
          );
        const extension =
          job.kind !== 'image'
            ? '.wav'
            : contentType.includes('jpeg')
              ? '.jpg'
              : contentType.includes('webp')
                ? '.webp'
                : '.png';
        const candidateNumber = candidates.length + offset + 1;
        const path = join(directory, `${stem}-v${candidateNumber}${extension}`);
        writeFileSync(path, bytes);
        candidates.push(
          this.#candidateRecord(
            job,
            path,
            bytes,
            contentType.split(';')[0] ||
              (job.kind !== 'image' ? 'audio/wav' : 'image/png'),
          ),
        );
      }
      job.candidates = candidates;
      job.status = 'awaitingReview';
      job.progress = {
        stage: 'finalizing',
        fraction: 1,
        message: '候选已就绪，等待审核',
      };
      job.actualCostCny = job.costEstimateConfigured
        ? Number(
            (
              candidates.length *
              Math.max(
                0,
                model.costPerCandidateCny ?? provider.costPerCandidateCny ?? 0,
              )
            ).toFixed(4),
          )
        : null;
      job.updatedAt = new Date().toISOString();
      this.#finishAttempt(job, 'succeeded', 'not-required');
      this.#save();
      return structuredClone(job);
    } catch (error) {
      if (!current()) return structuredClone(job);
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        job.status = 'cancelled';
        job.error = 'ASSET_JOB_CANCELLED';
        job.failure = {
          code: 'ASSET_JOB_CANCELLED',
          category: 'cancelled',
          message: '资源生成任务已取消；供应商侧取消并不保证。',
          retryable: true,
        };
        job.updatedAt = new Date().toISOString();
        this.#finishAttempt(job, 'cancelled', 'not-required');
        this.#save();
        return structuredClone(job);
      }
      const message =
        error instanceof ProjectError
          ? `${error.code}: ${error.message}`
          : `ASSET_PROVIDER_REQUEST_FAILED: ${error instanceof Error ? error.message : String(error)}`;
      return this.#fail(
        job,
        this.#redact(
          message,
          resolvedCredentialSecret ? [resolvedCredentialSecret] : [],
        ),
      );
    } finally {
      if (this.#abortControllers.get(id)?.attemptId === attemptId)
        this.#abortControllers.delete(id);
    }
  }

  cancel(id: string): StudioAssetJob {
    const job = this.#job(id);
    if (
      job.status !== 'queued' &&
      job.status !== 'awaitingApproval' &&
      job.status !== 'running'
    )
      throw new ProjectError(
        'ASSET_JOB_NOT_CANCELLABLE',
        '只有排队中或运行中的任务可以取消。',
      );
    const active = this.#abortControllers.get(id);
    if (active?.attemptId === job.attemptHistory.at(-1)?.id)
      active?.controller.abort();
    job.status = 'cancelled';
    job.error = 'ASSET_JOB_CANCELLED';
    job.failure = {
      code: 'ASSET_JOB_CANCELLED',
      category: 'cancelled',
      message: '本地任务已取消；供应商侧可能仍会完成并计费。',
      retryable: true,
    };
    job.progress = {
      stage: 'finalizing',
      fraction: null,
      message: '已发出取消请求，远端取消不保证',
    };
    job.updatedAt = new Date().toISOString();
    this.#finishAttempt(job, 'cancelled', 'not-required');
    this.#save();
    this.#audit('asset-job.cancelled', job, {
      remoteCancellationGuaranteed: false,
    });
    return structuredClone(job);
  }

  /** Native reviewer only: preparing a scope neither selects nor imports a candidate. */
  prepareImportReview(
    input: AssetImportReviewRequest,
    options: { signal?: AbortSignal } = {},
  ): Promise<AssetImportReview> {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['requestId', 'jobId', 'candidateId', 'expectedSha256'].includes(key)) ||
      ![input.requestId, input.jobId, input.candidateId].every(value =>
      typeof value === 'string' && value.length > 0 && value.length <= 240) ||
      typeof input.expectedSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(input.expectedSha256))
      return Promise.reject(new ProjectError('ASSET_IMPORT_REVIEW_ARGUMENT_INVALID', '导入审阅请求无效。'));
    const previous = this.#importReviews.get(input.requestId);
    if (previous) {
      if (JSON.stringify(previous.request) !== JSON.stringify(input))
        return Promise.reject(new ProjectError('ASSET_IMPORT_REVIEW_REQUEST_CONFLICT', '审阅请求标识已用于其他候选。'));
      return previous.preparation!.then(review => structuredClone(review));
    }
    if (this.#importReviews.size >= IMPORT_REVIEW_LIMIT)
      return Promise.reject(new ProjectError('ASSET_IMPORT_REVIEW_LIMIT', '同时打开的导入审阅过多，请关闭旧审阅后重试。'));
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal, this.#registry.lifetimeSignal,
      ...(options.signal ? [options.signal] : []),
    ]);
    const session: CandidateImportReviewSession = {
      request: structuredClone(input), controller, signal,
      expiresAt: Date.now() + IMPORT_REVIEW_TTL_MS,
      timer: setTimeout(() => this.cancelImportReview({ requestId: input.requestId }), IMPORT_REVIEW_TTL_MS),
    };
    session.timer.unref();
    this.#importReviews.set(input.requestId, session);
    session.preparation = this.#prepareImportReview(session).catch(error => {
      clearTimeout(session.timer);
      if (this.#importReviews.get(input.requestId) === session) this.#importReviews.delete(input.requestId);
      throw error;
    });
    return session.preparation.then(review => structuredClone(review));
  }

  async #prepareImportReview(session: CandidateImportReviewSession): Promise<AssetImportReview> {
    const { request: input, signal } = session;
    signal.throwIfAborted();
    if (!this.#changes)
      throw new ProjectError('ASSET_IMPORT_CHANGESET_REQUIRED', '当前宿主没有 ChangeSet 服务。');
    const job = structuredClone(this.#job(input.jobId));
    if (!['awaitingReview', 'awaitingImportApproval'].includes(job.status))
      throw new ProjectError('ASSET_JOB_NOT_REVIEWABLE', '任务没有可导入的候选资源。');
    const candidate = job.candidates.find(item => item.id === input.candidateId);
    if (!candidate) throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    if (candidate.reviewState === 'rejected')
      throw new ProjectError('ASSET_CANDIDATE_REJECTED', '已拒绝的候选不能导入。');
    session.expectedJob = JSON.stringify(job);
    this.#assertImportReviewCurrent(session);
    if (job.kind !== 'image')
      candidate.media = this.#inspectCandidate(readCandidateSource(this.#root, candidate.path, candidate.sha256, candidate.bytes), candidate.mime);
    const selection = this.#candidateImportSelection(job, candidate);
    session.selection = selection;
    const warnings: string[] = [];
    if (job.importChangeSetId) {
      const current = this.#changes.read(job.importChangeSetId);
      if (!['rejected', 'rolledBack'].includes(current.status)) {
        const existing = this.#changes.openReviewSnapshot(job.importChangeSetId);
        const { change } = existing;
        const operation = change.operations[0];
        const expectedInput = structuredClone(selection.proposal.operations[0].input!);
        Object.assign(expectedInput.provenance as Record<string, unknown>, {
          reviewDecisionId: job.reviewDecisionId, reviewedBy: candidate.decision?.source,
          reviewedAt: candidate.decision?.decidedAt,
        });
        if (job.selectedCandidateId !== candidate.id || candidate.decision?.id !== job.reviewDecisionId ||
          change.operations.length !== 1 || operation.command !== 'asset.generated.import' ||
          change.status !== 'awaitingApproval' || !isDeepStrictEqual(operation.input, expectedInput))
          throw new ProjectError('ASSET_IMPORT_REVIEW_SCOPE_UNSUPPORTED', '原提案包含其他修改或来源不匹配，请在原变更审阅中处理。');
        session.existing = existing;
        if (change.status === 'awaitingApproval' && change.baseFingerprint === await fingerprintChangeSetAssetSourceAsync(this.#root, signal)) {
          session.change = change;
        } else {
          // Re-materialize against the new base, retaining the exact old import
          // options and provenance. Only the next human confirmation may persist it.
          session.change = await this.#changes.prepareProposalAsync({
            summary: change.summary, operations: change.operations,
          }, { signal });
          warnings.push('项目版本或原导入结果已变化；本次范围已重新生成，确认后替换旧提案。');
        }
      }
    }
    session.change ??= await this.#changes.prepareProposalAsync(selection.proposal, { signal });
    this.#assertImportReviewCurrent(session);
    if (session.existing)
      await this.#changes.verifyReviewSnapshot(session.existing.change.id, session.existing.revision, signal);
    this.#assertImportReviewCurrent(session);
    const change = session.change;
    if (!change.files.length || change.files.length > 512)
      throw new ProjectError('ASSET_IMPORT_REVIEW_SCOPE_BUDGET', '导入范围超出候选审阅上限，请使用完整变更审阅。');
    const files: AssetImportReview['files'] = change.files.map(({ path, beforeHash, afterHash }) => ({
      path, beforeHash, afterHash,
      action: beforeHash === null ? 'add' : afterHash === null ? 'delete' : 'replace',
    }));
    if (files.some(file => file.action === 'replace')) warnings.push('将覆盖下列已有文件；可通过本次 ChangeSet 回退。');
    const review: AssetImportReview = {
      version: 'asset-import-review/1', requestId: input.requestId,
      reviewId: `asset-import-review:${randomUUID()}`, jobId: job.id,
      candidateId: candidate.id, sha256: candidate.sha256, outputName: selection.outputName,
      summary: change.summary, expiresAt: new Date(session.expiresAt).toISOString(),
      proposalHash: change.proposalHash, baseFingerprint: change.baseFingerprint,
      scopeHash: hash(JSON.stringify({ jobId: job.id, candidateId: candidate.id, sha256: candidate.sha256,
        changeId: change.id, proposalHash: change.proposalHash, baseFingerprint: change.baseFingerprint, files })),
      ...(session.existing ? { existingChangeSetId: session.existing.change.id } : {}), files, warnings,
    };
    session.review = review;
    return review;
  }

  confirmImportReview(
    input: AssetImportReviewConfirm,
    options: { signal?: AbortSignal } = {},
  ): Promise<StudioAssetJob> {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['reviewId', 'jobId', 'candidateId', 'expectedSha256', 'scopeHash'].includes(key)))
      return Promise.reject(new ProjectError('ASSET_IMPORT_REVIEW_ARGUMENT_INVALID', '导入确认请求无效。'));
    const session = [...this.#importReviews.values()].find(item => item.review?.reviewId === input?.reviewId);
    const review = session?.review;
    if (!session || !review || input.jobId !== review.jobId || input.candidateId !== review.candidateId ||
      input.expectedSha256 !== review.sha256 || input.scopeHash !== review.scopeHash)
      return Promise.reject(new ProjectError('ASSET_IMPORT_REVIEW_STALE', '导入范围已失效，请重新检查候选和目标文件。'));
    // A repeated click joins the same transaction, including its failure; it
    // never grants authority to a second proposal or retries a failed apply.
    session.confirmation ??= this.#confirmImportReview(session, options.signal);
    return session.confirmation.catch(error => {
      // A project transaction can succeed before local job/audit persistence
      // fails. Recover its actual state without granting or applying again.
      if (session.applied) {
        this.#reconcileImports();
        const job = this.#job(review.jobId);
        if (job.status === 'imported') return structuredClone(job);
      }
      throw error;
    }).then(job => structuredClone(job));
  }

  async #confirmImportReview(session: CandidateImportReviewSession, requestSignal?: AbortSignal): Promise<StudioAssetJob> {
    const signal = requestSignal ? AbortSignal.any([session.signal, requestSignal]) : session.signal;
    const changes = this.#changes!;
    const selection = session.selection!;
    let change = session.change!;
    signal.throwIfAborted();
    this.#assertImportReviewCurrent(session);
    if (session.existing)
      await changes.verifyReviewSnapshot(session.existing.change.id, session.existing.revision, signal);
    // Check the full project base before persisting selection, not just the
    // candidate file. Approval and apply independently repeat their own checks.
    if (await fingerprintChangeSetAssetSourceAsync(this.#root, signal) !== change.baseFingerprint)
      throw new ProjectError('ASSET_IMPORT_REVIEW_STALE', '项目版本已变化，请刷新导入范围后重新确认。');
    if (session.existing)
      await changes.verifyReviewSnapshot(session.existing.change.id, session.existing.revision, signal);
    this.#assertImportReviewCurrent(session);
    signal.throwIfAborted();
    const reused = change.id === session.existing?.change.id;
    if (!reused) {
      change = changes.persistPreparedProposal(change);
      if (session.existing) {
        if (session.existing.change.status === 'awaitingApproval') changes.reject(session.existing.change.id);
        const job = structuredClone(this.#job(selection.job.id));
        job.importChangeSetId = change.id;
        job.updatedAt = new Date().toISOString();
        this.#store.jobs[this.#store.jobs.findIndex(item => item.id === job.id)] = job;
        this.#save();
        this.#publishCompletionLinks(job);
      } else this.#commitImportSelection(selection, change);
      session.expectedJob = JSON.stringify(this.#job(selection.job.id));
    }
    const revision = reused ? session.existing!.revision : changes.openReviewSnapshot(change.id).revision;
    this.#audit('asset-import.confirmed', this.#job(selection.job.id), {
      reviewId: session.review!.reviewId, scopeHash: session.review!.scopeHash,
      proposalHash: change.proposalHash, candidateId: selection.candidate.id, importChangeSetId: change.id,
    });
    await changes.approveAsync(change.id, undefined, {
      signal, expectedReviewRevision: revision,
      validateBeforeCommit: () => this.#assertImportReviewCurrent(session),
    });
    // No await between the final approval and apply: cancellation cannot leave
    // an automatically retried, half-authorized import. Apply owns compensation.
    try {
      changes.apply(change.id);
    } catch (error) {
      // The existing transaction receipt reconciler distinguishes a committed
      // write with a local persistence/audit error from a compensated failure.
      const actual = changes.read(change.id);
      if (!['applied', 'tested'].includes(actual.status) || !actual.approval ||
        actual.proposalHash !== change.proposalHash) throw error;
    }
    session.applied = true;
    this.#reconcileImports();
    const result = this.#job(selection.job.id);
    if (result.status !== 'imported')
      throw new ProjectError('ASSET_IMPORT_VERIFICATION_FAILED', result.error ?? '导入完成状态校验失败。');
    return structuredClone(result);
  }

  cancelImportReview(input: AssetImportReviewCancel): { cancelled: boolean } {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['requestId', 'reviewId'].includes(key)) ||
      typeof input.requestId !== 'string' || !input.requestId.length || input.requestId.length > 240 ||
      (input.reviewId !== undefined && (typeof input.reviewId !== 'string' || !input.reviewId.length || input.reviewId.length > 240)))
      throw new ProjectError('ASSET_IMPORT_REVIEW_ARGUMENT_INVALID', '导入取消请求无效。');
    const session = this.#importReviews.get(input.requestId);
    if (!session || (input.reviewId && session.review?.reviewId !== input.reviewId)) return { cancelled: false };
    session.controller.abort(new ProjectError('ASSET_IMPORT_REVIEW_CANCELLED', '导入审阅已关闭。'));
    clearTimeout(session.timer);
    this.#importReviews.delete(input.requestId);
    return { cancelled: !session.applied };
  }

  #assertImportReviewCurrent(session: CandidateImportReviewSession): void {
    session.signal.throwIfAborted();
    if (Date.now() >= session.expiresAt)
      throw new ProjectError('ASSET_IMPORT_REVIEW_STALE', '导入审阅已过期，请重新检查范围。');
    const job = this.#job(session.request.jobId);
    const disk = JSON.parse(readFileSync(this.#storePath, 'utf8')) as JobStore;
    if (JSON.stringify(job) !== session.expectedJob ||
      JSON.stringify(disk.jobs.find(item => item.id === job.id)) !== session.expectedJob)
      throw new ProjectError('ASSET_REVIEW_STALE', '资源任务在审阅后发生变化，请重新检查候选。');
    const candidate = job.candidates.find(item => item.id === session.request.candidateId);
    if (!candidate || candidate.sha256 !== session.request.expectedSha256)
      throw new ProjectError('ASSET_CANDIDATE_HASH_MISMATCH', '候选版本已变化，请重新预览后确认。');
    readCandidateSource(this.#root, candidate.path, session.request.expectedSha256, candidate.bytes);
  }

  async select(
    id: string,
    candidateId: string,
    reviewedBy: 'human' | 'configured-policy' = 'human',
    options: CandidateSelectionOptions = {},
  ): Promise<StudioAssetJob> {
    const expectedReview = JSON.stringify(this.#job(id));
    const job = structuredClone(this.#job(id));
    if (
      job.status !== 'awaitingReview' &&
      job.status !== 'awaitingImportApproval' &&
      job.status !== 'imported'
    ) {
      throw new ProjectError(
        'ASSET_JOB_NOT_REVIEWABLE',
        '任务没有可供审阅的候选资源。',
      );
    }
    const candidate = job.candidates.find((item) => item.id === candidateId);
    if (!candidate) {
      throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    }
    if (candidate.reviewState === 'rejected') {
      throw new ProjectError(
        'ASSET_CANDIDATE_REJECTED',
        '已拒绝的候选不能导入；请重新生成或选择其他候选。',
      );
    }
    const candidatePath = join(this.#root, candidate.path);
    const candidateBytes = readFileSync(candidatePath);
    if (hash(candidateBytes) !== candidate.sha256) {
      throw new ProjectError(
        'ASSET_CANDIDATE_HASH_MISMATCH',
        '候选资源在审核后发生变化，已拒绝创建导入 ChangeSet。',
      );
    }
    if (job.kind !== 'image') {
      // Old stored metadata may have been request-derived. Recheck actual bytes
      // before a legacy candidate can enter a reviewed import transaction.
      candidate.media = this.#inspectCandidate(candidateBytes, candidate.mime);
    }
    if (!this.#changes) {
      throw new ProjectError(
        'ASSET_IMPORT_CHANGESET_REQUIRED',
        '当前宿主没有 ChangeSet 服务，不能导入生成候选。',
      );
    }
    if (job.importChangeSetId) {
      const existing = this.#changes.read(job.importChangeSetId);
      if (!['rejected', 'rolledBack'].includes(existing.status)) {
        return structuredClone(job);
      }
    }
    const selection = this.#candidateImportSelection(job, candidate, reviewedBy, options);
    const prepared = await this.#changes.prepareProposalAsync(selection.proposal);
    if (JSON.stringify(this.#job(id)) !== expectedReview)
      throw new ProjectError(
        'ASSET_REVIEW_STALE',
        '资源任务在提案准备期间已改变，请重新检查候选。',
      );
    const change = this.#changes.persistPreparedProposal(prepared);
    return this.#commitImportSelection(selection, change);
  }

  #candidateImportSelection(
    job: StudioAssetJob,
    candidate: AssetCandidate,
    reviewedBy: 'human' | 'configured-policy' = 'human',
    options: CandidateSelectionOptions = {},
  ): CandidateImportSelection {
    const candidateId = candidate.id;
    const candidatePath = join(this.#root, candidate.path);
    const decidedAt = new Date().toISOString();
    const reviewDecisionId = `review-decision:${randomUUID()}`;
    const outputName = this.#outputNameForCandidate(job.outputName, candidate.mime);
    const project = JSON.parse(
      this.#registry.readText('project.aigame.json').source,
    ) as { id: string };
    const namespace = localProjectNamespace(project.id);
    const stem = outputName
      .replace(/\.[^.]+$/u, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/gu, '-');
    const proposedAssetId = `${namespace}:asset/${stem}`;
    const operations: Array<{
      command: string;
      input: Record<string, unknown>;
      description: string;
    }> = [
      {
        command: 'asset.generated.import',
        input: {
          sourcePath: candidatePath,
          expectedSha256: candidate.sha256,
          outputName,
          importSettings: structuredClone(options.importSettings ?? {}),
          provenance: {
            providerId: job.providerId,
            modelId: job.modelId,
            jobId: job.id,
            candidateId,
            reviewDecisionId,
            promptSha256: hash(job.prompt),
            parametersSha256: hash(JSON.stringify(job.parameters)),
            artDirectionSkillId: options.artDirectionSkillId ?? null,
            artDirectionSkillHash: options.artDirectionSkillHash ?? null,
            assetBriefId: options.assetBriefId ?? null,
            assetBriefHash: options.assetBriefHash ?? null,
            sourceHashes: [
              ...new Set([
                ...(options.sourceHashes ?? []),
                ...(candidate.audioMaster
                  ? [candidate.audioMaster.sourceSha256]
                  : []),
                ...(candidate.modelRevision
                  ? [candidate.modelRevision.sourceSha256]
                  : []),
                ...(candidate.externalArt ? [candidate.externalArt.sourceSha256, candidate.externalArt.recipeSha256, candidate.externalArt.adapterSha256] : []),
              ]),
            ],
            transformations: [
              ...(candidate.audioMaster ? [structuredClone(candidate.audioMaster)] : []),
              ...(candidate.modelRevision ? [{ ...structuredClone(candidate.modelRevision), parentCandidateId: candidate.parentCandidateId }] : []),
              ...(candidate.externalArt ? [structuredClone(candidate.externalArt)] : []),
            ],
            derivedContentHashes: options.derivedContentHashes ?? [
              candidate.sha256,
            ],
            source: candidate.externalArt ? 'external-authoring-tool' : 'provider-output',
            reviewedBy,
            reviewedAt: decidedAt,
            license: options.license ?? (candidate.externalArt ? candidate.externalArt.assetLicenses.join(', ') : 'provider-output'),
            restrictions: options.restrictions ?? [],
          },
        },
        description: `导入已审核候选 ${candidate.id} 并写入清单、溯源和导入设置`,
      },
      ...(options.references ?? []).map((reference) => ({
        command: 'scene.component.update',
        input: {
          ...(reference.scene ? { scene: reference.scene } : {}),
          objectId: reference.objectId,
          componentId: reference.componentId,
          data: { [reference.property]: proposedAssetId },
        },
        description: `把 ${reference.componentId}.${reference.property} 指向 ${proposedAssetId}`,
      })),
    ];
    return {
      job, candidate, reviewedBy, options, decidedAt, reviewDecisionId, outputName,
      proposal: { summary: `导入已审核生成资源 ${outputName}`, operations },
    };
  }

  #commitImportSelection(selection: CandidateImportSelection, change: StudioChangeSet): StudioAssetJob {
    const { job, candidate, reviewedBy, options, decidedAt, reviewDecisionId } = selection;
    const candidateId = candidate.id;
    for (const item of job.candidates) {
      if (item.id !== candidateId && item.reviewState === 'selected') {
        item.reviewState = 'superseded';
      }
    }
    candidate.reviewState = 'selected';
    candidate.decision = {
      id: reviewDecisionId,
      decision: 'selected',
      source: reviewedBy,
      reason: options.reason?.trim() || '候选已通过审核并提议导入',
      decidedAt,
    };
    job.selectedCandidateId = candidateId;
    job.reviewDecisionId = reviewDecisionId;
    job.importChangeSetId = change.id;
    job.importedAssetId = null;
    job.status = 'awaitingImportApproval';
    job.updatedAt = decidedAt;
    this.#store.jobs[this.#store.jobs.findIndex((item) => item.id === job.id)] =
      job;
    this.#save();
    this.#publishCompletionLinks(job);
    this.#audit('asset-candidate.selected', job, {
      candidateId,
      reviewDecisionId,
      importChangeSetId: change.id,
      reviewedBy,
    });
    return structuredClone(job);
  }

  recommendCandidate(
    id: string,
    candidateId: string,
    reasons: string[],
    evidenceIds: string[] = [],
  ): StudioAssetJob {
    const job = this.#job(id);
    const candidate = job.candidates.find((item) => item.id === candidateId);
    if (!candidate) {
      throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    }
    const normalizedReasons = reasons
      .map((reason) => reason.trim())
      .filter(Boolean);
    if (normalizedReasons.length === 0) {
      throw new ProjectError(
        'ASSET_RECOMMENDATION_EVIDENCE_REQUIRED',
        '候选推荐必须包含可理解的证据。',
      );
    }
    for (const item of job.candidates) {
      item.recommendation = {
        recommended: item.id === candidateId,
        reasons:
          item.id === candidateId ? normalizedReasons : ['未被本次比较推荐'],
        evidenceIds: [...new Set(evidenceIds)],
      };
    }
    job.updatedAt = new Date().toISOString();
    this.#save();
    this.#audit('asset-candidate.recommended', job, {
      candidateId,
      evidenceIds: [...new Set(evidenceIds)],
    });
    return structuredClone(job);
  }

  rejectCandidate(
    id: string,
    candidateId: string,
    reason: string,
    reviewedBy: 'human' | 'configured-policy' = 'human',
  ): StudioAssetJob {
    const job = this.#job(id);
    const candidate = job.candidates.find((item) => item.id === candidateId);
    if (!candidate) {
      throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    }
    const normalizedReason = reason.trim();
    if (!normalizedReason) {
      throw new ProjectError(
        'ASSET_REJECTION_REASON_REQUIRED',
        '拒绝候选必须记录原因。',
      );
    }
    const decidedAt = new Date().toISOString();
    candidate.reviewState = 'rejected';
    candidate.decision = {
      id: `review-decision:${randomUUID()}`,
      decision: 'rejected',
      source: reviewedBy,
      reason: normalizedReason,
      decidedAt,
    };
    job.rejectedCandidateIds = [
      ...new Set([...job.rejectedCandidateIds, candidateId]),
    ];
    if (job.candidates.every((item) => item.reviewState === 'rejected')) {
      job.status = 'rejected';
    }
    job.updatedAt = decidedAt;
    this.#save();
    this.#audit('asset-candidate.rejected', job, {
      candidateId,
      decisionId: candidate.decision.id,
      reviewedBy,
    });
    return structuredClone(job);
  }

  masterCandidate(
    id: string,
    candidateId: string,
    expectedSha256: string,
    input: unknown,
  ): StudioAssetJob {
    const spec = audioMasterSpec(input);
    const job = this.#job(id);
    if (job.kind === 'image' || job.status !== 'awaitingReview')
      throw new ProjectError(
        'ASSET_AUDIO_MASTER_NOT_REVIEWABLE',
        '仅可加工待审核的音频候选。',
      );
    const parent = job.candidates.find(
      (candidate) => candidate.id === candidateId,
    );
    if (
      !parent ||
      parent.reviewState !== 'awaitingReview' ||
      parent.audioMaster
    )
      throw new ProjectError(
        'ASSET_AUDIO_MASTER_SOURCE_INVALID',
        '请使用此任务的原始、待审核音频候选；派生结果不可重复加工。',
      );
    if (parent.sha256 !== expectedSha256)
      throw new ProjectError(
        'ASSET_CANDIDATE_HASH_MISMATCH',
        '源候选哈希不一致。',
      );
    const root = realpathSync(this.#root);
    const directory = realpathSync(
      join(root, '.aigame/local/asset-candidates'),
    );
    const path = realpathSync(join(root, parent.path));
    const within = (base: string, target: string) => {
      const rel = relative(base, target).replaceAll('\\', '/');
      return (
        rel !== '' &&
        !rel.startsWith('../') &&
        rel !== '..' &&
        !rel.includes(':')
      );
    };
    if (
      !within(root, directory) ||
      !within(directory, path) ||
      !parent.path.startsWith('.aigame/local/asset-candidates/')
    )
      throw new ProjectError(
        'ASSET_AUDIO_MASTER_PATH_INVALID',
        '候选必须位于当前项目的本地候选目录。',
      );
    if (statSync(path).size > 25 * 1024 * 1024)
      throw new ProjectError('ASSET_AUDIO_SIZE_INVALID', '候选超出解码预算。');
    const bytes = readFileSync(path);
    if (hash(bytes) !== parent.sha256)
      throw new ProjectError(
        'ASSET_CANDIDATE_HASH_MISMATCH',
        '源候选内容已更改。',
      );
    this.#inspectCandidate(bytes, parent.mime);
    const engineSha256 = hash(readFileSync(this.#audioInspectorPath));
    const transformation = {
      version: 'audio-master-v1' as const,
      sourceSha256: parent.sha256,
      engineSha256,
      spec,
    };
    const identity = hash(JSON.stringify({ candidateId, ...transformation }));
    const masterId = `audio-master:${identity}`;
    const existing = job.candidates.find(
      (candidate) => candidate.audioMaster?.id === masterId,
    );
    if (existing) {
      if (hash(readFileSync(join(root, existing.path))) !== existing.sha256)
        throw new ProjectError(
          'ASSET_CANDIDATE_HASH_MISMATCH',
          '既有加工候选哈希不一致。',
        );
      return structuredClone(job);
    }
    if (job.candidates.length >= 16)
      throw new ProjectError(
        'ASSET_AUDIO_MASTER_LIMIT',
        '单个任务最多保留 16 个候选，请先审核现有版本。',
      );
    const output = masterAudioCandidate(bytes, spec, this.#audioInspectorPath);
    const outputPath = join(directory, `master-${identity}.wav`);
    if (
      existsSync(outputPath) &&
      hash(readFileSync(outputPath)) !== hash(output.bytes)
    )
      throw new ProjectError(
        'ASSET_CANDIDATE_HASH_MISMATCH',
        '加工文件冲突；不覆盖既有内容。',
      );
    if (!existsSync(outputPath))
      writeFileSync(outputPath, output.bytes, { flag: 'wx' });
    const child: AssetCandidate = {
      ...this.#candidateRecord(job, outputPath, output.bytes, 'audio/wav'),
      id: `candidate:${identity}`,
      artifactId: `artifact:${identity}`,
      parentCandidateId: parent.id,
      audioMaster: { id: masterId, ...transformation },
    };
    job.candidates.push(child);
    job.updatedAt = new Date().toISOString();
    this.#save();
    this.#publishCompletionLinks(job);
    this.#audit('asset-candidate.audio-master-created', job, {
      candidateId: child.id,
      parentCandidateId: parent.id,
      transformation: child.audioMaster,
      sha256: child.sha256,
      providerCalls: 0,
      reviewState: child.reviewState,
    });
    return structuredClone(job);
  }

  /** Accept a host-created external authoring result through the ordinary strict preview admission. */
  async registerExternalModelOutput(input: ExternalArtLocalModel, options: { signal: AbortSignal }): Promise<StudioAssetJob> {
    const planned = externalModelOutputJob(input);
    const externalArt: NonNullable<AssetCandidate['externalArt']> = { version: 'external-art-output/1', tool: 'blender-mpfb', recipeSha256: input.recipeSha256, sourceSha256: input.sourceSha256, adapterSha256: input.adapterSha256, blenderVersion: input.toolVersions.blender, mpfbVersion: input.toolVersions.mpfb, assetLicenses: [...input.assetLicenses] };
    const lifetime = this.#registry.lifetimeSignal;
    if (!lifetime) throw new ProjectError('EXTERNAL_ART_OWNER_REQUIRED', '本地人物登记需要工作区生命周期所有者。');
    const signal = AbortSignal.any([lifetime, options.signal]);
    const assertActive = () => {
      if (signal.aborted) throw new ProjectError('EXTERNAL_ART_CANCELLED', '工作区关闭或人物任务已取消，未登记候选。');
    };
    assertActive();
    const findExisting = () => {
      const existing = this.#store.jobs.find(job => job.idempotencyKey === input.taskId);
      if (!existing) return null;
      if (existing.executionSource !== 'external-art-tool' || existing.candidates[0]?.sha256 !== input.sha256 || !isDeepStrictEqual(existing.candidates[0].externalArt, externalArt))
        throw new ProjectError('EXTERNAL_ART_STALE', '同一制作任务的内容发生变化，未覆盖原候选。');
      readModelRevisionSource(this.#root, existing.candidates[0].path, input.sha256);
      return structuredClone(existing);
    };
    const existing = findExisting();
    if (existing) return existing;
    const bytes = readModelRevisionSource(this.#root, input.sourcePath, input.sha256);
    await startAssetCandidateModelPreview({
      kind: 'asset-candidate-model-preview', requestId: randomUUID(), jobId: planned.id,
      candidateId: `candidate:${randomUUID()}`, expectedSha256: input.sha256,
      projectRoot: this.#root, inspectorExecutable: this.#audioInspectorPath,
      source: { path: input.sourcePath, bytes: bytes.length, sha256: input.sha256 },
    }, { signal }).result;
    assertActive();
    return withWorkspaceWriteLock(this.#root, () => {
      assertActive();
      const committed = findExisting();
      if (committed) return committed;
      assertModelTransactionPaths(this.#root, ['.aigame/local/asset-jobs/jobs.json', '.aigame/local/asset-jobs/audit.jsonl']);
      if (existsSync(this.#storePath) && JSON.stringify(JSON.parse(readFileSync(this.#storePath, 'utf8'))) !== JSON.stringify(this.#store))
        throw new ProjectError('EXTERNAL_ART_STALE', '任务存储已由其他所有者更改，未覆盖现有记录。');
      const currentBytes = readModelRevisionSource(this.#root, input.sourcePath, input.sha256, bytes.length);
      planned.candidates = [this.#candidateRecord(planned, join(this.#root, input.sourcePath), currentBytes, 'model/gltf-binary')];
      planned.candidates[0].externalArt = externalArt;
      const store = { ...this.#store, jobs: [...this.#store.jobs, planned] };
      this.#audit('asset-job.external-model-prepared', planned, { sourceSha256: input.sha256, recipeSha256: input.recipeSha256, selection: 'none' });
      assertActive();
      writeAtomicJson(this.#storePath, store);
      this.#store = store;
      try { this.#audit('asset-job.external-model-registered', planned, { candidateId: planned.candidates[0].id }); }
      catch { process.emitWarning(`External model ${planned.id} was committed; final audit append deferred.`, { code: 'EXTERNAL_ART_AUDIT_DEFERRED' }); }
      return structuredClone(planned);
    });
  }

  /** Register local bytes as a review-only sibling; no provider, selection, import or source rewrite. */
  async registerModelRevision(
    value: AssetModelRevisionInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<StudioAssetJob> {
    const input = modelRevisionInput(value);
    const lifetime = this.#registry.lifetimeSignal;
    if (!lifetime)
      throw new ProjectError('ASSET_MODEL_REVISION_OWNER_REQUIRED', '模型修订需要当前工作区的生命周期所有者。');
    const signal = options.signal ? AbortSignal.any([lifetime, options.signal]) : lifetime;
    const assertActive = () => {
      if (signal.aborted)
        throw new ProjectError('ASSET_MODEL_REVISION_CANCELLED', '模型修订已取消或工作区已关闭，未登记候选。');
    };
    assertActive();
    if (this.#modelRevisionActive)
      throw new ProjectError('ASSET_MODEL_REVISION_BUSY', '当前已有模型修订正在校验，请稍后重试。');
    this.#modelRevisionActive = true;
    try {
      const job = this.#job(input.id);
      const parent = job.candidates.find(candidate => candidate.id === input.candidateId);
      if (job.kind !== 'threeD' || job.status !== 'awaitingReview' || !parent ||
        parent.reviewState !== 'awaitingReview' || parent.mime !== 'model/gltf-binary' || parent.media.kind !== 'model')
        throw new ProjectError('ASSET_MODEL_REVISION_NOT_REVIEWABLE', '仅可为此任务待审核的 GLB 模型登记本地修订。');
      if (parent.modelRevision)
        throw new ProjectError('ASSET_MODEL_REVISION_PARENT_INVALID', '请使用原始候选登记新修订版本；修订候选不可再次作为来源。');
      if (parent.sha256 !== input.expectedSha256)
        throw new ProjectError('ASSET_CANDIDATE_HASH_MISMATCH', '原候选版本已变化，请刷新后重试。');
      if (parent.path === input.sourcePath || parent.sha256 === input.derivedSha256)
        throw new ProjectError('ASSET_MODEL_REVISION_UNCHANGED', '修订必须使用独立文件且内容不同；原候选不能被覆盖。');
      inspectGlb(readModelRevisionSource(this.#root, parent.path, parent.sha256, parent.bytes));
      const derived = readModelRevisionSource(this.#root, input.sourcePath, input.derivedSha256);
      const identity = hash(JSON.stringify({
        version: 'model-revision-v1', candidateId: parent.id,
        sourceSha256: parent.sha256, derivedSha256: input.derivedSha256,
      }));
      const revisionId = `model-revision:${identity}`;
      const existing = job.candidates.find(candidate => candidate.modelRevision?.id === revisionId);
      if (existing) {
        if (existing.parentCandidateId !== parent.id || existing.sha256 !== input.derivedSha256 ||
          existing.modelRevision?.version !== 'model-revision-v1' || existing.modelRevision.sourceSha256 !== parent.sha256 ||
          existing.modelRevision.derivedSha256 !== input.derivedSha256 || existing.mime !== 'model/gltf-binary' || existing.media.kind !== 'model')
          throw new ProjectError('ASSET_MODEL_REVISION_STALE', '既有修订的来源记录不一致，未复用或覆盖候选。');
        readModelRevisionSource(this.#root, existing.path, existing.sha256, existing.bytes);
        assertActive();
        return structuredClone(job);
      }
      if (job.candidates.length >= 16)
        throw new ProjectError('ASSET_MODEL_REVISION_LIMIT', '单个任务最多保留 16 个候选，请先审核现有版本。');
      const expectedJob = JSON.stringify(job);
      await startAssetCandidateModelPreview({
        kind: 'asset-candidate-model-preview', requestId: randomUUID(),
        jobId: job.id, candidateId: parent.id, expectedSha256: input.derivedSha256,
        projectRoot: this.#root, inspectorExecutable: this.#audioInspectorPath,
        source: { path: input.sourcePath, bytes: derived.length, sha256: input.derivedSha256 },
      }, { signal }).result;
      assertActive();
      // No lock is held across worker preparation. Revalidate the owner, source and store before the one durable commit.
      return withWorkspaceWriteLock(this.#root, () => {
        assertActive();
        const current = this.#job(input.id);
        if (JSON.stringify(current) !== expectedJob)
          throw new ProjectError('ASSET_MODEL_REVISION_STALE', '审核状态在校验期间发生变化，未登记候选。');
        assertModelTransactionPaths(this.#root, [
          '.aigame/local/asset-jobs/jobs.json', '.aigame/local/asset-jobs/audit.jsonl',
        ]);
        if (JSON.stringify(JSON.parse(readFileSync(this.#storePath, 'utf8'))) !== JSON.stringify(this.#store))
          throw new ProjectError('ASSET_MODEL_REVISION_STALE', '任务存储已由其他所有者更改，未覆盖现有记录。');
        readModelRevisionSource(this.#root, parent.path, parent.sha256, parent.bytes);
        const bytes = readModelRevisionSource(this.#root, input.sourcePath, input.derivedSha256, derived.length);
        const child: AssetCandidate = {
          ...this.#candidateRecord(current, join(this.#root, input.sourcePath), bytes, 'model/gltf-binary'),
          id: `candidate:${identity}`, artifactId: `artifact:${identity}`,
          parentCandidateId: parent.id,
          modelRevision: { version: 'model-revision-v1', id: revisionId, sourceSha256: parent.sha256, derivedSha256: input.derivedSha256, reason: input.reason },
        };
        const next = structuredClone(current);
        next.candidates.push(child);
        next.updatedAt = new Date().toISOString();
        const store: JobStore = { ...this.#store, jobs: this.#store.jobs.map(item => item.id === next.id ? next : item) };
        const details = { candidateId: child.id, parentCandidateId: parent.id, transformation: child.modelRevision, sha256: child.sha256, providerCalls: 0, reviewState: child.reviewState };
        // The prepared audit is not a success claim. The versioned revision in jobs.json is the durable commit receipt.
        this.#audit('asset-candidate.model-revision-prepared', current, details);
        assertActive();
        writeAtomicJson(this.#storePath, store);
        this.#store = store;
        try { this.#audit('asset-candidate.model-revision-created', next, details); }
        catch {
          // The committed revision remains a durable receipt; surface a log failure without falsely reporting registration failure.
          process.emitWarning(`Model revision ${revisionId} was committed, but its final audit log append failed. Verify the persisted revision before retrying.`, { code: 'ASSET_MODEL_REVISION_AUDIT_DEFERRED' });
        }
        return structuredClone(next);
      });
    } finally {
      this.#modelRevisionActive = false;
    }
  }

  /** Metadata is resolved from this broker; the renderer cannot choose file paths. */
  #candidateModelPreviewSource(input: AssetCandidateModelPreviewRequest): AssetCandidateModelPreviewSource {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['requestId', 'jobId', 'candidateId', 'expectedSha256'].includes(key)) ||
      typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) ||
      typeof input.jobId !== 'string' || input.jobId.length > 256 || !input.jobId.length ||
      typeof input.candidateId !== 'string' || input.candidateId.length > 256 || !input.candidateId.length ||
      typeof input.expectedSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(input.expectedSha256))
      throw new ProjectError('ASSET_CANDIDATE_MODEL_REQUEST_INVALID', '候选模型预览请求无效。');
    const job = this.#job(input.jobId);
    const candidate = job.candidates.find(item => item.id === input.candidateId);
    if (!candidate) throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    if (candidate.sha256 !== input.expectedSha256)
      throw new ProjectError('ASSET_CANDIDATE_HASH_MISMATCH', '候选版本已变化，请刷新后重新打开。');
    if (job.kind !== 'threeD' || candidate.mime !== 'model/gltf-binary' || candidate.media.kind !== 'model')
      throw new ProjectError('ASSET_CANDIDATE_MODEL_SOURCE_INVALID', '此候选不是 GLB 模型。');
    let reference: AssetCandidateModelPreviewSource['reference'];
    let referenceError: string | undefined;
    if (job.parameters.imagePath !== undefined) {
      if (typeof job.parameters.imagePath !== 'string' || typeof job.parameters.imageSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(job.parameters.imageSha256))
        referenceError = '模型参考图缺少生成时的路径与内容摘要，未显示未经核验的图片。';
      else reference = { path: job.parameters.imagePath, sha256: job.parameters.imageSha256 };
    }
    return { path: candidate.path, bytes: candidate.bytes, sha256: candidate.sha256, ...(reference ? { reference } : {}), ...(referenceError ? { referenceError } : {}) };
  }

  async previewCandidateModel(input: AssetCandidateModelPreviewRequest, options: { signal?: AbortSignal } = {}): Promise<AssetCandidateModelPreview> {
    const source = this.#candidateModelPreviewSource(input);
    const { kind: _kind, ...result } = await startAssetCandidateModelPreview({
      ...input, kind: 'asset-candidate-model-preview', projectRoot: this.#root,
      inspectorExecutable: this.#audioInspectorPath, source,
    }, options).result;
    if (JSON.stringify(this.#candidateModelPreviewSource(input)) !== JSON.stringify(source))
      throw new ProjectError('ASSET_CANDIDATE_HASH_MISMATCH', '候选来源在预览期间发生变化。');
    return result;
  }

  inspectCandidate(id: string, candidateId: string): AssetCandidateInspection {
    const { candidate, dataUrl } = this.previewCandidate(id, candidateId);
    return {
      candidate,
      image: dataUrl.startsWith('data:image/')
        ? {
            mimeType: candidate.previewImage?.mime ?? candidate.mime,
            data: dataUrl.slice(dataUrl.indexOf(',') + 1),
          }
        : null,
      audio: candidate.mime.startsWith('audio/')
        ? inspectAudioCandidateDetails(
            readFileSync(join(this.#root, candidate.path)),
            candidate.mime,
            this.#audioInspectorPath,
          )
        : null,
      subjectiveListening: false,
    };
  }

  previewCandidate(
    id: string,
    candidateId: string,
  ): { candidate: AssetCandidate; dataUrl: string } {
    const job = this.#job(id);
    const candidate = job.candidates.find((item) => item.id === candidateId);
    if (!candidate) {
      throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    }
    const bytes = readFileSync(join(this.#root, candidate.path));
    if (hash(bytes) !== candidate.sha256) {
      throw new ProjectError(
        'ASSET_CANDIDATE_HASH_MISMATCH',
        '候选资源哈希不一致。',
      );
    }
    let previewDataUrl = '';
    if (candidate.previewImage) {
      const preview = readFileSync(
        join(this.#root, candidate.previewImage.path),
      );
      if (hash(preview) !== candidate.previewImage.sha256)
        throw new ProjectError(
          'ASSET_CANDIDATE_HASH_MISMATCH',
          '模型预览哈希不一致。',
        );
      previewDataUrl = `data:${candidate.previewImage.mime};base64,${preview.toString('base64')}`;
    }
    return {
      candidate: {
        ...structuredClone(candidate),
        ...(job.kind !== 'image'
          ? { media: this.#inspectCandidate(bytes, candidate.mime) }
          : {}),
      },
      dataUrl:
        candidate.media.kind === 'model'
          ? previewDataUrl
          : `data:${candidate.mime};base64,${bytes.toString('base64')}`,
    };
  }

  regenerate(
    id: string,
    candidateId: string,
    instruction: string,
  ): StudioAssetJob {
    const parent = this.#job(id);
    const candidate = parent.candidates.find((item) => item.id === candidateId);
    if (!candidate) {
      throw new ProjectError('ASSET_CANDIDATE_NOT_FOUND', '资源候选不存在。');
    }
    const normalizedInstruction = instruction.trim();
    if (!normalizedInstruction) {
      throw new ProjectError(
        'ASSET_REGENERATION_INSTRUCTION_REQUIRED',
        '再生成必须说明要修改的内容。',
      );
    }
    const nextPrompt = `${parent.prompt}\n\nRevision instruction: ${normalizedInstruction}`;
    this.#validatePrompt(
      this.#model(
        this.#provider(parent.providerId),
        parent.modelId,
        parent.kind,
      ),
      nextPrompt,
    );
    if (candidate.reviewState !== 'rejected') {
      this.rejectCandidate(
        id,
        candidateId,
        `由再生成请求取代：${normalizedInstruction}`,
      );
    }
    const next = this.submit({
      kind: parent.kind,
      providerId: parent.providerId,
      credentialRef: parent.credentialRef ?? undefined,
      modelId: parent.modelId,
      parameters: parent.parameters,
      prompt: nextPrompt,
      outputName: parent.outputName,
      variants: parent.variants,
    });
    const stored = this.#job(next.id);
    stored.regeneration = {
      id: `regeneration:${randomUUID()}`,
      parentCandidateId: candidateId,
      instruction: normalizedInstruction,
    };
    stored.updatedAt = new Date().toISOString();
    this.#save();
    this.#audit('asset-candidate.regenerated', stored, {
      parentJobId: parent.id,
      parentCandidateId: candidateId,
      regenerationId: stored.regeneration.id,
    });
    return structuredClone(stored);
  }

  retry(id: string): StudioAssetJob {
    const job = this.#job(id);
    if (job.status !== 'failed') {
      throw new ProjectError('ASSET_JOB_NOT_FAILED', '只有失败任务可以重试。');
    }
    this.#assertRetrySafe(job, false);
    job.status = 'queued';
    job.failure = null;
    job.error = null;
    job.retryPolicy.nextRetryAt = null;
    job.updatedAt = new Date().toISOString();
    this.#save();
    return this.run(id);
  }

  async retryAsync(id: string): Promise<StudioAssetJob> {
    const job = this.#job(id);
    if (job.status !== 'failed' && job.status !== 'cancelled') {
      throw new ProjectError(
        'ASSET_JOB_NOT_FAILED',
        '只有失败或已取消任务可以重试。',
      );
    }
    this.#assertRetrySafe(job, true);
    const provider = this.#provider(job.providerId);
    job.status = provider.paid === true ? 'awaitingApproval' : 'queued';
    job.approval = null;
    job.retryPolicy.nextRetryAt = null;
    job.updatedAt = new Date().toISOString();
    this.#save();
    return provider.paid === true
      ? structuredClone(job)
      : this.#runAsync(id, false);
  }

  async retryWithPolicy(id: string): Promise<StudioAssetJob> {
    const job = this.#job(id);
    if (job.status !== 'failed' && job.status !== 'cancelled') {
      throw new ProjectError(
        'ASSET_JOB_NOT_FAILED',
        '只有失败或已取消任务可以重试。',
      );
    }
    this.#assertRetrySafe(job, true);
    const provider = this.#provider(job.providerId);
    job.status = provider.paid === true ? 'awaitingApproval' : 'queued';
    job.approval = null;
    job.retryPolicy.nextRetryAt = null;
    job.updatedAt = new Date().toISOString();
    this.#save();
    return this.runWithPolicy(id);
  }

  async approveAndRetry(
    id: string,
    authority: 'human' | 'codex' = 'human',
  ): Promise<StudioAssetJob> {
    const job = this.#job(id);
    if (job.status !== 'failed' && job.status !== 'cancelled') {
      throw new ProjectError(
        'ASSET_JOB_NOT_FAILED',
        '只有失败或已取消任务可以重试。',
      );
    }
    this.#assertRetrySafe(job, false);
    job.status = 'awaitingApproval';
    job.approval = null;
    job.retryPolicy.nextRetryAt = null;
    job.updatedAt = new Date().toISOString();
    this.#save();
    return this.approveAndRun(id, authority);
  }

  reconcileAmbiguousTimeout(
    id: string,
    outcome: 'confirmed-not-run' | 'confirmed-run',
  ): StudioAssetJob {
    const job = this.#job(id);
    if (job.failure?.category !== 'timeout-ambiguous') {
      throw new ProjectError(
        'ASSET_JOB_NOT_AMBIGUOUS',
        '只有供应商执行结果不明的超时任务需要对账。',
      );
    }
    const attempt = job.attemptHistory.at(-1);
    if (!attempt || attempt.status !== 'ambiguous') {
      throw new ProjectError(
        'ASSET_JOB_ATTEMPT_NOT_AMBIGUOUS',
        '没有可对账的模糊供应商尝试。',
      );
    }
    attempt.reconciliation = outcome;
    if (outcome === 'confirmed-not-run') {
      job.providerSubmissionPending = false;
      job.failure = {
        code: 'ASSET_PROVIDER_CONFIRMED_NOT_RUN',
        category: 'transient',
        message: '供应商已确认原幂等请求未执行，可以使用同一幂等键重试。',
        retryable: true,
      };
    } else {
      job.failure = {
        code: 'ASSET_PROVIDER_CONFIRMED_RUN_RETRIEVAL_REQUIRED',
        category: 'internal',
        message:
          '供应商已确认原请求执行；在找回原结果前禁止再次调用，以避免重复计费。',
        retryable: false,
      };
    }
    job.error = `${job.failure.code}: ${job.failure.message}`;
    job.updatedAt = new Date().toISOString();
    this.#save();
    this.#audit('asset-job.timeout-reconciled', job, { outcome });
    return structuredClone(job);
  }

  #tripoReference(input: string): {
    bytes: Uint8Array;
    name: string;
    mime: string;
  } {
    const root = realpathSync(this.#root);
    const path = realpathSync(resolve(root, input));
    const local = relative(root, path);
    if (
      !local ||
      local.startsWith('..') ||
      /^[a-z]:/iu.test(local) ||
      !/\.(png|jpe?g)$/iu.test(path) ||
      statSync(path).size > 20 * 1024 * 1024
    )
      throw new ProjectError(
        'ASSET_JOB_PARAMETER_INVALID',
        '参考图片必须是项目内不超过 20 MiB 的 PNG/JPEG。',
      );
    const bytes = readFileSync(path);
    const png = bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpeg)
      throw new ProjectError(
        'ASSET_JOB_PARAMETER_INVALID',
        '参考图片内容不是 PNG/JPEG。',
      );
    return {
      bytes,
      name: png ? 'reference.png' : 'reference.jpg',
      mime: png ? 'image/png' : 'image/jpeg',
    };
  }

  #candidateRecord(
    job: StudioAssetJob,
    path: string,
    bytes: Buffer,
    mime: string,
  ): AssetCandidate {
    const candidateId = `candidate:${randomUUID()}`;
    return {
      id: candidateId,
      artifactId: `artifact:${randomUUID()}`,
      path: relative(this.#root, path).replaceAll('\\', '/'),
      sha256: hash(bytes),
      mime,
      bytes: bytes.byteLength,
      media: this.#inspectCandidate(bytes, mime),
      reviewState: 'awaitingReview',
      recommendation: null,
      decision: null,
      parentCandidateId: job.regeneration?.parentCandidateId ?? null,
    };
  }

  #assertRunnable(job: StudioAssetJob): void {
    if (job.status === 'running')
      throw new ProjectError(
        'ASSET_JOB_ALREADY_RUNNING',
        '该资源任务已有活动尝试。',
      );
    if (job.status !== 'queued' && job.status !== 'awaitingApproval')
      throw new ProjectError(
        'ASSET_JOB_NOT_RUNNABLE',
        '任务当前不可启动；失败或取消后须通过重试入口。',
      );
  }

  #assertRetrySafe(job: StudioAssetJob, enforceBackoff: boolean): void {
    if (
      job.providerId === 'tripo' &&
      job.providerOperationId &&
      job.failure?.code !== 'ASSET_PROVIDER_TASK_FAILED'
    )
      return;
    if (
      job.failure?.category === 'timeout-ambiguous' ||
      job.providerSubmissionPending
    ) {
      throw new ProjectError(
        'ASSET_JOB_RECONCILIATION_REQUIRED',
        '供应商超时结果不明确；必须先查询原 providerOperationId，不能重复付费调用。',
      );
    }
    if (job.failure && !job.failure.retryable) {
      throw new ProjectError(
        'ASSET_JOB_NOT_RETRYABLE',
        `任务失败不可重试：${job.failure.code}`,
      );
    }
    if (job.attempts >= job.retryPolicy.maxAttempts) {
      throw new ProjectError(
        'ASSET_JOB_RETRY_LIMIT_REACHED',
        `任务已达到 ${job.retryPolicy.maxAttempts} 次尝试上限。`,
      );
    }
    if (
      enforceBackoff &&
      job.retryPolicy.nextRetryAt &&
      Date.parse(job.retryPolicy.nextRetryAt) > Date.now()
    ) {
      throw new ProjectError(
        'ASSET_JOB_BACKOFF_ACTIVE',
        `任务退避中，最早可在 ${job.retryPolicy.nextRetryAt} 重试。`,
        { nextRetryAt: job.retryPolicy.nextRetryAt },
      );
    }
  }

  #beginAttempt(job: StudioAssetJob): void {
    job.attemptHistory.push({
      id: `asset-attempt:${randomUUID()}`,
      number: job.attempts,
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      reconciliation: 'not-required',
    });
    this.#audit('asset-job.attempt-started', job, {
      attemptId: job.attemptHistory.at(-1)?.id,
      attemptNumber: job.attempts,
    });
  }

  #finishAttempt(
    job: StudioAssetJob,
    status: AssetJobAttempt['status'],
    reconciliation: AssetJobAttempt['reconciliation'],
  ): void {
    const attempt = job.attemptHistory.at(-1);
    if (!attempt || attempt.status !== 'running') return;
    attempt.status = status;
    attempt.finishedAt = new Date().toISOString();
    attempt.reconciliation = reconciliation;
    if (status === 'succeeded') job.retryPolicy.nextRetryAt = null;
    this.#audit('asset-job.attempt-finished', job, {
      attemptId: attempt.id,
      attemptNumber: attempt.number,
      status,
      reconciliation,
    });
  }

  #inspectCandidate(bytes: Buffer, mime: string): AssetCandidateMedia {
    if (mime === 'model/gltf-binary') return inspectGlb(bytes);
    if (mime.startsWith('image/')) {
      if (mime === 'image/svg+xml') {
        const source = bytes.toString('utf8', 0, Math.min(bytes.length, 8192));
        const width = Number(source.match(/\bwidth=["'](\d+)/iu)?.[1] ?? 0);
        const height = Number(source.match(/\bheight=["'](\d+)/iu)?.[1] ?? 0);
        return {
          kind: 'image',
          width: Math.max(1, width || 1),
          height: Math.max(1, height || 1),
          format: 'svg',
          hasAlpha: true,
        };
      }
      if (
        mime === 'image/png' &&
        bytes.length >= 26 &&
        bytes.subarray(1, 4).toString('ascii') === 'PNG'
      ) {
        const colorType = bytes[25] ?? 0;
        return {
          kind: 'image',
          width: Math.max(1, bytes.readUInt32BE(16)),
          height: Math.max(1, bytes.readUInt32BE(20)),
          format: 'png',
          hasAlpha: colorType === 4 || colorType === 6,
        };
      }
      if (mime === 'image/jpeg') {
        let offset = 2;
        while (offset + 9 < bytes.length) {
          if (bytes[offset] !== 0xff) break;
          const marker = bytes[offset + 1] ?? 0;
          const length = bytes.readUInt16BE(offset + 2);
          if (marker >= 0xc0 && marker <= 0xc3 && offset + 8 < bytes.length) {
            return {
              kind: 'image',
              width: Math.max(1, bytes.readUInt16BE(offset + 7)),
              height: Math.max(1, bytes.readUInt16BE(offset + 5)),
              format: 'jpeg',
              hasAlpha: false,
            };
          }
          if (length < 2) break;
          offset += 2 + length;
        }
      }
      if (mime === 'image/webp' && bytes.length >= 30) {
        const chunk = bytes.subarray(12, 16).toString('ascii');
        if (chunk === 'VP8X') {
          const width = 1 + bytes.readUIntLE(24, 3);
          const height = 1 + bytes.readUIntLE(27, 3);
          return {
            kind: 'image',
            width,
            height,
            format: 'webp',
            hasAlpha: Boolean((bytes[20] ?? 0) & 0x10),
          };
        }
      }
      return {
        kind: 'image',
        width: 1,
        height: 1,
        format: mime.slice('image/'.length) || 'unknown',
        hasAlpha: mime !== 'image/jpeg',
      };
    }
    return inspectAudioCandidate(bytes, mime, this.#audioInspectorPath);
  }

  #outputNameForCandidate(outputName: string, mime: string): string {
    const stem = outputName.replace(/\.[^.]+$/u, '');
    const extension =
      mime === 'model/gltf-binary'
        ? '.glb'
        : mime === 'image/svg+xml'
          ? '.svg'
          : mime === 'image/jpeg'
            ? '.jpg'
            : mime === 'image/webp'
              ? '.webp'
              : mime === 'image/png'
                ? '.png'
                : mime.includes('mpeg') || mime.includes('mp3')
                  ? '.mp3'
                  : '.wav';
    return `${stem}${extension}`;
  }

  #reconcileImports(): void {
    if (
      !this.#changes ||
      !this.#store.jobs.some(
        (job) =>
          (job.status === 'awaitingReview' &&
            job.selectedCandidateId &&
            job.reviewDecisionId) ||
          (['awaitingImportApproval', 'imported'].includes(job.status) &&
            job.importChangeSetId),
      )
    )
      return;
    // One polling batch is one recovery/read transaction. Nested ChangeSet reads
    // still verify fresh receipts, but must not re-hash/reload the same history
    // once per job. Nothing below is cached across list calls.
    this.#registry.withTransactionReceipts([], () => {
      let manifest:
        | {
            assets?: Array<{
              id?: unknown;
              path?: string;
              sha256?: string;
              source?: {
                jobId?: string;
                candidateId?: string;
                reviewDecisionId?: string;
              };
            }>;
          }
        | undefined;
      const readManifest = (): NonNullable<typeof manifest> =>
        (manifest ??= JSON.parse(
          this.#registry.readText('assets/asset-manifest.json').source,
        ));
      const changes = new Map<
        string,
        { change: StudioChangeSet } | { error: unknown }
      >();
      const readChange = (id: string): StudioChangeSet => {
        let found = changes.get(id);
        if (!found) {
          try {
            found = { change: this.#changes!.read(id) };
          } catch (error) {
            found = { error };
          }
          changes.set(id, found);
        }
        if ('error' in found) throw found.error;
        return found.change;
      };
      let allChanges: StudioChangeSet[] | undefined;
      const readAllChanges = () => {
        if (!allChanges) {
          allChanges = this.#changes!.list();
          for (const change of allChanges) changes.set(change.id, { change });
        }
        return allChanges;
      };
      const importedHashes = new Map<string, string | null>();
      const importedHash = (path: string) => {
        if (!importedHashes.has(path))
          importedHashes.set(
            path,
            existsSync(join(this.#root, path))
              ? hash(readFileSync(join(this.#root, path)))
              : null,
          );
        return importedHashes.get(path);
      };
      let changed = false;
      for (const job of this.#store.jobs) {
        // A reviewed candidate can be re-proposed by MCP after its original
        // proposal went stale. Reconnect only an actually applied, separately
        // approved import with the same selection and bytes; never infer success
        // merely from a manifest entry or an agent-supplied path.
        if (
          job.status === 'awaitingReview' &&
          job.selectedCandidateId &&
          job.reviewDecisionId
        ) {
          const selected = job.candidates.find(
            (candidate) =>
              candidate.id === job.selectedCandidateId &&
              candidate.reviewState === 'selected' &&
              candidate.decision?.id === job.reviewDecisionId,
          );
          const imported =
            selected &&
            readManifest().assets?.find(
              (asset) =>
                asset.sha256 === selected.sha256 &&
                asset.source?.jobId === job.id &&
                asset.source.candidateId === selected.id &&
                asset.source.reviewDecisionId === job.reviewDecisionId,
            );
          if (imported?.path && selected) {
            const replacement = readAllChanges().find(
              (change) =>
                ['applied', 'tested'].includes(change.status) &&
                change.approval &&
                change.files.some(
                  (file) =>
                    file.path === imported.path &&
                    file.afterHash === selected.sha256,
                ) &&
                change.operations.some((operation) => {
                  const provenance = operation.input.provenance as
                    Record<string, unknown> | undefined;
                  return (
                    operation.command === 'asset.generated.import' &&
                    change.selectedOperationIds.includes(operation.id) &&
                    operation.input.expectedSha256 === selected.sha256 &&
                    provenance?.jobId === job.id &&
                    provenance.candidateId === selected.id &&
                    provenance.reviewDecisionId === job.reviewDecisionId
                  );
                }),
            );
            if (replacement) {
              job.importChangeSetId = replacement.id;
              job.status = 'awaitingImportApproval';
              changed = true;
              this.#publishCompletionLinks(job);
              this.#audit('asset-import.relinked', job, {
                importChangeSetId: replacement.id,
                reviewDecisionId: job.reviewDecisionId,
              });
            }
          }
        }
        if (
          !['awaitingImportApproval', 'imported'].includes(job.status) ||
          !job.importChangeSetId
        ) {
          continue;
        }
        let change;
        try {
          change = readChange(job.importChangeSetId);
        } catch {
          job.status = 'failed';
          job.failure = {
            code: 'ASSET_IMPORT_CHANGESET_MISSING',
            category: 'internal',
            message: '候选导入 ChangeSet 已丢失，不能推断项目已导入。',
            retryable: false,
          };
          job.error = `${job.failure.code}: ${job.failure.message}`;
          changed = true;
          continue;
        }
        if (['rejected', 'rolledBack'].includes(change.status)) {
          job.status = 'awaitingReview';
          job.importedAssetId = null;
          job.updatedAt = new Date().toISOString();
          changed = true;
          continue;
        }
        if (!['applied', 'tested'].includes(change.status)) continue;
        const imported = (readManifest().assets ?? []).find((asset) => {
          const source = asset.source;
          return (
            source &&
            typeof source === 'object' &&
            !Array.isArray(source) &&
            (source as Record<string, unknown>).jobId === job.id &&
            (source as Record<string, unknown>).candidateId ===
              job.selectedCandidateId
          );
        });
        const importedPath =
          imported && typeof imported.path === 'string' ? imported.path : null;
        const selected = job.candidates.find(
          (candidate) => candidate.id === job.selectedCandidateId,
        );
        if (
          !imported ||
          typeof imported.id !== 'string' ||
          !importedPath ||
          !selected ||
          importedHash(importedPath) !== selected.sha256
        ) {
          job.status = 'failed';
          job.failure = {
            code: 'ASSET_IMPORT_VERIFICATION_FAILED',
            category: 'internal',
            message: 'ChangeSet 已应用，但资源清单或导入文件哈希不一致。',
            retryable: false,
          };
          job.error = `${job.failure.code}: ${job.failure.message}`;
        } else {
          if (
            job.status === 'imported' &&
            job.importedAssetId === imported.id &&
            job.failure === null &&
            job.error === null
          ) {
            continue;
          }
          job.status = 'imported';
          job.importedAssetId = imported.id;
          job.failure = null;
          job.error = null;
        }
        job.updatedAt = new Date().toISOString();
        changed = true;
      }
      if (changed) this.#save();
    });
  }

  #httpFailure(
    providerId: string,
    status: number,
    retryAfterSeconds: number,
  ): AssetJobFailure {
    const retryAfterMs = Number.isFinite(retryAfterSeconds)
      ? Math.max(0, retryAfterSeconds * 1000)
      : undefined;
    const common = {
      message: `${providerId} request failed with HTTP ${status}`,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    };
    if (status === 401 || status === 403) {
      return {
        code: 'ASSET_PROVIDER_CREDENTIAL_REJECTED',
        category: 'missing-credential',
        retryable: false,
        ...common,
      };
    }
    if (status === 402) {
      return {
        code: 'ASSET_PROVIDER_QUOTA_EXHAUSTED',
        category: 'quota',
        retryable: false,
        ...common,
      };
    }
    if (status === 451) {
      return {
        code: 'ASSET_PROVIDER_SAFETY_REFUSAL',
        category: 'safety-refusal',
        retryable: false,
        ...common,
      };
    }
    if (status === 429) {
      return {
        code: 'ASSET_PROVIDER_RATE_LIMITED',
        category: 'rate-limit',
        retryable: true,
        ...common,
      };
    }
    if (status === 408 || status === 504) {
      return {
        code: 'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS',
        category: 'timeout-ambiguous',
        retryable: false,
        ...common,
      };
    }
    if (status === 400 || status === 422) {
      return {
        code: 'ASSET_PROVIDER_PARAMETER_REJECTED',
        category: 'invalid-parameter',
        retryable: false,
        ...common,
      };
    }
    return {
      code: 'ASSET_PROVIDER_TRANSIENT',
      category: status >= 500 ? 'transient' : 'internal',
      retryable: status >= 500,
      ...common,
    };
  }

  #classifyFailure(message: string): AssetJobFailure {
    const code = message.split(':', 1)[0] || 'ASSET_PROVIDER_REQUEST_FAILED';
    const upper = message.toUpperCase();
    if (
      code === 'ASSET_PROVIDER_QUOTA' ||
      code === 'ASSET_PROVIDER_SAFETY_REFUSAL'
    )
      return {
        code,
        category: code === 'ASSET_PROVIDER_QUOTA' ? 'quota' : 'safety-refusal',
        message: this.#redact(message),
        retryable: false,
      };
    const category: AssetFailureCategory = upper.includes('CREDENTIAL')
      ? 'missing-credential'
      : upper.includes('UNAVAILABLE')
        ? 'provider-unhealthy'
        : upper.includes('MODEL') || upper.includes('KIND_UNSUPPORTED')
          ? 'unsupported-model'
          : upper.includes('PARAMETER') ||
              upper.includes('MIME') ||
              upper.includes('PROMPT')
            ? 'invalid-parameter'
            : upper.includes('RATE')
              ? 'rate-limit'
              : upper.includes('TIMEOUT')
                ? 'timeout-ambiguous'
                : upper.includes('CANCEL')
                  ? 'cancelled'
                  : upper.includes('TRANSIENT') ||
                      upper.includes('REQUEST_FAILED')
                    ? 'transient'
                    : 'internal';
    return {
      code,
      category,
      message: this.#redact(message),
      retryable: ['transient', 'rate-limit', 'cancelled'].includes(category),
    };
  }

  #provider(id: string): ProviderDefinition {
    const provider = this.#providerDocument().providers.find(
      (item) => item.id === id,
    );
    if (!provider)
      throw new ProjectError(
        'ASSET_PROVIDER_NOT_FOUND',
        `资源 Provider 不存在：${id}`,
      );
    return provider;
  }

  #resolveRoute(
    kind: AssetJobKind,
    requestedProviderId?: string,
    requestedModelId?: string,
    requestedCredentialRef?: string,
  ): {
    provider: ProviderDefinition;
    modelId?: string;
    credentialRef?: string;
    routeSource: 'project' | 'studio-default' | 'request-override';
  } {
    if (requestedProviderId) {
      return {
        provider: this.#provider(requestedProviderId),
        modelId: requestedModelId,
        credentialRef: requestedCredentialRef,
        routeSource: 'request-override',
      };
    }
    const routingPath = join(this.#root, '.ai', 'tool-routing.json');
    let route: unknown;
    if (existsSync(routingPath)) {
      const document = JSON.parse(readFileSync(routingPath, 'utf8')) as {
        schemaVersion?: string;
        routes?: Record<string, unknown>;
      };
      const supported = [
        'image',
        'video',
        'soundEffect',
        'music',
        'speechRecognition',
        'threeD',
        'speechGeneration',
      ];
      if (
        document.schemaVersion !== '2.0.0' ||
        !document.routes ||
        Object.entries(document.routes).some(
          ([key, value]) =>
            !supported.includes(key) ||
            !value ||
            typeof value !== 'object' ||
            Array.isArray(value),
        )
      ) {
        throw new ProjectError(
          'ASSET_ROUTING_UNSUPPORTED',
          '资源路由只接受当前 2.0.0 对象格式及正式能力名称。',
        );
      }
      route = document.routes?.[kind];
    }
    if (route && typeof route === 'object' && !Array.isArray(route)) {
      const value = route as Record<string, unknown>;
      if (typeof value.providerId === 'string') {
        return {
          provider: this.#provider(value.providerId),
          modelId:
            requestedModelId ??
            (typeof value.modelId === 'string' ? value.modelId : undefined),
          credentialRef:
            requestedCredentialRef ??
            (typeof value.credentialRef === 'string'
              ? value.credentialRef
              : undefined),
          routeSource: 'project',
        };
      }
    }
    const fallback = this.#providerDocument().providers.find(
      (provider) =>
        provider.enabled !== false &&
        modelsFor(provider).some(
          (model) => model.enabled !== false && model.kind === kind,
        ),
    );
    if (!fallback) {
      throw new ProjectError(
        'ASSET_ROUTE_NOT_FOUND',
        `项目没有为 ${kind} 配置可用的生成路由。`,
      );
    }
    return {
      provider: fallback,
      modelId: requestedModelId,
      routeSource: 'studio-default',
    };
  }

  #approvalPolicy(): AssetGenerationApprovalPolicy {
    const configured = this.#getApprovalPolicy?.();
    const mode = ['always', 'budget', 'auto'].includes(String(configured?.mode))
      ? configured!.mode
      : 'always';
    const limit = Number(configured?.autoApproveMaxCny ?? 0);
    return {
      mode,
      autoApproveMaxCny: Number.isFinite(limit) ? Math.max(0, limit) : 0,
      ...(configured?.authorizationId
        ? { authorizationId: configured.authorizationId }
        : {}),
      ...(configured?.completionRunId
        ? { completionRunId: configured.completionRunId }
        : {}),
    };
  }

  #model(
    provider: ProviderDefinition,
    requested?: string,
    kind?: AssetJobKind,
  ): AssetModelDefinition {
    const models = modelsFor(provider).filter(
      (model) => model.enabled !== false && (!kind || model.kind === kind),
    );
    const fallbackId =
      (kind ? provider.defaultModelByKind?.[kind] : undefined) ??
      provider.model;
    const model =
      models.find((item) => item.id === requested) ??
      models.find((item) => item.id === fallbackId) ??
      models[0];
    if (requested && !models.some((item) => item.id === requested) && kind) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(requested)) {
        throw new ProjectError(
          'ASSET_PROVIDER_MODEL_INVALID',
          `模型 ID 格式无效：${requested}`,
        );
      }
      const dynamic = this.#dynamicModel(provider, requested, kind);
      if (dynamic) return dynamic;
    }
    if (!model) {
      throw new ProjectError(
        'ASSET_PROVIDER_MODEL_NOT_FOUND',
        `Provider ${provider.id} 没有可用于 ${kind ?? '该任务'} 的模型。`,
      );
    }
    if (requested && model.id !== requested) {
      throw new ProjectError(
        'ASSET_PROVIDER_MODEL_NOT_FOUND',
        `Provider ${provider.id} 不包含模型 ${requested}。`,
      );
    }
    return model;
  }

  #dynamicModel(
    provider: ProviderDefinition,
    requested: string,
    kind: AssetJobKind,
  ): AssetModelDefinition | null {
    const kindName = providerKind(provider);
    const fallback = modelsFor(provider).find((model) => model.kind === kind);
    if (kindName === 'openai' && kind === 'image') {
      return {
        id: requested,
        label: requested,
        kind,
        adapter: 'openai-image',
        maxVariants: fallback?.maxVariants ?? 4,
        defaults: structuredClone(fallback?.defaults ?? {}),
      };
    }
    if (kindName === 'aliyun-bailian') {
      if (kind !== 'image' && kind !== 'speechGeneration') return null;
      return {
        id: requested,
        label: requested,
        kind,
        adapter:
          kind === 'speechGeneration'
            ? 'aliyun-bailian-tts'
            : 'aliyun-bailian-image',
        maxVariants:
          fallback?.maxVariants ?? (kind === 'speechGeneration' ? 1 : 4),
        defaults: structuredClone(fallback?.defaults ?? {}),
      };
    }
    if (kindName === 'elevenlabs') {
      if (kind !== 'soundEffect' && kind !== 'music') return null;
      return {
        id: requested,
        label: requested,
        kind,
        adapter:
          kind === 'soundEffect'
            ? 'elevenlabs-sound-effect'
            : 'elevenlabs-music',
        maxVariants: 1,
        defaults: structuredClone(fallback?.defaults ?? {}),
      };
    }
    return null;
  }

  #connection(
    providerId: string,
    credentialRef?: string,
  ): AssetProviderConnection {
    const configured = this.#getProviderConnection?.(providerId, credentialRef);
    if (configured) return configured;
    return {
      credentialRef: this.#getCredentialRef?.(providerId) ?? null,
      region: 'cn-beijing',
      workspaceId: null,
      apiHost: null,
    };
  }

  #endpoint(
    provider: ProviderDefinition,
    model: AssetModelDefinition,
    connection: AssetProviderConnection,
    parameters: Record<string, string | number | boolean>,
  ): string {
    if (provider.endpoint) return provider.endpoint;
    if (model.adapter === 'openai-image') {
      const baseUrl = (
        connection.apiHost || 'https://api.openai.com/v1'
      ).replace(/\/+$/u, '');
      return `${baseUrl}/images/generations`;
    }
    if (model.adapter === 'elevenlabs-sound-effect') {
      const baseUrl = (
        connection.apiHost || 'https://api.elevenlabs.io/v1'
      ).replace(/\/+$/u, '');
      const endpoint = new URL(`${baseUrl}/sound-generation`);
      endpoint.searchParams.set(
        'output_format',
        String(parameters.outputFormat ?? 'mp3_44100_128'),
      );
      return endpoint.href;
    }
    if (model.adapter === 'elevenlabs-music') {
      const baseUrl = (
        connection.apiHost || 'https://api.elevenlabs.io/v1'
      ).replace(/\/+$/u, '');
      const endpoint = new URL(`${baseUrl}/music`);
      endpoint.searchParams.set(
        'output_format',
        String(parameters.outputFormat ?? 'mp3_48000_192'),
      );
      return endpoint.href;
    }
    if (model.adapter === 'aliyun-bailian-tts') {
      if (
        connection.region !== 'cn-beijing' ||
        !connection.workspaceId ||
        !workspaceIdPattern.test(connection.workspaceId)
      ) {
        throw new ProjectError(
          'ASSET_PROVIDER_WORKSPACE_REQUIRED',
          '百炼非实时语音需要有效的北京地域 Workspace ID。',
        );
      }
      return `https://${connection.workspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer`;
    }
    if (connection.apiHost) {
      const host = connection.apiHost
        .replace(/\/+$/u, '')
        .replace(/\/api\/v1$/u, '');
      return `${host}/api/v1/services/aigc/multimodal-generation/generation`;
    }
    if (connection.workspaceId) {
      if (!workspaceIdPattern.test(connection.workspaceId)) {
        throw new ProjectError(
          'ASSET_PROVIDER_WORKSPACE_INVALID',
          '百炼 Workspace ID 格式无效。',
        );
      }
      return `https://${connection.workspaceId}.${connection.region}.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation`;
    }
    return 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
  }

  #promptLimit(model: AssetModelDefinition): number {
    return model.adapter === 'tripo'
      ? 1024
      : model.adapter === 'elevenlabs-sound-effect'
        ? 450
        : 4000;
  }

  #validatePrompt(model: AssetModelDefinition, prompt: string): void {
    if (!prompt.trim() || prompt.length > 4000) {
      throw new ProjectError(
        'ASSET_JOB_PROMPT_INVALID',
        '资源提示词必须为 1–4000 字符。',
      );
    }
    const length = Array.from(prompt.trim()).length;
    const limit = this.#promptLimit(model);
    if (length > limit) {
      throw new ProjectError(
        'ASSET_JOB_PROMPT_TOO_LONG',
        `${model.id} 提示词最多 ${limit} 个字符；当前 ${length}。请精简后重新提交，系统不会自动截断或调用供应商。`,
      );
    }
  }

  #validateParameters(
    model: AssetModelDefinition,
    parameters: Record<string, string | number | boolean>,
  ): void {
    if (model.adapter === 'tripo') validateTripoParameters(parameters);
    const allowedByAdapter: Record<AssetModelDefinition['adapter'], string[]> =
      {
        tripo: tripoParameterNames,
        'local-placeholder': [],
        'openai-image': ['size', 'quality', 'format', 'background'],
        'aliyun-bailian-image': ['size', 'watermark', 'promptExtend'],
        'aliyun-bailian-tts': ['voice', 'format', 'sampleRate'],
        'aliyun-bailian-music': ['musicLengthMs', 'outputFormat'],
        'elevenlabs-sound-effect': [
          'durationSeconds',
          'loop',
          'promptInfluence',
          'outputFormat',
        ],
        'elevenlabs-music': ['musicLengthMs', 'outputFormat'],
      };
    const allowed = new Set(allowedByAdapter[model.adapter]);
    const unknown = Object.keys(parameters).filter((key) => !allowed.has(key));
    if (unknown.length > 0) {
      throw new ProjectError(
        'ASSET_JOB_PARAMETER_UNKNOWN',
        `模型 ${model.id} 不支持参数：${unknown.join('、')}。`,
      );
    }
    const numberInRange = (key: string, minimum: number, maximum: number) => {
      const value = parameters[key];
      if (
        value !== undefined &&
        (typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < minimum ||
          value > maximum)
      ) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.${key} 必须是 ${minimum}–${maximum} 的数字。`,
        );
      }
    };
    const stringFrom = (key: string, values: string[]) => {
      const value = parameters[key];
      if (value !== undefined && !values.includes(String(value))) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.${key} 必须是 ${values.join('、')} 之一。`,
        );
      }
    };
    if (model.adapter === 'openai-image') {
      stringFrom('size', ['1024x1024', '1536x1024', '1024x1536', 'auto']);
      stringFrom('quality', ['low', 'medium', 'high', 'auto']);
      stringFrom('format', ['png', 'jpeg', 'webp']);
      stringFrom('background', ['transparent', 'opaque', 'auto']);
    }
    if (model.adapter === 'aliyun-bailian-image') {
      const size = parameters.size;
      if (size !== undefined && !/^\d{2,5}\*\d{2,5}$/u.test(String(size))) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.size 必须是 1280*1280 形式。`,
        );
      }
      for (const key of ['watermark', 'promptExtend']) {
        if (
          parameters[key] !== undefined &&
          typeof parameters[key] !== 'boolean'
        ) {
          throw new ProjectError(
            'ASSET_JOB_PARAMETER_INVALID',
            `${model.id}.${key} 必须是布尔值。`,
          );
        }
      }
    }
    if (model.adapter === 'aliyun-bailian-tts') {
      if (!String(parameters.voice ?? '').trim()) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.voice 不能为空。`,
        );
      }
      stringFrom('format', ['wav']);
      numberInRange('sampleRate', 8_000, 48_000);
    }
    if (model.adapter === 'elevenlabs-sound-effect') {
      numberInRange('durationSeconds', 0.5, 22);
      numberInRange('promptInfluence', 0, 1);
      if (
        parameters.loop !== undefined &&
        typeof parameters.loop !== 'boolean'
      ) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.loop 必须是布尔值。`,
        );
      }
      if (!/^mp3_\d{4,6}_\d{2,3}$/u.test(String(parameters.outputFormat))) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.outputFormat 当前要求 MP3；裸 PCM/μ-law/A-law 未提供封装转换，不能冒充 WAV。`,
        );
      }
    }
    if (
      model.adapter === 'elevenlabs-music' ||
      model.adapter === 'aliyun-bailian-music'
    ) {
      numberInRange('musicLengthMs', 3_000, 600_000);
      if (!String(parameters.outputFormat ?? '').trim()) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.outputFormat 不能为空。`,
        );
      }
      if (
        model.adapter === 'elevenlabs-music' &&
        !/^mp3_\d{4,6}_\d{2,3}$/u.test(String(parameters.outputFormat))
      ) {
        throw new ProjectError(
          'ASSET_JOB_PARAMETER_INVALID',
          `${model.id}.outputFormat 当前只支持有容器的 MP3 输出。`,
        );
      }
    }
  }

  #providerDocument(): { providers: ProviderDefinition[] } {
    // Provider defaults are a read-time projection, not permission to rewrite project
    // authority on startup or during a read-only MCP call. Re-read each time so
    // user edits remain authoritative; persisted edits must use reviewed writes.
    const path = join(this.#root, '.ai', 'providers.json');
    const document = JSON.parse(readFileSync(path, 'utf8')) as {
      schemaVersion?: string;
      providers?: ProviderDefinition[];
    };
    const providers: ProviderDefinition[] = (document.providers ?? []).map(
      (provider): ProviderDefinition => {
        if (provider.id === 'aliyun-bailian') {
          return {
            ...provider,
            id: provider.id,
            kind: 'aliyun-bailian',
            paid: true,
            enabled: provider.enabled !== false,
            defaultModelByKind: {
              image:
                provider.defaultModelByKind?.image ??
                provider.model ??
                'wan2.6-t2i',
              speechGeneration:
                provider.defaultModelByKind?.speechGeneration ??
                'qwen-audio-3.0-tts-flash',
            },
            models: modelsFor(provider),
          } satisfies ProviderDefinition;
        }
        if (
          provider.kind === 'local-placeholder' ||
          provider.kind === 'test-fixture'
        ) {
          return {
            ...provider,
            models: structuredClone(localModels),
            defaultModelByKind: {
              image: 'deterministic-image',
              soundEffect: 'deterministic-sound-effect',
              music: 'deterministic-music',
              speechGeneration: 'deterministic-speech',
              ...provider.defaultModelByKind,
            },
          } satisfies ProviderDefinition;
        }
        return {
          ...provider,
          models: modelsFor(provider),
        } satisfies ProviderDefinition;
      },
    );
    for (const providerId of [
      'openai',
      'aliyun-bailian',
      'elevenlabs',
      'tripo',
    ] as const) {
      if (!providers.some((provider) => provider.id === providerId)) {
        providers.push(builtInExternalProvider(providerId));
      }
    }
    return { providers };
  }

  #trustedEndpoint(value: string | undefined): string {
    const url = new URL(
      value ??
        'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    );
    const loopback =
      url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    const openAi =
      url.hostname === 'api.openai.com' &&
      url.pathname === '/v1/images/generations';
    const elevenLabs =
      url.hostname === 'api.elevenlabs.io' &&
      (url.pathname === '/v1/sound-generation' || url.pathname === '/v1/music');
    if (
      (!loopback && url.protocol !== 'https:') ||
      (!loopback &&
        !openAi &&
        !elevenLabs &&
        url.hostname !== 'dashscope.aliyuncs.com' &&
        !/^[a-z0-9-]+\.(?:cn-beijing|ap-southeast-1|us-east-1)\.maas\.aliyuncs\.com$/u.test(
          url.hostname,
        ))
    ) {
      throw new ProjectError(
        'ASSET_PROVIDER_ENDPOINT_REJECTED',
        'Provider endpoint must use HTTPS on an approved OpenAI or Alibaba Cloud host.',
      );
    }
    return url.href;
  }

  #trustedCandidateUrl(value: string): string {
    const url = new URL(value);
    const loopback =
      url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (
      (!loopback && url.protocol !== 'https:') ||
      (!loopback && !url.hostname.endsWith('.aliyuncs.com'))
    ) {
      throw new ProjectError(
        'ASSET_PROVIDER_CANDIDATE_URL_REJECTED',
        'Provider candidate URL is outside the trusted Alibaba Cloud image host boundary.',
      );
    }
    return url.href;
  }

  #candidateUrls(value: unknown): string[] {
    const found: string[] = [];
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (!node || typeof node !== 'object') return;
      for (const [key, child] of Object.entries(node)) {
        if ((key === 'image' || key === 'url') && typeof child === 'string') {
          found.push(child);
        } else {
          visit(child);
        }
      }
    };
    visit(value);
    return [...new Set(found)];
  }

  #base64Candidates(value: unknown): string[] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const data = (value as { data?: unknown }).data;
    if (!Array.isArray(data)) return [];
    return data
      .map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? (item as { b64_json?: unknown }).b64_json
          : undefined,
      )
      .filter(
        (item): item is string => typeof item === 'string' && item !== '',
      );
  }

  #redact(message: string, exactSecrets: readonly string[] = []): string {
    const exactRedacted = exactSecrets.reduce(
      (value, secret) =>
        secret.length >= 4 ? value.replaceAll(secret, '[REDACTED]') : value,
      message,
    );
    return exactRedacted
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/giu, 'Bearer [REDACTED]')
      .replace(
        /(?:api[_-]?key|secret|token)\s*[:=]\s*[^\s,;]+/giu,
        '$1=[REDACTED]',
      );
  }

  #job(id: string): StudioAssetJob {
    const job = this.#store.jobs.find((item) => item.id === id);
    if (!job)
      throw new ProjectError('ASSET_JOB_NOT_FOUND', `资源任务不存在：${id}`);
    return job;
  }

  #fail(job: StudioAssetJob, message: string): StudioAssetJob {
    return this.#failDetailed(job, this.#classifyFailure(message));
  }

  #failDetailed(job: StudioAssetJob, failure: AssetJobFailure): StudioAssetJob {
    const safeFailure: AssetJobFailure = {
      ...failure,
      message: this.#redact(failure.message),
    };
    job.status = 'failed';
    job.failure = structuredClone(safeFailure);
    job.error = `${safeFailure.code}: ${safeFailure.message}`;
    job.progress = {
      stage: 'finalizing',
      fraction: null,
      message: safeFailure.retryable
        ? '任务失败，可以按诊断重试'
        : '任务失败，需要修正配置或请求',
    };
    job.updatedAt = new Date().toISOString();
    if (safeFailure.retryable && safeFailure.category !== 'timeout-ambiguous') {
      const exponential = Math.min(
        job.retryPolicy.backoffCapMs,
        job.retryPolicy.backoffBaseMs * 2 ** Math.max(0, job.attempts - 1),
      );
      const delay = Math.max(exponential, failure.retryAfterMs ?? 0);
      job.retryPolicy.nextRetryAt = new Date(Date.now() + delay).toISOString();
    } else {
      job.retryPolicy.nextRetryAt = null;
    }
    this.#finishAttempt(
      job,
      safeFailure.category === 'timeout-ambiguous' ? 'ambiguous' : 'failed',
      safeFailure.category === 'timeout-ambiguous' ? 'pending' : 'not-required',
    );
    this.#save();
    return structuredClone(job);
  }

  #save(): void {
    atomicJson(this.#storePath, this.#store);
  }

  #publishCompletionLinks(job: StudioAssetJob): void {
    if (!job.completionRunId || !this.#onExternalLink) return;
    try {
      this.#onExternalLink(job.completionRunId, 'toolCalls', job.toolCallId);
      this.#onExternalLink(job.completionRunId, 'assetJobs', job.id);
      if (job.reviewDecisionId) {
        this.#onExternalLink(
          job.completionRunId,
          'reviewDecisions',
          job.reviewDecisionId,
        );
      }
      if (job.importChangeSetId) {
        this.#onExternalLink(
          job.completionRunId,
          'changeSets',
          job.importChangeSetId,
        );
      }
    } catch (error) {
      this.#audit('asset-job.completion-link-deferred', job, {
        code:
          error instanceof ProjectError
            ? error.code
            : 'COMPLETION_RUN_LINK_FAILED',
      });
    }
  }

  #audit(
    event: string,
    job: StudioAssetJob,
    details: Record<string, unknown>,
  ): void {
    appendFileSync(
      this.#auditPath,
      `${JSON.stringify({
        schemaVersion: '1.0.0',
        event,
        jobId: job.id,
        idempotencyKey: job.idempotencyKey,
        providerId: job.providerId,
        modelId: job.modelId,
        status: job.status,
        at: new Date().toISOString(),
        details,
      })}\n`,
      'utf8',
    );
  }
}
