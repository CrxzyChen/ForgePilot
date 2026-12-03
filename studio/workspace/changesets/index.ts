import { projectTrashPath } from '../../contracts/project-trash.ts';
import { isUtf8 } from 'node:buffer';
import { assertWorkspaceFilePaths } from '../../compiler/resource-path.ts';
import { AUTHORING_DATA_SNAPSHOT_BUDGET } from './authoring-data-snapshot.ts';
import { changeSetCapacity } from '../../contracts/changeset-capacity.ts';
import { workspaceAsyncCostPhase, workspaceSyncCostPhase } from '../workspace-command-cost.ts';
import { parseChangeSetSelection, type SelectedChangeSet } from '../../contracts/changeset-refresh.ts';
import type {
  ChangeFileReadInput,
  ChangeFilePage,
  ChangeSetProposalInput,
  ChangeSetRollbackProposalInput,
} from '../../contracts/commands/changesets.ts';
import type {
  StudioChangeOperation,
  StudioFileDiff,
  StudioChangeSet,
} from '../../contracts/commands/changesets.ts';
import {
  workspaceFingerprint,
  workspaceFingerprintAsync,
} from '../workspace-fingerprint.ts';
import {
  assetHistoryUpgradeBase,
  captureChangeSetAssetSource,
  fingerprintChangeSetAssetSource as fingerprintChangeSetSource,
  fingerprintChangeSetAssetSourceAsync as fingerprintChangeSetSourceAsync,
} from './asset-source-snapshot.ts';
import { assertChangeSetDiffBudget } from './diff-admission.ts';
import { ChangeSetPublicProjectionCache } from './public-projection-cache.ts';
import { removePreviewScratch } from './preview-scratch.ts';
import { captureAnimationCandidateInputs, verifyAnimationCandidateInputs } from './animation-candidate-inputs.ts';
import { assertReviewRevision, reviewRevision, verifyReviewRevision, type ReviewRevision } from './review-revision.ts';
import {
  changeTransactionIdentity,
  type TransactionReceipt,
} from '../workspace-transaction-receipts.ts';
import { createHash, randomUUID } from 'node:crypto';
import { isAnimationBackgroundProposal } from '../../animation/animation-background-proposal.ts';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createScratch } from '../workspace-storage.mjs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { ProjectError } from '../../contracts/project.ts';
import { MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from '../../model/model-recipe.ts';
import {
  assertChangeSetSnapshotFileBudget,
  assertChangeSetProposalBudget,
} from './proposal-admission.ts';
import {
  STUDIO_MUTATING_COMMANDS,
  StudioCommandRegistry,
} from '../studio-command-registry.ts';

type FileBytes = { path: string; content: Buffer };
const APPLY_VALIDATION_CODES = new Set([
  'CHANGESET_PROPOSAL_CHANGED',
  'CHANGESET_APPROVAL_REQUIRED',
  'CHANGESET_BASE_CHANGED',
  'CHANGESET_POLICY_EXPIRED',
  'CHANGESET_APPROVAL_HASH_MISMATCH',
  'CHANGESET_REVIEW_REQUIRED',
  'CHANGESET_REVIEW_STALE',
  'REVIEW_DELIVERY_RECEIPT',
  'REVIEW_DELIVERY_UNKNOWN',
  'REVIEW_DELIVERY_STALE',
  'REVIEW_DELIVERY_HASH',
]);
export type PreparedChangeSetApproval = {
  changeId: string;
  proposalHash: string;
  baseFingerprint: string;
  selectedOperationIds: string[];
  materialized: {
    diffs: StudioFileDiff[];
    files: FileBytes[];
    originalFiles: FileBytes[];
  };
};
export type PreparedAnimationApproval = PreparedChangeSetApproval;

type StoredChangeSet = StudioChangeSet & {
  approvedFiles: FileBytes[] | null;
  originalFiles: FileBytes[] | null;
};

type ServiceOptions = {
  /** Trusted host selection; never an arbitrary project/input budget. */
  defaultCapacity?: ChangeSetProposalInput['capacity'];
  /** Select only when this host can deliver and authorize complete paged review. */
  defaultReviewProtocol?: ChangeSetProposalInput['reviewProtocol'];
  /** Host-owned scratch directory for cancellable preview computation. */
  previewDirectory?: string;
  projectRoot: string;
  kernelCliPath: string;
  registry: StudioCommandRegistry;
  authorizeGoalChange?: (change: StudioChangeSet) => string | null;
  authorizeProjectChange?: (change: StudioChangeSet) => string | null;
  /** Trusted host callback for an explicit user-delegated, exact proposal review.
   * Never derive this authority from project files or agent tool arguments. */
  authorizeDelegatedReview?: (change: StudioChangeSet) => string | null;
};

const MAX_DIFF_TEXT = 256 * 1024;

function sha256(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function trashEntryId(changeId: string, operationId: string): string {
  return sha256(`${changeId}/${operationId}`).slice(0, 32);
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function contentHash(value: unknown): string {
  return sha256(JSON.stringify(canonical(value)));
}

function validateCapacityIdentity(change: StudioChangeSet): void {
  changeSetCapacity(change.capacity);
  if (change.status !== 'awaitingApproval') return;
  const hash = contentHash({
    ...(change.reviewProtocol ? { reviewProtocol: change.reviewProtocol } : {}),
    capacity: change.capacity ?? 'changeset-capacity/2', summary: change.summary, baseFingerprint: change.baseFingerprint,
    operations: change.operations,
    files: change.files.map(({ path, beforeHash, afterHash }) => ({ path, beforeHash, afterHash })),
  });
  // Recognize a stripped new-contract field without imposing a new decoder
  // restriction on historical, capacity-less records.
  if (change.capacity === undefined ? hash === change.proposalHash : hash !== change.proposalHash)
    throw new ProjectError('CHANGESET_PROPOSAL_CHANGED', 'ChangeSet 容量或提案内容已变化。');
}

function textOrNull(content: Buffer | undefined): string | null {
  if (!content || content.length > MAX_DIFF_TEXT || content.includes(0) || !isUtf8(content)) {
    return null;
  }
  return content.toString('utf8');
}

export class StudioChangeSetService {
  readonly #publicProjections = new ChangeSetPublicProjectionCache();
  readonly #prepared = new WeakMap<
    StudioChangeSet,
    { stored: StoredChangeSet; signal: AbortSignal }
  >();
  readonly #root: string;
  readonly #previewDirectory?: string;
  readonly #defaultReviewProtocol: ChangeSetProposalInput['reviewProtocol'];
  readonly #defaultCapacity: ChangeSetProposalInput['capacity'];
  readonly #registry: StudioCommandRegistry;
  readonly #changesRoot: string;
  readonly #auditPath: string;
  readonly #authorizeGoalChange: ServiceOptions['authorizeGoalChange'];
  readonly #authorizeProjectChange: ServiceOptions['authorizeProjectChange'];
  readonly #authorizeDelegatedReview: ServiceOptions['authorizeDelegatedReview'];

  constructor(options: ServiceOptions) {
    changeSetCapacity(options.defaultCapacity);
    this.#defaultCapacity = options.defaultCapacity;
    if (options.defaultReviewProtocol !== undefined && options.defaultReviewProtocol !== 'changeset-review/2')
      throw new ProjectError('CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED', 'Unsupported ChangeSet review protocol.');
    this.#defaultReviewProtocol = options.defaultReviewProtocol;
    this.#root = resolve(options.projectRoot);
    this.#previewDirectory = options.previewDirectory;
    this.#registry = options.registry;
    this.#authorizeGoalChange = options.authorizeGoalChange;
    this.#authorizeProjectChange = options.authorizeProjectChange;
    this.#authorizeDelegatedReview = options.authorizeDelegatedReview;
    this.#changesRoot = join(this.#root, '.aigame', 'local', 'changes');
    this.#auditPath = join(this.#root, '.aigame', 'audit.jsonl');
    mkdirSync(this.#changesRoot, { recursive: true });
  }

  /** Internal worker computation only: does not persist or approve a proposal. */
  prepareProposal(
    input: ChangeSetProposalInput,
    inverse = false,
  ): StudioChangeSet {
    return this.#propose(this.#selectContracts(input), inverse);
  }

  #selectContracts(input: ChangeSetProposalInput): ChangeSetProposalInput {
    return { ...input,
      ...(this.#defaultReviewProtocol && input?.reviewProtocol === undefined ? { reviewProtocol: this.#defaultReviewProtocol } : {}),
      ...(this.#defaultCapacity && input?.capacity === undefined ? { capacity: this.#defaultCapacity } : {}),
    };
  }

  async propose(
    input: ChangeSetProposalInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<StudioChangeSet> {
    return this.persistPreparedProposal(
      await this.prepareProposalAsync(input, options),
    );
  }

  /** Host-owned preparation handle; no persisted proposal or approval exists yet. */
  async prepareProposalAsync(
    input: ChangeSetProposalInput,
    options: { signal?: AbortSignal; inverse?: boolean } = {},
  ): Promise<StudioChangeSet> {
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#registry.lifetimeSignal])
      : this.#registry.lifetimeSignal;
    const candidate = await workspaceAsyncCostPhase('authoring-preview-request', () =>
      this.#registry.prepareChangeSetProposal(this.#selectContracts(input), {
        ...options,
        signal,
      }),
    );
    signal.throwIfAborted();
    const stored: StoredChangeSet = {
      ...candidate,
      approvedFiles: null,
      originalFiles: null,
    };
    if (
      (await workspaceAsyncCostPhase('authoring-source-validation', () =>
        stored.operations.length === 1 && stored.operations[0].command === 'change.rollback'
        ? workspaceFingerprintAsync(this.#root, signal)
        : fingerprintChangeSetSourceAsync(this.#root, signal, assetHistoryUpgradeBase(stored.operations)))) !==
      stored.baseFingerprint
    )
      throw new ProjectError(
        'CHANGESET_BASE_CHANGED',
        '项目在规划后发生变化，请让 Codex 重新生成 ChangeSet。',
      );
    signal.throwIfAborted();
    const handle = this.#public(stored);
    this.#prepared.set(handle, { stored: structuredClone(stored), signal });
    return handle;
  }

  /** Consumes only a preparation created by this service; caller edits cannot alter the stored bytes. */
  persistPreparedProposal(handle: StudioChangeSet): StudioChangeSet {
    const prepared = this.#prepared.get(handle);
    if (!prepared)
      throw new ProjectError(
        'CHANGESET_PREPARATION_INVALID',
        '提案准备结果不属于当前服务或已经使用。',
      );
    this.#prepared.delete(handle);
    prepared.signal.throwIfAborted();
    const stored = prepared.stored;
    return workspaceSyncCostPhase('authoring-persist', () => {
      this.#save(stored);
      this.#audit('changeset.propose', stored, 'ok');
      return this.#public(stored);
    });
  }

  /** An inverse is reviewed and applied as a new transaction, not global Undo. */
  async proposeRollback(
    input: ChangeSetRollbackProposalInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<StudioChangeSet> {
    try {
      const capacity = this.#load(input.id).capacity;
      return this.persistPreparedProposal(
        await this.prepareProposalAsync(
          {
            summary: input.summary,
            ...(capacity ? { capacity } : {}),
            operations: [
              {
                command: 'change.rollback',
                input: {
                  id: input.id,
                  expectedProposalHash: input.expectedProposalHash,
                },
              },
            ],
          },
          { ...options, inverse: true },
        ),
      );
    } catch (error) {
      if (error instanceof ProjectError && error.code === 'CHANGESET_ROLLBACK_CONFLICT') {
        // Resolve only after rejection; successful previews incur no extra copy.
        let target: StoredChangeSet;
        try { target = this.#load(input.id); } catch { throw error; }
        if (target.proposalHash === input.expectedProposalHash)
          this.#audit('changeset.rollback-proposal-validation', target, 'rejected', error.code);
      }
      throw error;
    }
  }

  #propose(
    input: ChangeSetProposalInput,
    inverse = false,
  ): StudioChangeSet {
    assertChangeSetProposalBudget(input);
    const summary = input.summary?.trim();
    if (
      !summary ||
      !Array.isArray(input.operations) ||
      input.operations.length === 0
    ) {
      throw new ProjectError(
        'CHANGESET_ARGUMENT_INVALID',
        'ChangeSet 需要摘要和至少一个语义操作。',
      );
    }
    const operations = input.operations.map((operation, index) => {
      if (
        !(inverse && operation.command === 'change.rollback') &&
        !STUDIO_MUTATING_COMMANDS.has(operation.command)
      ) {
        throw new ProjectError(
          'CHANGESET_COMMAND_NOT_MUTATING',
          `不允许作为 AI ChangeSet 的命令：${operation.command}`,
        );
      }
      return {
        id: `operation:${index + 1}`,
        command: operation.command,
        input: structuredClone(operation.input ?? {}),
        description: operation.description?.trim() || operation.command,
      };
    });
    const sourceRevision: { fingerprint?: string } = {
      fingerprint: operations.length === 1 && operations[0].command === 'change.rollback'
        ? workspaceFingerprint(this.#root)
        : undefined,
    };
    const changeId = `changeset:${randomUUID()}`;
    const materialized = this.#materialize(changeId, operations, sourceRevision, input.reviewProtocol, input.capacity);
    const baseFingerprint = sourceRevision.fingerprint;
    if (!baseFingerprint)
      throw new ProjectError('CHANGESET_SOURCE_CHANGED', 'ChangeSet 缺少已捕获的源码指纹。');
    const proposalPayload = {
      ...(input.reviewProtocol ? { reviewProtocol: input.reviewProtocol } : {}),
      ...(input.capacity ? { capacity: input.capacity } : {}),
      summary,
      baseFingerprint,
      operations,
      files: materialized.diffs.map(({ path, beforeHash, afterHash }) => ({
        path,
        beforeHash,
        afterHash,
      })),
    };
    const stored: StoredChangeSet = {
      schemaVersion: '1.0.0',
      ...(input.reviewProtocol ? { reviewProtocol: input.reviewProtocol } : {}),
      ...(input.capacity ? { capacity: input.capacity } : {}),
      id: changeId,
      summary,
      createdAt: new Date().toISOString(),
      status: 'awaitingApproval',
      baseFingerprint,
      proposalHash: contentHash(proposalPayload),
      operations,
      selectedOperationIds: operations.map(({ id }) => id),
      files: materialized.diffs,
      approval: null,
      testResult: null,
      error: null,
      approvedFiles: null,
      originalFiles: null,
    };
    return this.#public(stored);
  }

  list(): StudioChangeSet[] {
    return this.#registry.withTransactionReceipts([], () =>
      readdirSync(this.#changesRoot)
        .filter((name) => name.endsWith('.json'))
        .map((name) => this.#readPublicFile(join(this.#changesRoot, name)))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    );
  }

  /** Fresh bounded presentation reads, sharing ordinary recovery and receipts. */
  readSelected(selection: unknown): SelectedChangeSet[] {
    const ids = parseChangeSetSelection(selection);
    return this.#registry.withTransactionReceipts([], () => ids.map(id => {
      const path = this.#path(id);
      try {
        return { id, change: this.#readPublicFile(path, id) };
      } catch (error) {
        const failure = error as NodeJS.ErrnoException;
        if (failure.code === 'ENOENT' && failure.path === path) return { id, change: null };
        throw error;
      }
    }));
  }

  /** Completion polling needs status, not cloned file bodies and operations. */
  listStatuses(
    ids?: readonly string[],
  ): Array<{ id: string; status: StudioChangeSet['status'] }> {
    if (ids)
      return this.#registry.withTransactionReceipts([], () =>
        [...new Set(ids)].flatMap((id) => {
          const path = this.#path(id);
          if (!existsSync(path)) return [];
          const { status } = this.#readFile(path);
          return [{ id, status }];
        }),
      );
    return this.#listStored().map(({ id, status }) => ({ id, status }));
  }

  #listStored(): StoredChangeSet[] {
    // Nested receipt reconciliation shares this registry's transaction scope:
    // recover and reload history once, with all status reads under the same lock.
    return this.#registry.withTransactionReceipts([], () =>
      readdirSync(this.#changesRoot)
        .filter((name) => name.endsWith('.json'))
        .map((name) => this.#readFile(join(this.#changesRoot, name)))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    );
  }

  read(changeId: string): StudioChangeSet {
    const path = this.#path(changeId);
    if (!existsSync(path)) {
      this.#publicProjections.delete(path);
      throw new ProjectError(
        'CHANGESET_NOT_FOUND',
        `ChangeSet 不存在：${changeId}`,
      );
    }
    // Durable bytes and receipts are fresh; public projection reuse is keyed by
    // their actual content hash and always returns a caller-owned graph.
    return this.#readPublicFile(path);
  }

  /** Trusted desktop review capture. Decode and bind the same exact durable bytes.
   * Awaiting-approval records have no receipt reconciliation or approval authority. */
  openReviewSnapshot(changeId: string) {
    const bytes = readFileSync(this.#path(changeId));
    const change = this.#public(this.#decodeFile(bytes.toString('utf8')));
    if (change.status !== 'awaitingApproval' || change.approval !== null)
      throw new ProjectError('CHANGESET_NOT_AWAITING_APPROVAL', '提案当前不处于待审批状态。');
    return { change, revision: reviewRevision(bytes) };
  }

  verifyReviewSnapshot(changeId: string, revision: ReviewRevision, signal?: AbortSignal) {
    return verifyReviewRevision(this.#path(changeId), revision, signal);
  }

  readFile(input: ChangeFileReadInput): ChangeFilePage {
    return this.#readReviewFile(input, 32768);
  }

  /** Trusted review host only; never accepts public offset/limit arguments. */
  readCompleteReviewFile(input: Omit<ChangeFileReadInput, 'offset' | 'limit'>): ChangeFilePage {
    const prepared = this.readCompleteReviewBytes(input);
    let maximum = 32 * 1024 * 1024;
    let authoring: ChangeFilePage['authoring'];
    if (prepared.bytes && prepared.bytes.length > maximum && /^models\/.+\.model\.json$/u.test(input.path) && prepared.bytes.length <= MODEL_SOURCE_SAFETY_BYTES) {
      const model = parseModelRecipe(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(prepared.bytes));
      if (model.schemaVersion === '1.2.0') { maximum = MODEL_SOURCE_SAFETY_BYTES; authoring = 'model-source/1.2.0'; }
    }
    const page = this.#readReviewFile({ ...input, offset: 0, limit: maximum }, maximum, prepared);
    return authoring ? { ...page, authoring } : page;
  }

  /** Trusted host evidence port. Exact proposal bytes, never current-file substitution. */
  readCompleteReviewBytes(input: Omit<ChangeFileReadInput, 'offset' | 'limit'>) {
    if (!['before', 'after'].includes(input.side))
      throw new ProjectError(
        'CHANGESET_ARGUMENT_INVALID',
        'Invalid file review page.',
      );
    const change = this.#load(input.id);
    if (change.proposalHash !== input.proposalHash)
      throw new ProjectError(
        'CHANGESET_REVIEW_STALE',
        'Read the exact current proposalHash before reviewing.',
      );
    const diff = change.files.find((file) => file.path === input.path);
    if (!diff)
      throw new ProjectError(
        'CHANGESET_REVIEW_FILE_NOT_FOUND',
        'Path is not part of this proposal.',
      );
    const hash = input.side === 'before' ? diff.beforeHash : diff.afterHash;
    const identity = {
      id: change.id,
      proposalHash: change.proposalHash,
      path: diff.path,
      side: input.side,
      fileHash: hash,
    };
    if (hash === null)
      return {
        ...identity,
        bytes: null,
      };
    if (!/^[a-f0-9]{64}$/u.test(hash))
      throw new ProjectError(
        'CHANGESET_REVIEW_HASH_INVALID',
        'Invalid review content hash.',
      );
    const cache = join(this.#changesRoot, 'review-content', hash);
    let bytes: Buffer | undefined;
    let text = input.side === 'before' ? diff.beforeText : diff.afterText;
    if (text === null && diff.path.startsWith('.aigame/trash/')) {
      const source = change.files.find(file => file.beforeHash === hash && file.beforeText !== null);
      text = source?.beforeText ?? null;
    }
    if (text !== null) bytes = Buffer.from(text);
    else
      bytes = (
        input.side === 'before' ? change.originalFiles : change.approvedFiles
      )?.find((file) => file.path === diff.path)?.content;
    if (!bytes && existsSync(cache)) bytes = readFileSync(cache);
    if (!bytes) {
      if (workspaceFingerprint(this.#root) !== change.baseFingerprint)
        throw new ProjectError(
          'CHANGESET_REVIEW_BASE_CHANGED',
          'Original preview bytes are unavailable and the project changed. Create a fresh proposal; current files cannot substitute historical review evidence.',
        );
      const materialized = this.#materialize(change.id, change.operations, undefined, change.reviewProtocol, change.capacity);
      const hashes = (files: StudioFileDiff[]) =>
        files.map(({ path, beforeHash, afterHash }) => ({
          path,
          beforeHash,
          afterHash,
        }));
      if (
        workspaceFingerprint(this.#root) !== change.baseFingerprint ||
        contentHash(hashes(materialized.diffs)) !==
          contentHash(hashes(change.files))
      )
        throw new ProjectError(
          'CHANGESET_REVIEW_BASE_CHANGED',
          'Reconstructed preview differs from the exact proposal.',
        );
      // Disposable hash-addressed evidence. It grants no approval and never changes IR.
      mkdirSync(dirname(cache), { recursive: true });
      for (const file of [
        ...materialized.originalFiles,
        ...materialized.files,
      ]) {
        const target = join(dirname(cache), sha256(file.content));
        if (!existsSync(target)) {
          const temporary = `${target}.${randomUUID()}.tmp`;
          try {
            writeFileSync(temporary, file.content);
            renameSync(temporary, target);
          } finally {
            rmSync(temporary, { force: true });
          }
        }
      }
      bytes = readFileSync(cache);
    }
    if (sha256(bytes) !== hash)
      throw new ProjectError(
        'CHANGESET_REVIEW_HASH_MISMATCH',
        'Review bytes do not match the proposal.',
      );
    return { ...identity, bytes };
  }

  #readReviewFile(input: ChangeFileReadInput, maximum: number, prepared?: ReturnType<StudioChangeSetService['readCompleteReviewBytes']>): ChangeFilePage {
    const offset = input.offset ?? 0, limit = input.limit ?? 16384;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > maximum)
      throw new ProjectError('CHANGESET_ARGUMENT_INVALID', 'Invalid file review page.');
    const { bytes, ...file } = prepared ?? this.readCompleteReviewBytes(input);
    const identity = { ...file, offset, offsetUnit: 'utf16' as const };
    if (bytes === null)
      return { ...identity, exists: false, total: 0, nextOffset: null, text: null };
    let content: string;
    try {
      if (bytes.includes(0)) throw new Error('binary');
      content = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
    } catch {
      throw new ProjectError(
        'CHANGESET_REVIEW_BINARY',
        'File is not UTF-8 text; use its structured asset observation.',
      );
    }
    const end = Math.min(content.length, offset + limit);
    return {
      ...identity,
      exists: true,
      total: content.length,
      nextOffset: end < content.length ? end : null,
      text: content.slice(offset, end),
    };
  }

  approve(changeId: string, selectedOperationIds?: string[]): StudioChangeSet {
    return this.#approve(changeId, selectedOperationIds);
  }

  /** Worker-only recomputation, without an approval grant or durable state change. */
  prepareAnimationApproval(
    changeId: string,
    expectedProposalHash: string,
    selectedOperationIds?: string[],
  ): PreparedAnimationApproval {
    return this.#prepareApproval(changeId, expectedProposalHash, selectedOperationIds, true);
  }

  /** Worker-only ordinary preparation. Approval authority stays in the host. */
  prepareOrdinaryApproval(
    changeId: string,
    expectedProposalHash: string,
    selectedOperationIds?: string[],
  ): PreparedChangeSetApproval {
    return this.#prepareApproval(changeId, expectedProposalHash, selectedOperationIds, false);
  }

  #prepareApproval(
    changeId: string,
    expectedProposalHash: string,
    selectedOperationIds: string[] | undefined,
    animation: boolean,
  ): PreparedChangeSetApproval {
    const change = this.#load(changeId);
    // Preserve the ordinary synchronous approval port's status error. The
    // animation preparation port retains its existing preview-change error.
    if (!animation && change.status !== 'awaitingApproval') {
      throw new ProjectError(
        'CHANGESET_NOT_AWAITING_APPROVAL',
        `ChangeSet 当前状态为 ${change.status}。`,
      );
    }
    if (
      change.status !== 'awaitingApproval' ||
      change.proposalHash !== expectedProposalHash
    )
      throw new ProjectError(
        'CHANGESET_PREVIEW_CHANGED',
        '审批准备的提案已变化。',
      );
    this.#assertBase(change);
    const selected = selectedOperationIds ?? change.operations.map((o) => o.id),
      ids = new Set(selected);
    if (
      !selected.length ||
      ids.size !== selected.length ||
      selected.some((id) => !change.operations.some((o) => o.id === id))
    )
      throw new ProjectError(
        'CHANGESET_SELECTION_INVALID',
        '审批操作列表无效。',
      );
    const operations = change.operations.filter((o) => ids.has(o.id));
    if (animation && !isAnimationBackgroundProposal({ operations }))
      throw new ProjectError(
        'CHANGESET_ARGUMENT_INVALID',
        '非动画后台审批计算。',
      );
    if (!animation && isAnimationBackgroundProposal(change))
      throw new ProjectError('CHANGESET_ARGUMENT_INVALID', '动画提案应使用动画审批准备。');
    return {
      changeId,
      proposalHash: change.proposalHash,
      baseFingerprint: change.baseFingerprint,
      selectedOperationIds: operations.map((o) => o.id),
      materialized: this.#materialize(change.id, operations, undefined, change.reviewProtocol, change.capacity),
    };
  }

  async approveAsync(
    changeId: string,
    selectedOperationIds?: string[],
    options: {
      signal?: AbortSignal;
      expectedReviewRevision?: ReviewRevision;
      /** A scoped host may impose additional checks after background preparation. */
      validateBeforeCommit?: () => void;
    } = {},
  ): Promise<StudioChangeSet> {
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#registry.lifetimeSignal])
      : this.#registry.lifetimeSignal;
    signal.throwIfAborted();
    const change = this.#load(changeId, options.expectedReviewRevision);
    const prepared = isAnimationBackgroundProposal(change)
      ? await this.#registry.prepareAnimationApproval(changeId, change.proposalHash, selectedOperationIds, { signal })
      : await this.#registry.prepareChangeSetApproval(changeId, change.proposalHash, selectedOperationIds, { signal });
    signal.throwIfAborted();
    options.validateBeforeCommit?.();
    return this.#approve(changeId, selectedOperationIds, undefined, prepared, options.expectedReviewRevision);
  }

  /** Called only by the MCP execution transport after Codex has admitted the tool call. */
  validateToolReview(changeId: string, validate: () => void): void {
    const change = this.read(changeId);
    try { validate(); } catch (error) {
      this.#auditApplyValidation(change, error);
      throw error;
    }
  }

  /** Called only by the MCP execution transport after Codex has admitted the tool call. */
  applyFromCodexToolCall(
    changeId: string,
    expectedProposalHash: string,
  ): StudioChangeSet {
    const change = this.read(changeId);
    try {
      if (change.proposalHash !== expectedProposalHash)
        throw new ProjectError(
          'CHANGESET_PROPOSAL_CHANGED',
          '提案已变化，请重新读取预览。',
        );
      if (change.status === 'awaitingApproval')
        this.#approve(changeId, undefined, {
          kind: 'codex',
          grantId: 'codex-tool-call:' + randomUUID(),
          proposalHash: expectedProposalHash,
        });
    } catch (error) {
      this.#auditApplyValidation(change, error);
      throw error;
    }
    return this.apply(changeId);
  }

  approveByGoalPolicy(
    changeId: string,
    expectedProposalHash: string,
  ): StudioChangeSet {
    const change = this.read(changeId);
    const grantId = this.#authorizeGoalChange?.(change);
    if (!grantId || change.proposalHash !== expectedProposalHash)
      throw new ProjectError(
        'CHANGESET_POLICY_NOT_AUTHORIZED',
        '当前 Goal 授权不覆盖此变更。',
      );
    return this.#approve(changeId, undefined, {
      kind: 'goal-policy',
      grantId,
      proposalHash: expectedProposalHash,
    });
  }

  approveByProjectPolicy(
    changeId: string,
    expectedProposalHash: string,
  ): StudioChangeSet {
    const change = this.read(changeId);
    const grantId = this.#authorizeProjectChange?.(change);
    if (!grantId || change.proposalHash !== expectedProposalHash)
      throw new ProjectError(
        'CHANGESET_POLICY_NOT_AUTHORIZED',
        '当前项目开发授权不覆盖此变更。',
      );
    return this.#approve(changeId, undefined, {
      kind: 'project-policy',
      grantId,
      proposalHash: expectedProposalHash,
    });
  }

  approveByDelegatedReview(
    changeId: string,
    expectedProposalHash: string,
  ): StudioChangeSet {
    const change = this.read(changeId);
    const grantId = this.#authorizeDelegatedReview?.(change);
    if (!grantId || change.proposalHash !== expectedProposalHash)
      throw new ProjectError(
        'CHANGESET_REVIEW_NOT_DELEGATED',
        '当前主机没有针对此提案的用户委托审阅授权。',
      );
    return this.#approve(changeId, undefined, {
      kind: 'delegated-review',
      grantId,
      proposalHash: expectedProposalHash,
    });
  }

  #approve(
    changeId: string,
    selectedOperationIds?: string[],
    authority?: NonNullable<StudioChangeSet['approval']>['authority'],
    prepared?: PreparedChangeSetApproval,
    expectedReviewRevision?: ReviewRevision,
  ): StudioChangeSet {
    const change = this.#load(changeId, expectedReviewRevision);
    if (change.status !== 'awaitingApproval') {
      throw new ProjectError(
        'CHANGESET_NOT_AWAITING_APPROVAL',
        `ChangeSet 当前状态为 ${change.status}。`,
      );
    }
    this.#assertBase(change);
    const selected =
      selectedOperationIds ?? change.operations.map(({ id }) => id);
    const selectedSet = new Set(selected);
    if (
      selected.length === 0 ||
      selectedSet.size !== selected.length ||
      selected.some(
        (id) => !change.operations.some((operation) => operation.id === id),
      )
    ) {
      throw new ProjectError(
        'CHANGESET_SELECTION_INVALID',
        '审批操作列表为空、重复或包含未知操作。',
      );
    }
    const operations = change.operations.filter((operation) =>
      selectedSet.has(operation.id),
    );
    if (
      prepared &&
      (prepared.changeId !== changeId ||
        prepared.proposalHash !== change.proposalHash ||
        prepared.baseFingerprint !== change.baseFingerprint ||
        contentHash(prepared.selectedOperationIds) !==
          contentHash(operations.map((o) => o.id)))
    )
      throw new ProjectError(
        'CHANGESET_PREVIEW_CHANGED',
        '后台审批结果不属于当前提案或所选操作。',
      );
    const materialized =
      prepared?.materialized ?? this.#materialize(change.id, operations, undefined, change.reviewProtocol, change.capacity);
    verifyAnimationCandidateInputs(this.#root, operations);
    if (selectedSet.size < change.operations.length && materialized.diffs.some(file =>
      file.path.startsWith('.aigame/trash/') && !change.files.some(reviewed =>
        reviewed.path === file.path && reviewed.afterHash === file.afterHash)))
      throw new ProjectError('CHANGESET_PREVIEW_CHANGED', '所选操作的回收副本与已审阅内容不同，请重新生成提案。');
    if (
      selectedSet.size === change.operations.length &&
      contentHash(materialized.diffs) !== contentHash(change.files)
    ) {
      throw new ProjectError(
        'CHANGESET_PREVIEW_CHANGED',
        '审批重新计算的文件与已审阅预览不同，请重新生成并审阅提案。',
      );
    }
    const approvalPayload = {
      ...(change.reviewProtocol ? { reviewProtocol: change.reviewProtocol } : {}),
      ...(change.capacity ? { capacity: change.capacity } : {}),
      ...(authority ? { authority } : {}),
      changeId,
      baseFingerprint: change.baseFingerprint,
      operations,
      files: materialized.diffs.map(({ path, beforeHash, afterHash }) => ({
        path,
        beforeHash,
        afterHash,
      })),
    };
    change.selectedOperationIds = operations.map(({ id }) => id);
    change.files = materialized.diffs;
    change.approvedFiles = materialized.files;
    change.originalFiles = materialized.originalFiles;
    change.approval = {
      ...(authority ? { authority } : {}),
      contentHash: contentHash(approvalPayload),
      approvedAt: new Date().toISOString(),
    };
    change.status = 'approved';
    change.error = null;
    if (expectedReviewRevision) assertReviewRevision(readFileSync(this.#path(changeId)), expectedReviewRevision);
    this.#save(change);
    this.#audit(
      authority ? 'changeset.policy-approve' : 'changeset.approve',
      change,
      'ok',
    );
    return this.#public(change);
  }

  reject(
    changeId: string,
    feedback?: { proposalHash: string; reason: string },
  ): StudioChangeSet {
    const change = this.#load(changeId);
    if (change.status !== 'awaitingApproval') {
      throw new ProjectError(
        'CHANGESET_NOT_REVIEWABLE',
        'ChangeSet 已不能拒绝。',
      );
    }
    // Validate before changing the decision, then persist both in one record.
    if (feedback)
      change.rejectionFeedback = this.#reviewFeedback(change, feedback);
    change.status = 'rejected';
    this.#save(change);
    this.#audit('changeset.reject', change, 'rejected');
    if (feedback)
      this.#audit('changeset.rejection-feedback', change, 'rejected');
    return this.#public(change);
  }

  /** Record a reviewer's reason after rejection, including legacy rejections.
   * This is a reviewer service API, deliberately not an agent-writable MCP tool.
   */
  recordRejectionFeedback(
    changeId: string,
    input: { proposalHash: string; reason: string },
  ): StudioChangeSet {
    const change = this.#load(changeId);
    if (change.status !== 'rejected') {
      throw new ProjectError(
        'CHANGESET_NOT_REJECTED',
        '只能为已拒绝的提案记录审核反馈。',
      );
    }
    const feedback = this.#reviewFeedback(change, input);
    if (change.rejectionFeedback) {
      if (change.rejectionFeedback.id === feedback.id)
        return this.#public(change);
      throw new ProjectError(
        'CHANGESET_FEEDBACK_IMMUTABLE',
        '已记录的审核反馈不能被覆盖；请提交新的修订提案。',
      );
    }
    change.rejectionFeedback = feedback;
    this.#save(change);
    this.#audit('changeset.rejection-feedback', change, 'rejected');
    return this.#public(change);
  }

  #reviewFeedback(
    change: StoredChangeSet,
    input: { proposalHash: string; reason: string },
  ): NonNullable<StudioChangeSet['rejectionFeedback']> {
    if (input?.proposalHash !== change.proposalHash) {
      throw new ProjectError(
        'CHANGESET_REVIEW_STALE',
        '审核反馈与提案版本不匹配。',
      );
    }
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (
      !reason ||
      reason.length > 4096 ||
      Array.from(reason).some((character) => {
        const code = character.charCodeAt(0);
        return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
      })
    ) {
      throw new ProjectError(
        'CHANGESET_FEEDBACK_INVALID',
        '审核原因需要 1–4096 个字符，且不能包含控制字符。',
      );
    }
    return {
      schemaVersion: '1.0.0',
      id: `review-feedback:${contentHash({ changeId: change.id, proposalHash: change.proposalHash, reason })}`,
      proposalHash: change.proposalHash,
      reason,
      recordedAt: new Date().toISOString(),
    };
  }

  apply(changeId: string): StudioChangeSet {
    const change = this.#load(changeId);
    let operations: StudioChangeOperation[];
    try {
      if (
        change.status !== 'approved' ||
        !change.approval ||
        !change.approvedFiles
      ) {
        throw new ProjectError(
          'CHANGESET_APPROVAL_REQUIRED',
          '需要有效的人工审批或开发策略授权。',
        );
      }
      this.#assertBase(change);
      if (
        change.approval.authority &&
        (change.approval.authority.proposalHash !== change.proposalHash ||
          (change.approval.authority.kind === 'codex'
            ? change.approval.authority.grantId
            : change.approval.authority.kind === 'delegated-review'
              ? this.#authorizeDelegatedReview?.(this.#public(change))
              : change.approval.authority.kind === 'project-policy'
                ? this.#authorizeProjectChange?.(this.#public(change))
                : this.#authorizeGoalChange?.(this.#public(change))) !==
            change.approval.authority.grantId)
      )
        throw new ProjectError(
          'CHANGESET_POLICY_EXPIRED',
          '开发授权已撤销、版本变化或不再覆盖当前变更。',
        );
      const selected = new Set(change.selectedOperationIds);
      operations = change.operations.filter((operation) =>
        selected.has(operation.id),
      );
      for (const operation of operations.filter(op => op.command === 'project.file.trash')) {
        const prefix = `.aigame/trash/${trashEntryId(change.id, operation.id)}-`;
        if (!change.files.some(file => file.path.startsWith(prefix) && file.beforeHash === null && file.afterHash !== null))
          throw new ProjectError('CHANGESET_PREVIEW_CHANGED', '此旧审批未包含项目回收副本，请重新生成并审阅提案。');
      }
      const approvalHash = contentHash({
        ...(change.reviewProtocol ? { reviewProtocol: change.reviewProtocol } : {}),
      ...(change.capacity ? { capacity: change.capacity } : {}),
        ...(change.approval.authority
          ? { authority: change.approval.authority }
          : {}),
        changeId,
        baseFingerprint: change.baseFingerprint,
        operations,
        files: change.files.map(({ path, beforeHash, afterHash }) => ({
          path,
          beforeHash,
          afterHash,
        })),
      });
      if (approvalHash !== change.approval.contentHash) {
        throw new ProjectError(
          'CHANGESET_APPROVAL_HASH_MISMATCH',
          'ChangeSet 内容已变化，原审批失效。',
        );
      }
      // Durable review metadata can change without changing project source files.
      // Revalidate the exact target as well as the normal project fingerprint.
      if (
        operations.some(
          (operation) =>
            operation.command === 'change.rollback' ||
            operation.command === 'project.model_knowledge.install',
        )
      ) {
        this.#materialize(change.id, operations, undefined, change.reviewProtocol, change.capacity);
      }
    } catch (error) {
      this.#auditApplyValidation(change, error);
      throw error;
    }
    let transactionId: string | null = null;
    try {
      const approved = new Map(
        change.approvedFiles.map((file) => [file.path, file.content]),
      );
      const exactFiles = change.files.map((diff) => {
        const content =
          diff.afterHash === null ? null : approved.get(diff.path);
        if (
          diff.afterHash !== null &&
          (!content || sha256(content) !== diff.afterHash)
        ) {
          throw new ProjectError(
            'CHANGESET_APPROVED_BYTES_INVALID',
            `已审批文件内容缺失或哈希不符：${diff.path}`,
          );
        }
        return { path: diff.path, content: content ?? null };
      });
      // Even a no-op must revalidate its complete baseline under the write lock.
      transactionId = this.#registry.applyApprovedFiles(
        `应用 ChangeSet ${change.id}: ${change.summary}`,
        exactFiles,
        Object.fromEntries(
          change.files.map((file) => [file.path, file.beforeHash]),
        ),
        change.baseFingerprint,
        changeTransactionIdentity(
          change.id,
          change.approval.contentHash,
          'apply',
        ),
        () => verifyAnimationCandidateInputs(this.#root, operations),
      );
      if (transactionId) change.transactionId = transactionId;
      for (const expected of change.files) {
        const path = this.#safeProjectPath(expected.path);
        if (
          expected.afterHash !== null &&
          (!existsSync(path) ||
            sha256(readFileSync(path)) !== expected.afterHash)
        ) {
          throw new ProjectError(
            'CHANGESET_APPLY_DIVERGED',
            `应用结果与已审批内容不一致：${expected.path}`,
          );
        }
        if (expected.afterHash === null && existsSync(path)) {
          throw new ProjectError(
            'CHANGESET_APPLY_DIVERGED',
            `已审批删除未发生：${expected.path}`,
          );
        }
      }
    } catch (error) {
      if (transactionId) {
        try {
          const inverseId = this.#registry.compensateTransaction(
            transactionId,
            changeTransactionIdentity(
              change.id,
              change.approval.contentHash,
              'compensate',
            ),
          );
          change.compensation = {
            status: 'completed',
            transactionId: inverseId,
          };
          change.status = 'rolledBack';
        } catch (compensationError) {
          change.compensation = {
            status: 'conflict',
            error:
              compensationError instanceof Error
                ? compensationError.message
                : String(compensationError),
          };
          change.status = 'failed';
        }
        change.error = error instanceof Error ? error.message : String(error);
        this.#save(change);
        this.#audit('changeset.apply', change, 'rejected');
      }
      throw error;
    }
    change.status = 'applied';
    change.error = null;
    this.#save(change);
    this.#audit('changeset.apply', change, 'ok');
    return this.#public(change);
  }

  async test(changeId: string): Promise<StudioChangeSet> {
    const change = this.#load(changeId);
    const expectedVersion = sha256(readFileSync(this.#path(changeId)));
    const expectedWorkspace = workspaceFingerprint(this.#root);
    if (change.status !== 'applied' && change.status !== 'failed') {
      throw new ProjectError('CHANGESET_NOT_APPLIED', '请先应用 ChangeSet。');
    }
    try {
      const validation = this.#registry.execute('project.validate').data;
      const replay = (await this.#registry.executeAsync('test.run')).data;
      const validationState = validation as { ok?: boolean } | null;
      const runtimeState = replay as {
        status?: string;
        diagnostics?: Array<{ severity?: string }>;
      } | null;
      if (
        validationState?.ok === false ||
        (runtimeState?.status !== undefined &&
          runtimeState.status !== 'completed') ||
        runtimeState?.diagnostics?.some((item) => item.severity === 'error')
      ) {
        throw new ProjectError(
          'CHANGESET_TEST_FAILED',
          '项目验证或运行测试失败，请检查结构化诊断。',
          { validation, replay },
        );
      }
      change.testResult = {
        ok: true,
        testedAt: new Date().toISOString(),
        diagnostics: { validation, replay },
      };
      change.status = 'tested';
      change.error = null;
    } catch (error) {
      change.testResult = {
        ok: false,
        testedAt: new Date().toISOString(),
        diagnostics: error instanceof ProjectError ? error.details : null,
      };
      change.status = 'failed';
      change.error = error instanceof Error ? error.message : String(error);
    }
    this.#registry.withTransactionReceipts(
      this.#receiptIdentities(change),
      (receipts) => {
        if (
          sha256(readFileSync(this.#path(changeId))) !== expectedVersion ||
          workspaceFingerprint(this.#root) !== expectedWorkspace
        ) {
          throw new ProjectError(
            'CHANGESET_TEST_STALE',
            '测试期间项目或 ChangeSet 已改变，旧测试结果已丢弃。',
          );
        }
        this.#applyReceipts(change, receipts);
        this.#persist(change);
        this.#audit(
          'changeset.test',
          change,
          change.testResult?.ok ? 'ok' : 'rejected',
        );
      },
    );
    return this.#public(change);
  }

  rollback(changeId: string): StudioChangeSet {
    const change = this.#load(changeId);
    const restoreFiles = this.#rollbackFiles(change);
    this.#registry.applyApprovedFiles(
      `回滚 ChangeSet ${change.id}: ${change.summary}`,
      restoreFiles,
      Object.fromEntries(
        change.files.map((file) => [file.path, file.afterHash]),
      ),
      undefined,
      changeTransactionIdentity(
        change.id,
        change.approval!.contentHash,
        'rollback',
      ),
    );
    for (const expected of change.files) {
      const path = this.#safeProjectPath(expected.path);
      const restoredHash = existsSync(path) ? sha256(readFileSync(path)) : null;
      if (restoredHash !== expected.beforeHash) {
        throw new ProjectError(
          'CHANGESET_ROLLBACK_DIVERGED',
          `ChangeSet 拥有的文件未精确恢复：${expected.path}`,
        );
      }
    }
    change.status = 'rolledBack';
    change.error = null;
    this.#save(change);
    this.#audit('changeset.rollback', change, 'rolledBack');
    return this.#public(change);
  }

  #rollbackFiles(
    change: StoredChangeSet,
  ): Array<{ path: string; content: Buffer | null }> {
    if (!['applied', 'tested', 'failed'].includes(change.status)) {
      throw new ProjectError(
        'CHANGESET_NOT_ROLLBACKABLE',
        'ChangeSet 当前不能回滚。',
      );
    }
    if (!change.originalFiles || !change.approvedFiles) {
      throw new ProjectError(
        'CHANGESET_ROLLBACK_BYTES_MISSING',
        '旧版 ChangeSet 缺少逐文件回滚字节，已拒绝不安全的全局 Undo。',
      );
    }
    for (const expected of change.files) {
      const path = this.#safeProjectPath(expected.path);
      const exists = existsSync(path);
      const currentHash = exists ? sha256(readFileSync(path)) : null;
      if (currentHash !== expected.afterHash) {
        throw new ProjectError(
          'CHANGESET_ROLLBACK_CONFLICT',
          `文件在 ChangeSet 应用后被再次修改，已拒绝覆盖：${expected.path}`,
          {
            path: expected.path,
            expectedHash: expected.afterHash,
            currentHash,
          },
        );
      }
    }
    const originals = new Map(
      change.originalFiles.map((file) => [file.path, file.content]),
    );
    return change.files.map((diff) => {
      const content =
        diff.beforeHash === null ? null : originals.get(diff.path);
      if (
        diff.beforeHash !== null &&
        (!content || sha256(content) !== diff.beforeHash)
      ) {
        throw new ProjectError(
          'CHANGESET_ROLLBACK_BYTES_INVALID',
          `ChangeSet 原始字节缺失或哈希不符：${diff.path}`,
        );
      }
      return { path: diff.path, content: content ?? null };
    });
  }

  #materialize(
    changeId: string,
    operations: StudioChangeOperation[],
    sourceRevision?: { fingerprint?: string },
    reviewProtocol?: ChangeSetProposalInput['reviewProtocol'],
    capacity?: ChangeSetProposalInput['capacity'],
  ): {
    diffs: StudioFileDiff[];
    files: FileBytes[];
    originalFiles: FileBytes[];
  } {
    changeSetCapacity(capacity);
    if (reviewProtocol !== undefined && reviewProtocol !== 'changeset-review/2')
      throw new ProjectError('CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED', 'Unsupported stored ChangeSet review protocol.');
    if (
      operations.some((operation) => operation.command === 'change.rollback')
    ) {
      if (operations.length !== 1)
        throw new ProjectError(
          'CHANGESET_ROLLBACK_MIXED',
          '反向事务不能混合其他操作。',
        );
      const input = operations[0].input;
      const target = this.#load(String(input.id));
      if (target.proposalHash !== input.expectedProposalHash) {
        throw new ProjectError(
          'CHANGESET_ROLLBACK_STALE',
          '撤销目标提案哈希已变化。',
        );
      }
      const restored = this.#rollbackFiles(target);
      return {
        diffs: target.files.map((file) => ({
          path: file.path,
          beforeHash: file.afterHash,
          afterHash: file.beforeHash,
          beforeText: file.afterText,
          afterText: file.beforeText,
        })),
        files: restored.flatMap((file) =>
          file.content === null
            ? []
            : [{ path: file.path, content: file.content }],
        ),
        originalFiles: target.files.flatMap((file) =>
          file.afterHash === null
            ? []
            : [
                {
                  path: file.path,
                  content: readFileSync(this.#safeProjectPath(file.path)),
                },
              ],
        ),
      };
    }
    const temporary = this.#previewDirectory
      ? mkdtempSync(join(this.#previewDirectory, 'aigame-changeset-'))
      : createScratch('preview', 'aigame-changeset-');
    const project = join(temporary, 'project');
    let previewRegistry: StudioCommandRegistry | undefined;
    try {
      const captured = captureChangeSetAssetSource(this.#root, project, assetHistoryUpgradeBase(operations));
      captureAnimationCandidateInputs(this.#root, project, operations);
      if (sourceRevision) sourceRevision.fingerprint = captured.fingerprint;
      const registry = this.#registry.createPreviewRegistry(project);
      previewRegistry = registry;
      // Metadata stays outside the source snapshot. Only preserve entries
      // actually produced by the semantic trash command in this fresh scratch.
      const trash = new Map<string, { scratch: string; sourcePath: string }>();
      for (const operation of operations) {
        const result = registry.execute(operation.command, operation.input);
        if (operation.command === 'project.file.trash') {
          const { sourcePath, trashPath } = result.data as { sourcePath: string; trashPath: string };
          const path = projectTrashPath(sourcePath, trashEntryId(changeId, operation.id));
          trash.set(path, { scratch: join(project, trashPath), sourcePath });
        }
      }
      const candidate = captureChangeSetAssetSource(project);
      const paths = [...new Set([...captured.hashes.keys(), ...candidate.hashes.keys()])].sort();
      const changedPaths = paths.filter(path => captured.hashes.get(path) !== candidate.hashes.get(path));
      assertChangeSetSnapshotFileBudget(changedPaths, captured.resourcePaths, candidate.resourcePaths, capacity);
      const before = captured.readSelected(changedPaths);
      const after = candidate.readSelected(changedPaths);
      let recoveryBytes = 0;
      for (const [path, entry] of trash) {
        recoveryBytes += statSync(entry.scratch).size;
        if (recoveryBytes > AUTHORING_DATA_SNAPSHOT_BUDGET.bytes)
          throw new ProjectError('CHANGESET_SELECTED_BYTE_BUDGET_EXCEEDED', '本次回收副本超过可审阅的文件总量。');
        after.set(path, readFileSync(entry.scratch));
      }
      const diffs = [...changedPaths, ...trash.keys()].map((path) => {
        const oldBytes = before.get(path);
        const newBytes = after.get(path);
        return {
          path,
          beforeHash: oldBytes ? sha256(oldBytes) : null,
          afterHash: newBytes ? sha256(newBytes) : null,
          beforeText: textOrNull(oldBytes),
          // The deletion already displays these exact bytes. Large and binary
          // review can still retrieve either side by its own path and hash.
          afterText: newBytes && before.get(trash.get(path)?.sourcePath ?? '')?.equals(newBytes)
            ? null : textOrNull(newBytes),
        };
      });
      if (reviewProtocol !== 'changeset-review/2') assertChangeSetDiffBudget(diffs);
      return {
        diffs,
        files: diffs.flatMap((diff) => {
          const content = after.get(diff.path);
          return content ? [{ path: diff.path, content }] : [];
        }),
        originalFiles: diffs.flatMap((diff) => {
          const content = before.get(diff.path);
          return content ? [{ path: diff.path, content }] : [];
        }),
      };
    } finally {
      previewRegistry?.dispose();
      removePreviewScratch(temporary);
    }
  }

  #assertBase(change: StoredChangeSet): void {
    const current = change.operations.length === 1 && change.operations[0].command === 'change.rollback'
      ? workspaceFingerprint(this.#root)
      : fingerprintChangeSetSource(this.#root, assetHistoryUpgradeBase(change.operations));
    if (current !== change.baseFingerprint) {
      throw new ProjectError(
        'CHANGESET_BASE_CHANGED',
        '项目在规划后发生变化，请让 Codex 重新生成 ChangeSet。',
      );
    }
  }

  #safeProjectPath(relativePath: string): string {
    if (
      !relativePath ||
      isAbsolute(relativePath) ||
      relativePath.split('/').includes('..')
    ) {
      throw new ProjectError(
        'CHANGESET_PATH_INVALID',
        `非法项目路径：${relativePath}`,
      );
    }
    const target = resolve(this.#root, relativePath);
    const inside = relative(this.#root, target);
    if (inside.startsWith('..') || isAbsolute(inside)) {
      throw new ProjectError(
        'CHANGESET_PATH_ESCAPE',
        `路径逃逸：${relativePath}`,
      );
    }
    if (relativePath.startsWith('.aigame/trash/')) assertWorkspaceFilePaths(this.#root, [relativePath]);
    return target;
  }

  #path(changeId: string): string {
    if (!/^changeset:[0-9a-f-]+$/u.test(changeId)) {
      throw new ProjectError('CHANGESET_ID_INVALID', 'ChangeSet ID 无效。');
    }
    return join(this.#changesRoot, `${changeId.replace(':', '_')}.json`);
  }

  #load(changeId: string, expectedReviewRevision?: ReviewRevision): StoredChangeSet {
    const path = this.#path(changeId);
    if (!existsSync(path)) {
      throw new ProjectError(
        'CHANGESET_NOT_FOUND',
        `ChangeSet 不存在：${changeId}`,
      );
    }
    if (!expectedReviewRevision) return this.#readFile(path);
    const bytes = readFileSync(path);
    assertReviewRevision(bytes, expectedReviewRevision);
    return this.#decodeFile(bytes.toString('utf8'));
  }

  /** Read and hash actual durable bytes on every call. Only bounded public JSON
   * is reusable; private bodies stay cold and receipt recovery is always fresh. */
  #readPublicFile(path: string, expectedId?: string): StudioChangeSet {
    try {
      const bytes = readFileSync(path);
      const revision = sha256(bytes);
      let visible = this.#publicProjections.get(path, revision);
      let json: string | undefined;
      if (!visible) {
        json = bytes.toString('utf8');
        const { approvedFiles, originalFiles, ...parsed } =
          JSON.parse(json) as StoredChangeSet;
        // Preserve the existing decoder's errors and legacy shapes. Such
        // records never enter the canonical public projection cache.
        const hasCanonicalBodies = (files: unknown): boolean =>
          files == null ||
          (Array.isArray(files) && files.every((file) =>
            file !== null && typeof file === 'object' &&
            typeof file.content === 'string'));
        if (!hasCanonicalBodies(approvedFiles) || !hasCanonicalBodies(originalFiles)) {
          if (expectedId !== undefined && parsed.id !== expectedId)
            throw new ProjectError('CHANGESET_ID_INVALID', '提案记录与请求 ID 不一致。');
          return this.#public(this.#decodeFile(json));
        }
        validateCapacityIdentity(parsed);
        visible = parsed;
        this.#publicProjections.set(path, revision, visible);
      }
      if (expectedId !== undefined && visible.id !== expectedId)
        throw new ProjectError('CHANGESET_ID_INVALID', '提案记录与请求 ID 不一致。');
      if (!visible.approval || !['approved', 'applied', 'tested', 'failed'].includes(visible.status))
        return visible;
      const current = visible;
      return this.#registry.withTransactionReceipts(
        this.#receiptIdentities(current),
        (receipts) => {
          if (this.#applyReceipts(current, receipts)) {
            this.#publicProjections.delete(path);
            return this.#public(this.#decodeFile(json ?? bytes.toString('utf8')));
          }
          return current;
        },
      );
    } catch (error) {
      this.#publicProjections.delete(path);
      throw error;
    }
  }

  #readFile(path: string): StoredChangeSet {
    return this.#decodeFile(readFileSync(path, 'utf8'));
  }

  #decodeFile(json: string): StoredChangeSet {
    const serialized = JSON.parse(json) as Omit<
      StoredChangeSet,
      'approvedFiles' | 'originalFiles'
    > & {
      approvedFiles: Array<{ path: string; content: string }> | null;
      originalFiles?: Array<{ path: string; content: string }> | null;
    };
    validateCapacityIdentity(serialized);
    return this.#reconcile({
      ...serialized,
      approvedFiles:
        serialized.approvedFiles?.map((file) => ({
          path: file.path,
          content: Buffer.from(file.content, 'base64'),
        })) ?? null,
      originalFiles:
        serialized.originalFiles?.map((file) => ({
          path: file.path,
          content: Buffer.from(file.content, 'base64'),
        })) ?? null,
    });
  }

  #receiptIdentities(change: StudioChangeSet) {
    return change.approval
      ? (['apply', 'rollback', 'compensate'] as const).map((purpose) =>
          changeTransactionIdentity(
            change.id,
            change.approval!.contentHash,
            purpose,
          ),
        )
      : [];
  }

  #reconcile(change: StoredChangeSet): StoredChangeSet {
    if (
      !change.approval ||
      !['approved', 'applied', 'tested', 'failed'].includes(change.status)
    )
      return change;
    return this.#registry.withTransactionReceipts(
      this.#receiptIdentities(change),
      (receipts) => {
        if (this.#applyReceipts(change, receipts)) {
          this.#persist(change);
          this.#audit(
            'changeset.recover',
            change,
            change.status === 'rolledBack' ? 'rolledBack' : 'ok',
          );
        }
        return change;
      },
    );
  }

  #applyReceipts(
    change: StudioChangeSet,
    [applied, rollback, compensation]: Array<TransactionReceipt | null>,
  ): boolean {
    const verify = (receipt: TransactionReceipt, inverse: boolean) => {
      if (
        receipt.files.length !== change.files.length ||
        change.files.some(
          (file) =>
            !receipt.files.some(
              (written) =>
                written.path === file.path &&
                written.beforeHash ===
                  (inverse ? file.afterHash : file.beforeHash) &&
                written.afterHash ===
                  (inverse ? file.beforeHash : file.afterHash),
            ),
        )
      )
        throw new ProjectError(
          'CHANGESET_RECEIPT_MISMATCH',
          '事务回执与审批文件集合不一致。',
        );
    };
    if (applied) verify(applied, false);
    const inverse = rollback ?? compensation;
    if (inverse) {
      verify(inverse, true);
      change.status = 'rolledBack';
      change.error = null;
      if (compensation)
        change.compensation = {
          status: 'completed',
          transactionId: compensation.identity.id,
        };
    } else if (applied && change.status === 'approved') {
      change.status = 'applied';
      change.error = null;
    } else return false;
    if (applied) change.transactionId = applied.identity.id;
    return true;
  }

  #save(change: StoredChangeSet): void {
    this.#registry.withTransactionReceipts(
      this.#receiptIdentities(change),
      (receipts) => {
        this.#applyReceipts(change, receipts);
        this.#persist(change);
      },
    );
  }

  #persist(change: StoredChangeSet): void {
    const path = this.#path(change.id);
    mkdirSync(dirname(path), { recursive: true });
    const serialized = {
      ...change,
      approvedFiles:
        change.approvedFiles?.map((file) => ({
          path: file.path,
          content: file.content.toString('base64'),
        })) ?? null,
      originalFiles:
        change.originalFiles?.map((file) => ({
          path: file.path,
          content: file.content.toString('base64'),
        })) ?? null,
    };
    const temporary = `${path}.${randomUUID()}.tmp`;
    writeFileSync(
      temporary,
      `${JSON.stringify(serialized, null, 2)}\n`,
      'utf8',
    );
    // Replace in one rename. Moving the old file aside first creates an
    // ENOENT window for the Studio/broker readers running in other processes.
    // A failed replacement leaves the previous canonical record untouched.
    try {
      renameSync(temporary, path);
      this.#publicProjections.delete(path);
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  }

  #public(change: StoredChangeSet): StudioChangeSet {
    const {
      approvedFiles: _approvedFiles,
      originalFiles: _originalFiles,
      ...visible
    } = change;
    return structuredClone(visible);
  }

  /** A rejected preflight is distinct from a transaction failure or rollback.
   * Only fixed domain codes are persisted; never echo submitted payloads or errors.
   * The transport delegates to apply outside its catch, avoiding double auditing. */
  #auditApplyValidation(change: StudioChangeSet, error: unknown): void {
    if (error instanceof ProjectError && APPLY_VALIDATION_CODES.has(error.code))
      this.#audit('changeset.apply-validation', change, 'rejected', error.code);
  }

  #audit(
    action: string,
    change: StudioChangeSet,
    status: 'ok' | 'rejected' | 'rolledBack',
    errorCode?: string,
  ): void {
    mkdirSync(dirname(this.#auditPath), { recursive: true });
    appendFileSync(
      this.#auditPath,
      `${JSON.stringify({
        timestamp: new Date().toISOString(),
        action,
        status,
        ...(errorCode ? { errorCode } : {}),
        changeId: change.id,
        proposalHash: change.proposalHash,
        approvalHash: change.approval?.contentHash ?? null,
        approvalAuthority: change.approval
          ? (change.approval.authority ?? { kind: 'human' })
          : null,
        ...(change.rejectionFeedback
          ? { reviewFeedbackId: change.rejectionFeedback.id }
          : {}),
        selectedOperationIds: change.selectedOperationIds,
      })}\n`,
      'utf8',
    );
  }
}
