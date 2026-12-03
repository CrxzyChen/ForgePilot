export interface ModelJobCompletionContext {
  completionRunId: string;
  planStepId: string | null;
}

export interface ModelBuildJob {
  schemaVersion: '1.0.0';
  id: string;
  requestHash: string;
  path: string;
  sourceHash: string;
  source: string;
  materialSources?: Array<[string, string]>;
  cacheKey: string;
  status:
    'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  ownerPid: number | null;
  attempt: number;
  cacheHit: boolean;
  artifactHash: string | null;
  diagnostic: ModelDiagnostic | null;
  completion?: ModelJobCompletionContext | null;
}

export interface ModelDiagnostic {
  code: string;
  path: string;
  message: string;
}

export type ModelBuildStartInput = {
  path: string;
  expectedSourceHash: string;
  idempotencyKey: string;
};

/** Serializable artifact summary; raw geometry and worker handles stay internal. */
export type ModelBuildResult = {
  id: string;
  modelId: string;
  sourceHash: string;
  artifactHash: string;
  adapterTuple: {
    generator: string;
    adapter: string;
    scalarFormat: string;
    runtime: string;
    platform: string;
    architecture: string;
  };
  partCount: number;
  triangleCount: number;
  materialCount: number;
  bounds: {
    min: [number, number, number];
    max: [number, number, number];
  } | null;
  published: false;
};

export interface ModelJobCommandInputs {
  'model.build.start': ModelBuildStartInput;
  'model.build.status': { id: string };
  'model.build.cancel': { id: string };
  'model.build.resume': { id: string };
  'model.build.result': { id: string };
}

export interface ModelJobCommandResults {
  'model.build.start': ModelBuildJobSummary;
  'model.build.status': ModelBuildJobSummary;
  'model.build.cancel': ModelBuildJobSummary;
  'model.build.resume': ModelBuildJobSummary;
  'model.build.result': ModelBuildResult;
}

export type ModelJobCommand = keyof ModelJobCommandInputs;

export type ModelBuildJobSummary = Omit<
  ModelBuildJob,
  'source' | 'materialSources'
> & {
  adapterCompatible: boolean;
};
