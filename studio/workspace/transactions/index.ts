import type { FileState } from '../../contracts/project-transaction.ts';
import { workspaceSyncCostPhase as costPhase } from '../workspace-command-cost.ts';
import { workspaceFingerprint } from '../workspace-fingerprint.ts';
import { resolveWorkspacePath } from '../../compiler/project-path.ts';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname, posix } from 'node:path';
import type { HistoryCommandResults } from '../../contracts/commands/history.ts';
import { ProjectError } from '../../contracts/project.ts';
import { ModelAuthoringService } from '../../model/model-authoring-service.ts';
import { hasModelTransactionFiles } from '../../model/model-transaction-paths.ts';
import { assertModelTransactionPaths, assertWorkspaceFilePaths } from '../../compiler/resource-path.ts';
import { animationMorphRemovalReports } from '../../animation/animation-morph-references.ts';
import { replaceFileAtomically } from '../atomic-rename.ts';
import { withWorkspaceWriteLock } from '../workspace-write-lock.ts';
import {
  readTransactionReceipt,
  transactionReceiptPath,
  type TransactionIdentity,
  type TransactionReceipt,
} from '../workspace-transaction-receipts.ts';
import { WorkspaceHistory } from '../history/index.ts';
import { retireFailedTransactionWrite, writeAtomicJson } from './persistence.ts';
import { hasPendingWorkspaceTransaction, workspaceTransactionJournalPath } from './read-guard.ts';
import type { HistoryEntry, PendingTransaction } from './types.ts';

type ValidateCandidate = (
  path: string,
  source: string,
  candidates: Map<string, Buffer | null>,
) => void;

function changedSourceStates({ before, after }: HistoryEntry): FileState[] {
  const prior = new Map(before.map(state => [state.path, state]));
  // Older or manually supplied transactions may contain unmatched paths or
  // multiple spellings of a target. Preserve their original write order.
  const targets = new Set(after.map(state =>
    posix.normalize(state.path).normalize('NFC').toLowerCase(),
  ));
  if (
    before.length !== after.length || prior.size !== before.length ||
    targets.size !== after.length || after.some(state => !prior.has(state.path))
  ) return after;

  return after.filter(state => {
    const previous = prior.get(state.path)!;
    if (state.content === null || previous.content === null)
      return state.content !== previous.content;
    const encoding = state.encoding ?? 'utf8';
    const previousEncoding = previous.encoding ?? 'utf8';
    if (state.content === previous.content && encoding === previousEncoding) return false;
    if (encoding === 'utf8' && previousEncoding === 'utf8')
      return state.content.toWellFormed() !== previous.content.toWellFormed();
    return !Buffer.from(state.content, encoding).equals(
      Buffer.from(previous.content, previousEncoding),
    );
  });
}

