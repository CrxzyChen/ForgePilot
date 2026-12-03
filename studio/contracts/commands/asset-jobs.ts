import type { ExternalArtProvenance } from '../external-art.ts';

export type AssetGenerationCapability =
  'image' | 'soundEffect' | 'music' | 'speechGeneration' | 'threeD';

export type AssetJobKind = AssetGenerationCapability;

export type AssetJobStatus =
  | 'queued'
  | 'awaitingApproval'
  | 'running'
  | 'awaitingReview'
  | 'awaitingImportApproval'
  | 'failed'
  | 'cancelled'
  | 'imported'
  | 'rejected';

export type AssetFailureCategory =
  | 'missing-credential'
  | 'provider-unhealthy'
  | 'unsupported-model'
  | 'invalid-parameter'
  | 'quota'
  | 'rate-limit'
  | 'safety-refusal'
  | 'transient'
  | 'timeout-ambiguous'
  | 'cancelled'
  | 'internal';

export type AssetJobFailure = {
  code: string;
  category: AssetFailureCategory;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
};

export type AssetJobAttempt = {
  id: string;
  number: number;
  status: 'running' | 'succeeded' | 'failed' | 'ambiguous' | 'cancelled';
  startedAt: string;
  finishedAt: string | null;
  reconciliation:
    'not-required' | 'pending' | 'confirmed-not-run' | 'confirmed-run';
};

export type AssetCandidateMedia =
  | {
      kind: 'model';
      format: 'glb';
      meshes: number;
      materials: number;
      animations: number;
    }
  | {
      kind: 'image';
      width: number;
      height: number;
      format: string;
      hasAlpha: boolean;
    }
  | {
      kind: 'audio';
      durationMs: number;
      codec: string;
      sampleRateHz: number;
      channels: number;
    };

export type AssetCandidate = {
  id: string;
  artifactId: string;
  path: string;
  sha256: string;
  mime: string;
  bytes: number;
  media: AssetCandidateMedia;
  reviewState: 'awaitingReview' | 'selected' | 'rejected' | 'superseded';
  recommendation: null | {
    recommended: boolean;
    reasons: string[];
    evidenceIds: string[];
  };
  decision: null | {
    id: string;
    decision: 'selected' | 'rejected';
    source: 'human' | 'configured-policy';
    reason: string;
    decidedAt: string;
  };
  parentCandidateId: string | null;
  externalArt?: ExternalArtProvenance;
  previewImage?: { path: string; sha256: string; mime: string };
  audioMaster?: {
    id: string;
    version: 'audio-master-v1';
    sourceSha256: string;
    engineSha256: string;
    spec: AudioMasterSpec;
  };
  modelRevision?: {
    version: 'model-revision-v1';
    id: string;
    sourceSha256: string;
    derivedSha256: string;
    reason: string;
  };
};

