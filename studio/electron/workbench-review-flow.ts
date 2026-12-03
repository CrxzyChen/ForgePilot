import { ProjectError } from '../contracts/project.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import type { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { WorkbenchChangeReview } from './workbench-change-review.ts';

export type WorkbenchReviewRequest = ReturnType<WorkbenchChangeReview['open']>;
export type WorkbenchReviewAction = 'page' | 'acknowledgePage' | 'readFile' | 'confirmFile' | 'complete' | 'approve' | 'cancel';
/** One visible review at a time; no queue of implicit approvals. */
export class WorkbenchReviewFlow {
  readonly host: WorkbenchChangeReview;
  readonly #lifetime = new AbortController();
  readonly #changed: (request: WorkbenchReviewRequest | null) => void;
  #pending?: { session: string; signal?: AbortSignal; abort: () => void; timer: ReturnType<typeof setTimeout>;
    resolve: (value: StudioChangeSet) => void; reject: (reason: unknown) => void };
  constructor(changes: StudioChangeSetService, registry: StudioCommandRegistry, changed: (request: WorkbenchReviewRequest | null) => void) {
    this.host = new WorkbenchChangeReview(changes, registry, this.#lifetime.signal);
    this.#changed = changed;
  }
  request(change: StudioChangeSet, selection?: string[], signal?: AbortSignal): Promise<StudioChangeSet> {
    signal?.throwIfAborted();
    if (this.#pending) throw new ProjectError('CHANGESET_REVIEW_BUSY', '请先完成或关闭当前完整审阅。');
    if (selection !== undefined && (!Array.isArray(selection) || selection.length !== change.operations.length || new Set(selection).size !== selection.length || selection.some(id => !change.operations.some(op => op.id === id))))
      throw new ProjectError('CHANGESET_SELECTION_INVALID', '请为完整操作集合审阅此提案。');
    const manifest = this.host.open({ id: change.id, proposalHash: change.proposalHash });
    return new Promise((resolve, reject) => {
      const abort = () => this.#cancel(new ProjectError('CHANGESET_REVIEW_CANCELLED', '完整审阅已取消，请重新发起。'));
      const timer = setTimeout(() => this.#cancel(new ProjectError('CHANGESET_REVIEW_EXPIRED', '完整审阅已过期，请重新发起。')), Math.max(1, Date.parse(manifest.expiresAt) - Date.now()));
      timer.unref();
      this.#pending = { session: manifest.session, resolve, reject, signal, abort, timer };
      signal?.addEventListener('abort', abort, { once: true });
      this.#changed(manifest);
    });
  }
  #finish() {
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = undefined; clearTimeout(pending.timer);
    pending.signal?.removeEventListener('abort', pending.abort);
    this.#changed(null);
    return pending;
  }
  #cancel(reason: unknown) {
    const pending = this.#pending;
    if (!pending) return;
    try { this.host.cancel({ session: pending.session }); } catch (error) {
      if (!(error instanceof ProjectError) || !['CHANGESET_REVIEW_UNKNOWN', 'CHANGESET_REVIEW_CLOSED'].includes(error.code)) throw error;
    }
    this.#finish()?.reject(reason);
  }
  async action(action: WorkbenchReviewAction, input: unknown, signal?: AbortSignal) {
    if (!input || typeof input !== 'object' || !this.#pending || !('session' in input) || input.session !== this.#pending.session)
      throw new ProjectError('CHANGESET_REVIEW_UNKNOWN', '此审阅不属于当前桌面请求。');
    if (action === 'cancel') {
      if (Object.keys(input).some(key => key !== 'session')) throw new ProjectError('CHANGESET_ARGUMENT_INVALID', '取消审阅参数无效。');
      this.#cancel(new ProjectError('CHANGESET_REVIEW_CANCELLED', '已取消完整审阅。'));
      return { canceled: true, approvalGranted: false };
    }
    if (action === 'approve') {
      const result = await this.host.approve(input, this.#pending.signal);
      this.#finish()?.resolve(result);
      return result;
    }
    if (action === 'readFile') return this.host.readFile(input, signal);
    if (action === 'page' || action === 'acknowledgePage' || action === 'confirmFile' || action === 'complete') return this.host[action](input);
    throw new ProjectError('CHANGESET_ARGUMENT_INVALID', '未知的完整审阅操作。');
  }
  dispose() {
    this.#cancel(new ProjectError('CHANGESET_REVIEW_CLOSED', '工作区或窗口已更换，完整审阅已关闭。'));
    this.#lifetime.abort();
  }
}
