import type { ModelBuildStartInput } from '../contracts/commands/model-jobs.ts';
import type { ModelJobCompletionContext, ModelBuildJob } from '../contracts/commands/model-jobs.ts';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { realpathSync as realDirectory } from 'node:fs';
import { ModelAuthoringService } from './model-authoring-service.ts';
import { MODEL_ADAPTER_TUPLE, modelAdapterTuple, modelSourceHash, type ModelBuildArtifact } from './model-build.ts';
import type { ModelBuildTask } from './model-build-executor.ts';
import { startScheduledModelBuild } from './model-scheduled-build.ts';
import { TASK_BUDGET } from '../tasks/index.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { withWorkspaceWriteLock } from '../workspace/workspace-write-lock.ts';
import { loadProjectMaterialDependencies } from './project-material-dependencies.ts';
import { MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from './model-recipe.ts';

// JSON string escaping can double source/dependency snapshots. Keep a bounded
// record budget that can actually retain a valid maximum-sized source.
const MAX_JOB_BYTES = 2 * (MODEL_SOURCE_SAFETY_BYTES + 16_000_000) + 1_000_000;
// Bound local result/publication retention, including cache hits which need no compute slot.
// Actual computation concurrency and waiting admission belong exclusively to the shared service.
const MAX_LOCAL_JOB_LIFECYCLES = TASK_BUDGET.concurrency + TASK_BUDGET.waiting;

const active = new Map<string, { task: ModelBuildTask; done: Promise<void> }>();
const idPattern = /^model-job:[a-f0-9]{64}$/u;
const hashPattern = /^[a-f0-9]{64}$/u;
function validCompletion(
  value: ModelJobCompletionContext | null | undefined,
): boolean {
  return (
    value == null ||
    (typeof value === 'object' &&
      /^completion-run:[a-f0-9]{24}$/u.test(value.completionRunId) &&
      (value.planStepId === null ||
        /^plan-step:[a-f0-9]{24}$/u.test(value.planStepId)))
  );
}
function fail(code: string, message: string): never {
  throw new ModelDocumentError(code, '', message);
}
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'ESRCH'
    );
  }
}