export type StudioAssetJob = {
  id: string;
  idempotencyKey: string;
  completionRunId: string | null;
  planStepId: string | null;
  toolCallId: string;
  executionSource: 'broker-provider' | 'codex-media-tool' | 'external-art-tool';
  kind: AssetGenerationCapability;
  requestedKind: AssetJobKind;
  providerId: string;
  credentialRef: string | null;
  modelId: string;
  endpointClass: 'synchronous' | 'asynchronous' | 'streaming' | 'local';
  parameterSchemaId: string;
  routeSource: 'project' | 'studio-default' | 'request-override';
  parameters: Record<string, string | number | boolean>;
  prompt: string;
  outputName: string;
  variants: number;
  attempts: number;
  attemptHistory: AssetJobAttempt[];
  retryPolicy: {
    maxAttempts: number;
    backoffBaseMs: number;
    backoffCapMs: number;
    nextRetryAt: string | null;
  };
  status: AssetJobStatus;
  candidates: AssetCandidate[];
  selectedCandidateId: string | null;
  importedAssetId: string | null;
  importChangeSetId: string | null;
  reviewDecisionId: string | null;
  rejectedCandidateIds: string[];
  regeneration: null | {
    id: string;
    parentCandidateId: string;
    instruction: string;
  };
  error: string | null;
  failure: AssetJobFailure | null;
  progress: {
    stage: 'queued' | 'submitted' | 'processing' | 'downloading' | 'finalizing';
    fraction: number | null;
    message: string;
  };
  providerOperationId: string | null;
  providerSubmissionPending?: boolean;
  remoteCancellationGuaranteed: boolean;
  estimatedCostCny: number;
  costEstimateConfigured: boolean;
  actualCostCny: number | null;
  approval: {
    approvedBy: 'human' | 'policy' | 'codex';
    authorizationId?: string;
    policy: AssetGenerationApprovalMode;
    approvedAt: string;
    estimateCny: number;
    estimateConfigured: boolean;
    modelId: string;
    parametersSha256: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type AssetModelDefinition = {
  id: string;
  label?: string;
  kind: AssetJobKind;
  adapter:
    | 'tripo'
    | 'local-placeholder'
    | 'aliyun-bailian-image'
    | 'aliyun-bailian-tts'
    | 'aliyun-bailian-music'
    | 'openai-image'
    | 'elevenlabs-sound-effect'
    | 'elevenlabs-music';
  enabled?: boolean;
  maxVariants?: number;
  costPerCandidateCny?: number;
  defaults?: Record<string, string | number | boolean>;
};

export type ProviderDefinition = {
  id: string;
  kind?: string;
  failFirstAttempts?: number;
  enabled?: boolean;
  paid?: boolean;
  endpoint?: string;
  model?: string;
  costPerCandidateCny?: number;
  models?: AssetModelDefinition[];
  defaultModelByKind?: Partial<Record<AssetGenerationCapability, string>>;
};

export type AssetProviderConnection = {
  credentialRef: string | null;
  region: string;
  workspaceId: string | null;
  apiHost?: string | null;
};

export type AssetGenerationApprovalMode = 'always' | 'budget' | 'auto';

export type AssetGenerationApprovalPolicy = {
  mode: AssetGenerationApprovalMode;
  autoApproveMaxCny: number;
  authorizationId?: string;
  completionRunId?: string;
};

export type AssetProviderHealth = {
  id: string;
  kind: string;
  model: string | null;
  available: boolean;
  paid: boolean;
  testOnly: boolean;
  reason: string;
  costPerCandidateCny: number;
  models: Array<{
    id: string;
    label: string;
    kind: AssetJobKind;
    available: boolean;
    reason: string;
    maxVariants: number;
    promptMaxCharacters?: number;
    costPerCandidateCny: number;
    costConfigured: boolean;
    defaults: Record<string, string | number | boolean>;
  }>;
};

export type AudioMasterSpec = {
  startMs: number;
  endMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  gainDb: number;
};

export type AssetEstimateInput = {
  kind?: AssetJobKind;
  providerId?: string;
  modelId?: string;
  variants?: number;
};

export type AssetSubmitInput = {
  kind: AssetJobKind;
  providerId?: string;
  credentialRef?: string;
  modelId?: string;
  parameters?: Record<string, string | number | boolean>;
  prompt: string;
  outputName: string;
  variants?: number;
  completionRunId?: string;
  planStepId?: string | null;
  toolCallId?: string;
};

export type AssetToolOutputInput = {
  kind: AssetGenerationCapability;
  providerId: string;
  modelId: string;
  prompt: string;
  outputName: string;
  sourcePath: string;
  expectedSha256: string;
  toolCallId: string;
  idempotencyKey: string;
  parameters?: Record<string, string | number | boolean>;
  completionRunId?: string;
  planStepId?: string | null;
};

export type AssetModelRevisionInput = {
  id: string;
  candidateId: string;
  expectedSha256: string;
  /** Project-relative path inside .aigame/local/asset-candidates, with forward slashes. */
  sourcePath: string;
  derivedSha256: string;
  reason: string;
};

export type AssetEstimate = {
  providerId: string;
  modelId: string;
  variants: number;
  currency: 'CNY';
  estimatedCostCny: number;
  costConfigured: boolean;
  promptMaxCharacters: number;
};

export type AudioCandidateInspection = {
  kind: 'audio';
  codec: string;
  durationMs: number;
  sampleRateHz: number;
  channels: number;
  peak: number;
  rms: number;
  decodedSamples: number;
};

export type AssetCandidateInspection = {
  candidate: AssetCandidate;
  image: { mimeType: string; data: string } | null;
  audio: AudioCandidateInspection | null;
  subjectiveListening: false;
};

/** Imported manifest metadata is extensible; its stable identity stays mandatory. */
export type ProjectAsset = {
  id: string;
  path: string;
  kind?: string;
  mime?: string;
  bytes?: number;
  sha256?: string;
  [metadata: string]: unknown;
};

export interface AssetCommandInputs {
  'asset.cancel': { id: string };
  'asset.estimate': AssetEstimateInput;
  'asset.generate': Omit<
    AssetSubmitInput,
    'credentialRef' | 'completionRunId' | 'planStepId' | 'toolCallId'
  >;
  'asset.inspect': { id: string };
  'asset.inspect_candidate': { id: string; candidateId: string };
  'asset.job_list': Record<string, never>;
  'asset.list': Record<string, never>;
  'asset.master_audio': {
    id: string;
    candidateId: string;
    expectedSha256: string;
    spec: AudioMasterSpec;
  };
  'asset.register_model_revision': AssetModelRevisionInput;
  'asset.provider_health': Record<string, never>;
  'asset.recommend': {
    id: string;
    candidateId: string;
    reasons: string[];
    evidenceIds?: string[];
  };
  'asset.regenerate': { id: string; candidateId: string; instruction: string };
  'asset.register_tool_output': Omit<
    AssetToolOutputInput,
    'completionRunId' | 'planStepId'
  >;
  'asset.resume': { id: string };
  'asset.retry': { id: string };
}

export interface AssetCommandResults {
  'asset.cancel': StudioAssetJob;
  'asset.estimate': AssetEstimate;
  'asset.generate': StudioAssetJob;
  'asset.inspect': ProjectAsset;
  'asset.inspect_candidate': AssetCandidateInspection;
  'asset.job_list': { jobs: StudioAssetJob[] };
  'asset.list': { assets: ProjectAsset[] };
  'asset.master_audio': StudioAssetJob;
  'asset.register_model_revision': StudioAssetJob;
  'asset.provider_health': { providers: AssetProviderHealth[] };
  'asset.recommend': StudioAssetJob;
  'asset.regenerate': StudioAssetJob;
  'asset.register_tool_output': StudioAssetJob;
  'asset.resume': StudioAssetJob;
  'asset.retry': StudioAssetJob;
}

export type AssetCommand = keyof AssetCommandInputs;