export class WorkspaceTransactions {
  readonly #validateCandidate: ValidateCandidate;
  readonly #root: string;
  readonly #pendingPath: string;
  readonly #history: WorkspaceHistory;
  #writing = false;
  constructor(
    root: string,
    validateCandidate: ValidateCandidate,
    historyPersistence: 'disk' | 'memory' = 'disk',
  ) {
    this.#validateCandidate = validateCandidate;
    this.#root = root;
    this.#pendingPath = workspaceTransactionJournalPath(root);
    this.#assertMetadataPaths();
    this.#history = new WorkspaceHistory(root, historyPersistence === 'disk' ? 'incremental' : historyPersistence);
    this.ensureReadable();
  }
  ensureReadable(): void {
    if (!hasPendingWorkspaceTransaction(this.#root)) return;
    if (this.#writing)
      throw new ProjectError('WORKSPACE_WRITE_BUSY', '项目事务正在写入，请稍后读取。');
    this.write(() => undefined);
  }
  write<T>(action: () => T): T {
    if (this.#writing) {
      // A caller holding the outer lock may catch a failed nested transaction.
      // Its journal must survive until recovery even if the caller tries another write.
      this.ensureReadable();
      return action();
    }
    this.#assertMetadataPaths();
    return costPhase('transaction-owner', () => withWorkspaceWriteLock(this.#root, () => {
      this.#writing = true;
      try {
        this.#assertMetadataPaths();
        costPhase('history-reload', () => this.#history.reload());
        costPhase('pending-recovery', () => this.#recoverPending());
        return costPhase('transaction-action', action);
      } finally {
        this.#writing = false;
      }
    }));
  }
  commit(
    label: string,
    before: FileState[],
    after: FileState[],
    identity?: TransactionIdentity,
  ): string {
    return this.write(() => this.#mutate(label, before, after, identity));
  }
  undo(): HistoryCommandResults['history.undo'] {
    return this.write(() => this.#undo());
  }
  redo(): HistoryCommandResults['history.redo'] {
    return this.write(() => this.#redo());
  }
  historySummary() {
    return this.#history.summary();
  }
  audit() {
    return this.#history.audit();
  }
  #mutate(
    label: string,
    before: FileState[],
    after: FileState[],
    identity?: TransactionIdentity,
  ): string {
    this.#assertSourcePaths([...before, ...after]);
    if (identity) transactionReceiptPath(this.#root, identity.id);
    this.#assertModelStates(before);
    if (!hasModelTransactionFiles(before))
      this.#assertFileStates(before, 'WORKSPACE_BASE_CHANGED');
    costPhase('morph-reference-check', () => this.#assertMorphRemovalReferences(before, after));
    const entry: HistoryEntry = {
      id: identity?.id ?? randomUUID(),
      ...(identity ? { identity } : {}),
      label,
      createdAt: new Date().toISOString(),
      before,
      after,
    };
    this.#applyPrepared({ schemaVersion: '1.0.0', phase: 'prepared', entry });
    costPhase('history-append', () => this.#history.append(entry));
    this.#saveTransactionReceipt(entry);
    costPhase('pending-retire', () => rmSync(this.#pendingPath, { force: true }));
    return entry.id;
  }
  #undo(): HistoryCommandResults['history.undo'] {
    if (this.#history.cursor === 0) {
      throw new ProjectError('WORKSPACE_NOTHING_TO_UNDO', '没有可撤销事务。');
    }
    const entry = this.#history.snapshotEntryAt(this.#history.cursor - 1);
    costPhase('history-conflict-check', () => this.#assertHistoryStates(entry.after));
    this.#travelHistory('undo', entry, this.#history.cursor - 1);
  }
  #redo(): HistoryCommandResults['history.redo'] {
    if (this.#history.cursor >= this.#history.count) {
      throw new ProjectError('WORKSPACE_NOTHING_TO_REDO', '没有可重做事务。');
    }
    const entry = this.#history.snapshotEntryAt(this.#history.cursor);
    costPhase('history-conflict-check', () => this.#assertHistoryStates(entry.before));
    this.#travelHistory('redo', entry, this.#history.cursor + 1);
  }
  #travelHistory(
    operation: 'undo' | 'redo',
    entry: HistoryEntry,
    cursorAfter: number,
  ): void {
    const pending: PendingTransaction = {
      schemaVersion: '1.0.0',
      phase: 'prepared',
      operation,
      cursorBefore: this.#history.cursor,
      cursorAfter,
      entry:
        operation === 'undo'
          ? { ...entry, before: entry.after, after: entry.before }
          : entry,
    };
    this.#assertSourcePaths([...pending.entry.before, ...pending.entry.after]);
    costPhase('morph-reference-check', () => this.#assertMorphRemovalReferences(
      pending.entry.before,
      pending.entry.after,
    ));
    this.#applyPrepared(pending);
    costPhase('history-cursor-save', () => this.#history.moveCursor(cursorAfter));
    costPhase('pending-retire', () => rmSync(this.#pendingPath, { force: true }));
  }
  #applyPrepared(pending: PendingTransaction): void {
    costPhase('pending-prepared', () => this.#writePending(pending));
    try {
      // The complete journal retains read dependencies for conflict checks and recovery.
      costPhase('source-apply', () => this.#applyStates(changedSourceStates(pending.entry)));
      costPhase('pending-applied', () => this.#writePending({ ...pending, phase: 'applied' }));
    } catch (failure) {
      const { before } = pending.entry;
      if (before.length > 1 || hasModelTransactionFiles(before)) {
        try {
          this.#recoverPending();
        } catch (recoveryFailure) {
          const describe = (error: unknown) => ({
            code: (error as NodeJS.ErrnoException | null)?.code,
            message: error instanceof Error ? error.message : String(error),
          });
          throw new ProjectError('WORKSPACE_RECOVERY_REQUIRED', '项目写入与恢复均失败，已保留恢复日志。', {
            write: describe(failure), recovery: describe(recoveryFailure),
          });
        }
      }
      throw failure;
    }
  }
  #assertMorphRemovalReferences(before: FileState[], after: FileState[]): void {
    for (const report of animationMorphRemovalReports(
      this.#root,
      before,
      after,
    )) {
      if (!report.complete || report.references.length)
        throw new ProjectError(
          'ANIMATION_MORPH_REFERENCE_IN_USE',
          '变形资源或目标仍被引用；请在同一事务中迁移绑定和权重后重试。',
          report,
        );
    }
  }
  #assertMetadataPaths(): void {
    assertWorkspaceFilePaths(this.#root, [
      '.aigame/local/workspace-history.json',
      '.aigame/local/workspace-history-payloads',
      '.aigame/local/pending-workspace-transaction.json',
      '.aigame/local/workspace-write.lock',
      '.aigame/local/transaction-receipts',
    ]);
  }
  #assertSourcePaths(states: readonly { path: string }[]): void {
    if (hasModelTransactionFiles(states))
      assertModelTransactionPaths(
        this.#root,
        states.map((state) => state.path),
      );
    assertWorkspaceFilePaths(this.#root, states.map(state => state.path));
  }
  #applyStates(states: FileState[]): void {
    this.#assertSourcePaths(states);
    for (const state of states) {
      this.#assertSourcePaths([state]);
      const target = resolveWorkspacePath(this.#root, state.path, true);
      if (state.path.endsWith('.model.json'))
        new ModelAuthoringService(this.#root).path(state.path);
      if (state.content === null) {
        // These states address regular files. On Windows rmSync(force) can
        // report success while leaving a Unicode filename at the source.
        try { unlinkSync(target); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        continue;
      }
      mkdirSync(dirname(target), { recursive: true });
      this.#assertSourcePaths([state]);
      const temporary = join(dirname(target), `.${randomUUID()}.aigame-tmp`);
      // Readers in the owner Studio remain active while MCP applies a
      // ChangeSet. Never move the canonical file aside: that creates an
      // ENOENT interval for resource and completion-state polling. History
      // already preserves the before image for transaction recovery.
      try {
        writeFileSync(temporary, state.content, state.encoding ?? 'utf8');
        this.#assertSourcePaths([state]);
        replaceFileAtomically(temporary, target);
      } catch (error) {
        retireFailedTransactionWrite(temporary, error);
      }
    }
  }
  #assertModelStates(states: FileState[]): void {
    if (!hasModelTransactionFiles(states)) return;
    assertModelTransactionPaths(
      this.#root,
      states.map((state) => state.path),
    );
    this.#assertFileStates(states, 'MODEL_SOURCE_CONFLICT');
  }
  #assertHistoryStates(states: FileState[]): void {
    if (hasModelTransactionFiles(states)) this.#assertModelStates(states);
    else this.#assertFileStates(states, 'WORKSPACE_HISTORY_CONFLICT');
  }
  #assertFileStates(states: FileState[], conflictCode: string): void {
    this.#assertSourcePaths(states);
    for (const state of states) {
      const target = resolveWorkspacePath(this.#root, state.path, true);
      if (state.path.endsWith('.model.json'))
        new ModelAuthoringService(this.#root).path(state.path);
      const actual = existsSync(target) ? readFileSync(target) : null;
      const expected =
        state.content === null
          ? null
          : Buffer.from(state.content, state.encoding ?? 'utf8');
      if (
        actual === null
          ? expected !== null
          : expected === null || !actual.equals(expected)
      )
        throw new ProjectError(
          conflictCode,
          `事务引用的文件已改变：${state.path}`,
        );
    }
  }
  #recoverPending(): void {
    if (!hasPendingWorkspaceTransaction(this.#root)) return;
    const pending = JSON.parse(
      readFileSync(this.#pendingPath, 'utf8'),
    ) as PendingTransaction;
    if (
      !pending ||
      pending.schemaVersion !== '1.0.0' ||
      (pending.phase !== 'prepared' && pending.phase !== 'applied') ||
      (pending.operation !== undefined &&
        !['commit', 'undo', 'redo'].includes(pending.operation)) ||
      !pending.entry ||
      typeof pending.entry.id !== 'string' ||
      !Array.isArray(pending.entry.before) ||
      !Array.isArray(pending.entry.after) ||
      [...pending.entry.before, ...pending.entry.after].some(
        (state) =>
          !state ||
          typeof state.path !== 'string' ||
          (state.content !== null && typeof state.content !== 'string') ||
          (state.encoding !== undefined &&
            state.encoding !== 'utf8' &&
            state.encoding !== 'base64'),
      )
    )
      throw new ProjectError(
        'WORKSPACE_RECOVERY_INVALID',
        '事务恢复日志阶段无效。',
      );
    const travel = pending.operation === 'undo' || pending.operation === 'redo';
    if (travel) {
      const from = pending.cursorBefore!,
        to = pending.cursorAfter!;
      const original = this.#history.snapshotEntryAt(
        pending.operation === 'undo' ? from - 1 : from,
      );
      const expected =
        original &&
        (pending.operation === 'undo'
          ? { ...original, before: original.after, after: original.before }
          : original);
      if (
        !Number.isSafeInteger(from) ||
        !Number.isSafeInteger(to) ||
        from < 0 ||
        to < 0 ||
        from > this.#history.count ||
        to > this.#history.count ||
        to - from !== (pending.operation === 'undo' ? -1 : 1) ||
        ![from, to].includes(this.#history.cursor) ||
        JSON.stringify(expected) !== JSON.stringify(pending.entry)
      )
        throw new ProjectError(
          'WORKSPACE_RECOVERY_CONFLICT',
          '撤销/重做恢复日志与历史不一致，保留文件。',
        );
    }
    // Check the complete write set before touching any file. A prepared
    // transaction may have stopped between individual atomic replacements.
    const before = new Map(
      pending.entry.before.map((state) => [state.path, state]),
    );
    const after = new Map(
      pending.entry.after.map((state) => [state.path, state]),
    );
    if (
      before.size !== after.size ||
      before.size !== pending.entry.before.length ||
      after.size !== pending.entry.after.length ||
      [...before.keys()].some((path) => !after.has(path))
    )
      throw new ProjectError(
        'WORKSPACE_RECOVERY_INVALID',
        '事务恢复日志文件集合不一致。',
      );
    this.#assertSourcePaths([...before.values(), ...after.values()]);
    if (!travel && pending.entry.identity)
      transactionReceiptPath(this.#root, pending.entry.identity.id);
    const restore: FileState[] = [];
    for (const [path, state] of after) {
      const target = resolveWorkspacePath(this.#root, path, true);
      if (path.endsWith('.model.json'))
        new ModelAuthoringService(this.#root).path(path);
      const actual = existsSync(target) ? readFileSync(target) : null;
      const matches = (candidate: FileState): boolean => {
        const expected =
          candidate.content === null
            ? null
            : Buffer.from(candidate.content, candidate.encoding ?? 'utf8');
        return actual === null
          ? expected === null
          : expected !== null && actual.equals(expected);
      };
      const previous = before.get(path)!;
      if (pending.phase === 'prepared' && matches(previous)) continue;
      if (!matches(state))
        throw new ProjectError(
          'WORKSPACE_RECOVERY_CONFLICT',
          `恢复文件已被其他操作修改，保留源文件与恢复日志：${path}`,
        );
      if (pending.phase === 'prepared') restore.push(previous);
    }
    if (pending.phase === 'prepared') {
      this.#applyStates(restore);
      if (travel && this.#history.cursor !== pending.cursorBefore) {
        this.#history.moveCursor(pending.cursorBefore!);
      }
    } else if (travel) {
      this.#history.moveCursor(pending.cursorAfter!);
    } else if (!this.#history.contains(pending.entry.id)) {
      this.#history.append(pending.entry);
    }
    if (!travel && pending.phase === 'applied')
      this.#saveTransactionReceipt(pending.entry);
    costPhase('pending-retire', () => rmSync(this.#pendingPath, { force: true }));
  }
  #saveTransactionReceipt(entry: HistoryEntry): void {
    if (!entry.identity) return;
    const hash = (state: FileState): string | null =>
      state.content === null
        ? null
        : createHash('sha256')
            .update(Buffer.from(state.content, state.encoding ?? 'utf8'))
            .digest('hex');
    const before = new Map(
      entry.before.map((state) => [state.path, hash(state)]),
    );
    const receipt: TransactionReceipt = {
      schemaVersion: '1.0.0',
      identity: entry.identity,
      committedAt: entry.createdAt,
      files: entry.after.map((state) => ({
        path: state.path,
        beforeHash: before.get(state.path) ?? null,
        afterHash: hash(state),
      })),
    };
    writeAtomicJson(
      transactionReceiptPath(this.#root, entry.identity.id),
      receipt,
    );
  }
  #writePending(pending: PendingTransaction): void {
    writeAtomicJson(this.#pendingPath, pending);
  }
  compensateTransaction(
    transactionId: string,
    identity?: TransactionIdentity,
  ): string {
    return this.write(() => {
      if (identity && readTransactionReceipt(this.#root, identity))
        return identity.id;
      const entry = this.#history.activeEntry(transactionId);
      if (!entry)
        throw new ProjectError(
          'WORKSPACE_TRANSACTION_NOT_ACTIVE',
          '待补偿事务不存在或已撤销。',
        );
      costPhase('history-conflict-check', () => this.#assertHistoryStates(entry.after));
      // The inverse is a new transaction. Unrelated later history stays intact.
      return this.#mutate(
        `补偿事务 ${entry.id}: ${entry.label}`,
        entry.after,
        entry.before,
        identity,
      );
    });
  }
  applyApprovedFiles(
    label: string,
    files: Array<{ path: string; content: Buffer | null }>,
    expectedHashes?: Record<string, string | null>,
    expectedBaseFingerprint?: string,
    identity?: TransactionIdentity,
    validateInputs?: () => void,
  ): string | null {
    return this.write(() => {
      if (identity) {
        const receipt = readTransactionReceipt(this.#root, identity);
        if (receipt) {
          const hash = (value: Buffer | null) =>
            value === null
              ? null
              : createHash('sha256').update(value).digest('hex');
          if (
            receipt.files.length !== files.length ||
            files.some(
              (file) =>
                !receipt.files.some(
                  (committed) =>
                    committed.path === file.path &&
                    committed.afterHash === hash(file.content),
                ),
            )
          )
            throw new ProjectError(
              'WORKSPACE_TRANSACTION_REPLAY_MISMATCH',
              '事务身份已用于不同的提交内容。',
            );
          return receipt.identity.id;
        }
      }
      validateInputs?.();
      if (expectedBaseFingerprint !== undefined) {
        if (workspaceFingerprint(this.#root) !== expectedBaseFingerprint)
          throw new ProjectError(
            'CHANGESET_BASE_CHANGED',
            '项目在规划后发生变化，请让 Codex 重新生成 ChangeSet。',
          );
        if (files.length === 0 && label.trim())
          return identity ? this.commit(label.trim(), [], [], identity) : null;
      }
      if (identity && files.length === 0 && label.trim())
        return this.commit(label.trim(), [], [], identity);
      return this.#applyApprovedFiles(label, files, expectedHashes, identity);
    });
  }
  #applyApprovedFiles(
    label: string,
    files: Array<{ path: string; content: Buffer | null }>,
    expectedHashes?: Record<string, string | null>,
    identity?: TransactionIdentity,
  ): string {
    if (!label.trim() || files.length === 0)
      throw new ProjectError(
        'WORKSPACE_APPROVED_FILES_INVALID',
        '已审批文件事务需要标签和至少一个文件。',
      );
    const paths = new Set<string>();
    this.#assertSourcePaths(files);
    const before: FileState[] = [];
    const after: FileState[] = [];
    for (const file of files) {
      if (paths.has(file.path))
        throw new ProjectError(
          'WORKSPACE_APPROVED_FILES_DUPLICATE',
          `已审批事务包含重复路径：${file.path}`,
        );
      paths.add(file.path);
      if (
        (file.path.endsWith('.model.json') ||
          file.path.endsWith('.material.json') ||
          file.path.endsWith('.animation.json') ||
          file.path.endsWith('.json')) &&
        file.content !== null
      )
        this.#validateCandidate(
          file.path,
          file.content.toString('utf8'),
          new Map(
            files.map((candidate) => [candidate.path, candidate.content]),
          ),
        );
      const target = resolveWorkspacePath(this.#root, file.path, true);
      if (expectedHashes) {
        const currentHash = existsSync(target)
          ? createHash('sha256').update(readFileSync(target)).digest('hex')
          : null;
        if (
          !Object.hasOwn(expectedHashes, file.path) ||
          currentHash !== expectedHashes[file.path]
        )
          throw new ProjectError(
            'CHANGESET_FILE_CONFLICT',
            `文件在批准后发生变化：${file.path}`,
          );
      }
      before.push(
        existsSync(target)
          ? {
              path: file.path,
              content: readFileSync(target).toString('base64'),
              encoding: 'base64',
            }
          : { path: file.path, content: null },
      );
      after.push(
        file.content
          ? {
              path: file.path,
              content: file.content.toString('base64'),
              encoding: 'base64',
            }
          : { path: file.path, content: null },
      );
    }
    return this.commit(label.trim(), before, after, identity);
  }
  withTransactionReceipts<T>(
    identities: TransactionIdentity[],
    reconcile: (receipts: Array<TransactionReceipt | null>) => T,
  ): T {
    return this.write(() =>
      reconcile(
        identities.map((identity) =>
          readTransactionReceipt(this.#root, identity),
        ),
      ),
    );
  }
}