/** Owns derived build state only. Publication still requires a reviewed resource transaction. */
export class ModelBuildJobs {
  readonly root: string;
  readonly directory: string;
  readonly cache: string;
  readonly authoring: ModelAuthoringService;
  readonly #signal: AbortSignal | undefined;
  constructor(projectRoot: string, options: { signal?: AbortSignal } = {}) {
    this.#signal = options.signal;
    this.root = realDirectory(projectRoot);
    this.directory = join(this.root, '.aigame', 'model-jobs');
    this.cache = join(this.directory, 'cache');
    this.assertPrivateDirectories();
    this.authoring = new ModelAuthoringService(this.root);
  }
  private assertPrivateDirectories(): void {
    for (const components of [
      ['.aigame'],
      ['.aigame', 'local'],
      ['.aigame', 'model-jobs'],
      ['.aigame', 'model-jobs', 'cache'],
    ]) {
      const path = join(this.root, ...components);
      if (existsSync(path) && lstatSync(path).isSymbolicLink())
        fail(
          'MODEL_JOB_PATH',
          'Private model state cannot traverse a symbolic link.',
        );
      mkdirSync(path, { recursive: true });
    }
  }
  private key(id: string): string {
    return `${this.root}/${id}`;
  }
  private path(id: string): string {
    this.assertPrivateDirectories();
    if (!idPattern.test(id)) fail('MODEL_JOB_ID', 'Invalid model job ID.');
    return join(this.directory, `${id.slice(10)}.json`);
  }
  private atomic(path: string, value: unknown): void {
    this.assertPrivateDirectories();
    if (existsSync(path) && lstatSync(path).isSymbolicLink())
      fail('MODEL_JOB_PATH', 'Private model state cannot be a link.');
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(value));
      renameSync(temp, path);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  private load(id: string): ModelBuildJob {
    const path = this.path(id);
    if (!existsSync(path))
      fail('MODEL_JOB_NOT_FOUND', 'Model build job does not exist.');
    if (lstatSync(path).isSymbolicLink() || statSync(path).size > MAX_JOB_BYTES)
      fail('MODEL_JOB_CORRUPT', 'Invalid job record.');
    let job: ModelBuildJob;
    try {
      job = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return fail('MODEL_JOB_CORRUPT', 'Invalid job JSON.');
    }
    if (
      !job ||
      !validCompletion(job.completion) ||
      job.schemaVersion !== '1.0.0' ||
      job.id !== id ||
      typeof job.path !== 'string' ||
      !hashPattern.test(job.requestHash) ||
      !Number.isSafeInteger(job.attempt) ||
      job.attempt < 0 ||
      typeof job.cacheHit !== 'boolean' ||
      typeof job.source !== 'string' ||
      job.source.length > MODEL_SOURCE_SAFETY_BYTES ||
      Buffer.byteLength(job.source) > MODEL_SOURCE_SAFETY_BYTES ||
      modelSourceHash(job.source) !== job.sourceHash ||
      !hashPattern.test(job.cacheKey) ||
      ![
        'queued',
        'running',
        'succeeded',
        'failed',
        'cancelled',
        'interrupted',
      ].includes(job.status) ||
      (job.ownerPid !== null &&
        (!Number.isSafeInteger(job.ownerPid) || job.ownerPid <= 0))
    )
      fail('MODEL_JOB_CORRUPT', 'Model job record failed validation.');
    if (
      job.materialSources !== undefined &&
      (!Array.isArray(job.materialSources) ||
        job.materialSources.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== 2 ||
            typeof row[0] !== 'string' ||
            typeof row[1] !== 'string',
        ) ||
        new Set(job.materialSources.map((row) => row[0])).size !==
          job.materialSources.length)
    )
      fail('MODEL_JOB_CORRUPT', 'Invalid material dependency snapshot.');
    return job;
  }
  private save(job: ModelBuildJob): void {
    if (Buffer.byteLength(JSON.stringify(job)) > MAX_JOB_BYTES)
      fail(
        'MODEL_JOB_BUDGET',
        'Model and material snapshot exceed the job byte budget.',
      );
    this.atomic(this.path(job.id), job);
  }
  private compatible(job: ModelBuildJob): boolean {
    return (
      job.requestHash ===
        modelSourceHash(
          JSON.stringify({
            path: job.path,
            sourceHash: job.sourceHash,
            adapter: MODEL_ADAPTER_TUPLE,
            ...this.materialKey(job.materialSources),
          }),
        ) &&
      job.cacheKey ===
        modelSourceHash(
          JSON.stringify({
            sourceHash: job.sourceHash,
            adapter: MODEL_ADAPTER_TUPLE,
            ...this.materialKey(job.materialSources),
          }),
        )
    );
  }
  private assertCompatible(job: ModelBuildJob): void {
    if (!this.compatible(job))
      fail(
        'MODEL_JOB_ADAPTER_CHANGED',
        'Build environment changed; submit a new build key instead of resuming an incompatible artifact.',
      );
  }
  private async persist<T>(action: () => T): Promise<T> {
    const deadline = Date.now() + 5000;
    for (let attempt = 0; ; attempt++) {
      try {
        return withWorkspaceWriteLock(this.root, action);
      } catch (error) {
        if (
          !error ||
          typeof error !== 'object' ||
          !('code' in error) ||
          error.code !== 'WORKSPACE_WRITE_BUSY' ||
          Date.now() >= deadline
        )
          throw error;
        // Keep the completed worker result and active task handle while a
        // different writer commits. Validation runs again inside the lock.
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(25 * (attempt + 1), 150)),
        );
      }
    }
  }
  private view(job: ModelBuildJob) {
    const { source: _source, materialSources: _materials, ...summary } = job;
    return { ...summary, adapterCompatible: this.compatible(job) };
  }
  private materialKey(sources?: Array<[string, string]>) {
    return sources?.length
      ? { materialHash: modelSourceHash(JSON.stringify(sources)) }
      : {};
  }
  private assertMaterialsCurrent(
    job: Pick<ModelBuildJob, 'source' | 'materialSources'>,
  ): void {
    const current = [
      ...loadProjectMaterialDependencies(this.root, [
        parseModelRecipe(job.source),
      ]).sources,
    ];
    if (JSON.stringify(current) !== JSON.stringify(job.materialSources ?? []))
      fail(
        'MODEL_MATERIAL_CHANGED',
        'Material dependencies changed; submit a new build key.',
      );
  }
  get(id: string) {
    return withWorkspaceWriteLock(this.root, () => {
      const job = this.load(id);
      return this.reconcileOwner(job);
    });
  }
  list() {
    return withWorkspaceWriteLock(this.root, () => {
      this.assertPrivateDirectories();
      const files = readdirSync(this.directory)
        .filter((file) => /^[a-f0-9]{64}\.json$/u.test(file))
        .sort();
      if (files.length > 128)
        fail('MODEL_JOB_BUDGET', 'Model task inventory exceeds 128 records.');
      return files.map((file) =>
        this.reconcileOwner(this.load(`model-job:${file.slice(0, -5)}`)),
      );
    });
  }
  private reconcileOwner(job: ModelBuildJob) {
    const id = job.id;
    if (
      ['queued', 'running', 'cancelled'].includes(job.status) &&
      !active.has(this.key(id)) &&
      job.ownerPid !== null &&
      (job.ownerPid === process.pid || !processAlive(job.ownerPid))
    ) {
      const cancelled = job.status === 'cancelled';
      job.status = cancelled ? 'cancelled' : 'interrupted';
      job.ownerPid = null;
      if (!cancelled)
        job.diagnostic = {
          code: 'MODEL_BUILD_INTERRUPTED',
          path: job.path,
          message: 'Build owner exited; explicit resume is available.',
        };
      this.save(job);
    }
    return this.view(job);
  }
  private cached(job: ModelBuildJob): ModelBuildArtifact | null {
    this.assertPrivateDirectories();
    const path = join(this.cache, `${job.cacheKey}.json`);
    if (!existsSync(path)) return null;
    if (lstatSync(path).isSymbolicLink() || statSync(path).size > 64_000_000)
      return null;
    try {
      const artifact: ModelBuildArtifact = JSON.parse(
        readFileSync(path, 'utf8'),
      );
      const recipe = parseModelRecipe(job.source);
      const adapterTuple = modelAdapterTuple(recipe.generatorVersion, artifact.geometry.materials.some(material => material.normalTexture));
      if (
        artifact.schemaVersion !== '1.0.0' ||
        artifact.sourceHash !== job.sourceHash ||
        JSON.stringify(artifact.adapterTuple) !==
          JSON.stringify(adapterTuple) ||
        artifact.artifactHash !==
          modelSourceHash(
            JSON.stringify({
              adapterTuple: artifact.adapterTuple,
              geometry: artifact.geometry,
            }),
          ) ||
        artifact.triangleCount > 100000 ||
        artifact.partCount > 250
      )
        return null;
      return artifact;
    } catch {
      return null;
    }
  }
  start(
    input: ModelBuildStartInput,
    completion: ModelJobCompletionContext | null = null,
    assertSubmissionCurrent?: () => void,
  ) {
    this.assertOwnerActive();
    if (!validCompletion(completion))
      fail('MODEL_JOB_COMPLETION', 'Invalid internal completion context.');
    if (
      typeof input.idempotencyKey !== 'string' ||
      !input.idempotencyKey.length ||
      input.idempotencyKey.length > 160
    )
      fail('MODEL_JOB_KEY', 'Expected a bounded idempotency key.');
    const document = this.authoring.query(input.path);
    if (document.sourceHash !== input.expectedSourceHash)
      fail('MODEL_SOURCE_CONFLICT', 'Source changed before build submission.');
    const id = `model-job:${modelSourceHash(input.idempotencyKey)}`;
    const materialSources = [
      ...loadProjectMaterialDependencies(this.root, [
        parseModelRecipe(document.source),
      ]).sources,
    ];
    const requestHash = modelSourceHash(
      JSON.stringify({
        path: document.path,
        sourceHash: document.sourceHash,
        adapter: MODEL_ADAPTER_TUPLE,
        ...this.materialKey(materialSources),
      }),
    );
    let launch = false;
    withWorkspaceWriteLock(this.root, () => {
      assertSubmissionCurrent?.();
      this.assertMaterialsCurrent({ source: document.source, materialSources });
      if (existsSync(this.path(id))) {
        const existing = this.load(id);
        if (
          (existing.completion?.completionRunId ?? null) !==
          (completion?.completionRunId ?? null)
        )
          fail(
            'MODEL_JOB_GOAL_CONFLICT',
            'Idempotency key belongs to another Goal; use a new key.',
          );
        if (existing.requestHash !== requestHash)
          fail(
            'MODEL_JOB_KEY_CONFLICT',
            'Idempotency key belongs to another input.',
          );
        return;
      }
      if (active.size >= MAX_LOCAL_JOB_LIFECYCLES)
        fail(
          'MODEL_JOB_BUSY',
          'Local model job lifecycle budget reached; wait for pending publication to finish.',
        );
      if (
        readdirSync(this.directory).filter((p) =>
          /^[a-f0-9]{64}\.json$/u.test(p),
        ).length >= 128
      )
        fail(
          'MODEL_JOB_BUDGET',
          '128 retained jobs reached; archive old jobs before adding more.',
        );
      const job: ModelBuildJob = {
        schemaVersion: '1.0.0',
        id,
        requestHash,
        path: document.path,
        source: document.source,
        ...(materialSources.length ? { materialSources } : {}),
        sourceHash: document.sourceHash,
        cacheKey: modelSourceHash(
          JSON.stringify({
            sourceHash: document.sourceHash,
            adapter: MODEL_ADAPTER_TUPLE,
            ...this.materialKey(materialSources),
          }),
        ),
        status: 'queued',
        ownerPid: process.pid,
        attempt: 0,
        cacheHit: false,
        artifactHash: null,
        diagnostic: null,
        completion: completion ? { ...completion } : null,
      };
      this.save(job);
      launch = true;
    });
    if (launch) this.launch(id);
    return this.get(id);
  }
  private launch(id: string): void {
    const job = withWorkspaceWriteLock(this.root, () => {
      const job = this.load(id);
      job.status = 'running';
      job.ownerPid = process.pid;
      job.attempt++;
      job.diagnostic = null;
      this.save(job);
      return job;
    });
    const cached = this.cached(job);
    const task: ModelBuildTask = cached
      ? {
          result: Promise.resolve(cached),
          closed: Promise.resolve(),
          cancel() {},
        }
      : startScheduledModelBuild(job.source, {
          projectRoot: this.root,
          requestId: job.id,
          attempt: job.attempt,
          materialSources: new Map(job.materialSources ?? []),
        });
    const cancel = () => task.cancel();
    this.#signal?.addEventListener('abort', cancel, { once: true });
    if (this.#signal?.aborted) cancel();
    // The durable job record is the cross-process cancellation mailbox. Never
    // kill the owning server: it may own unrelated builds and project tools.
    const cancellationPoll = setInterval(() => {
      try {
        const current = this.load(id);
        if (
          current.attempt === job.attempt &&
          current.ownerPid === process.pid &&
          current.status === 'cancelled'
        )
          task.cancel();
      } catch {
        // Unreadable ownership is not permission to keep doing work. The
        // result persistence path reports the original state error to waiters.
        task.cancel();
      }
    }, 50);
    cancellationPoll.unref();
    const done = task.result
      .then((artifact) => {
        return this.persist(() => {
          const current = this.load(id);
          this.assertOwnerActive();
          if (current.status === 'cancelled') {
            current.ownerPid = null;
            this.save(current);
            return;
          }
          this.assertMaterialsCurrent(job);
          if (this.authoring.query(job.path).sourceHash !== job.sourceHash)
            fail(
              'MODEL_SOURCE_CHANGED',
              'Build result belongs to an older source revision.',
            );
          const bytes = JSON.stringify(artifact);
          const target = join(this.cache, `${job.cacheKey}.json`);
          const used = readdirSync(this.cache)
            .filter(
              (file) =>
                /^[a-f0-9]{64}\.json$/u.test(file) &&
                join(this.cache, file) !== target,
            )
            .reduce(
              (total, file) => total + statSync(join(this.cache, file)).size,
              0,
            );
          if (
            Buffer.byteLength(bytes) > 64_000_000 ||
            used + Buffer.byteLength(bytes) > 128_000_000
          )
            fail(
              'MODEL_CACHE_BUDGET',
              'Model cache budget reached; previous artifacts were preserved.',
            );
          if (!cached) this.atomic(target, artifact);
          current.status = 'succeeded';
          current.ownerPid = null;
          current.cacheHit = !!cached;
          current.artifactHash = artifact.artifactHash;
          current.diagnostic = null;
          this.save(current);
        });
      })
      .catch((error: unknown) => {
        return this.persist(() => {
          const current = this.load(id);
          if (current.status !== 'cancelled') {
            current.status =
              this.#signal?.aborted ||
              (error instanceof ModelDocumentError &&
                error.diagnostic.code === 'MODEL_BUILD_CANCELLED')
                ? 'cancelled'
                : 'failed';
            current.diagnostic =
              error instanceof ModelDocumentError
                ? error.diagnostic
                : {
                    code: 'MODEL_JOB_FAILED',
                    path: job.path,
                    message:
                      error instanceof Error ? error.message : String(error),
                  };
          }
          current.ownerPid = null;
          this.save(current);
        });
      })
      .finally(() => {
        this.#signal?.removeEventListener('abort', cancel);
        clearInterval(cancellationPoll);
        active.delete(this.key(id));
      });
    active.set(this.key(id), { task, done });
    // Keep rejected persistence visible to waiters without an unhandled rejection.
    void done.catch(() => undefined);
  }
  async wait(id: string) {
    await active.get(this.key(id))?.done;
    return this.get(id);
  }
  private assertOwnerActive(): void {
    if (this.#signal?.aborted)
      fail(
        'MODEL_BUILD_CANCELLED',
        'Owning workspace closed; build cancelled.',
      );
  }
  cancel(id: string) {
    withWorkspaceWriteLock(this.root, () => {
      const job = this.load(id);
      if (!['queued', 'running'].includes(job.status)) return;
      job.status = 'cancelled';
      job.diagnostic = {
        code: 'MODEL_BUILD_CANCELLED',
        path: job.path,
        message: 'Build cancellation requested.',
      };
      this.save(job);
      active.get(this.key(id))?.task.cancel();
    });
    return this.get(id);
  }
  resume(
    id: string,
    assertResumeAllowed?: (
      completion: ModelJobCompletionContext | null,
    ) => void,
  ) {
    this.assertOwnerActive();
    this.assertCompatible(this.load(id));
    const summary = this.get(id);
    if (['queued', 'running', 'succeeded'].includes(summary.status))
      return summary;
    let launch = false;
    withWorkspaceWriteLock(this.root, () => {
      const job = this.load(id);
      this.assertCompatible(job);
      this.assertMaterialsCurrent(job);
      assertResumeAllowed?.(job.completion ?? null);
      if (
        active.has(this.key(id)) ||
        (job.ownerPid !== null &&
          job.ownerPid !== process.pid &&
          processAlive(job.ownerPid))
      )
        fail(
          'MODEL_JOB_STILL_STOPPING',
          'Wait for the previous worker to finish before resuming.',
        );
      if (['queued', 'running', 'succeeded'].includes(job.status)) return;
      if (active.size >= MAX_LOCAL_JOB_LIFECYCLES)
        fail(
          'MODEL_JOB_BUSY',
          'Local model job lifecycle budget reached; wait for pending publication to finish.',
        );
      if (this.authoring.query(job.path).sourceHash !== job.sourceHash)
        fail(
          'MODEL_SOURCE_CONFLICT',
          'Resume requires the original source revision; submit changed sources with a new key.',
        );
      job.status = 'queued';
      job.ownerPid = process.pid;
      this.save(job);
      launch = true;
    });
    if (launch) this.launch(id);
    return this.get(id);
  }
  artifact(id: string): ModelBuildArtifact {
    const job = this.load(id);
    this.assertCompatible(job);
    this.assertMaterialsCurrent(job);
    if (job.status !== 'succeeded')
      fail('MODEL_JOB_NOT_READY', 'Build has not succeeded.');
    if (this.authoring.query(job.path).sourceHash !== job.sourceHash)
      fail('MODEL_ARTIFACT_STALE', 'Artifact is not current for this source.');
    const artifact = this.cached(job);
    if (!artifact || artifact.artifactHash !== job.artifactHash)
      fail(
        'MODEL_CACHE_INVALID',
        'Cached artifact is missing or corrupt; rebuild is required.',
      );
    return artifact;
  }
}
