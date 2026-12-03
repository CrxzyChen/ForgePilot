import { randomBytes, randomUUID } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';
import { changeSetResourceMime } from '../contracts/changeset-resource-review.ts';
import type { ReviewRevision } from '../workspace/changesets/review-revision.ts';
import type { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { REVIEW_DELIVERY_LIMITS, ReviewDeliveryStore, type ReviewDeliveryManifest } from '../server/review-delivery-store.ts';

type Changes = Pick<StudioChangeSetService, 'openReviewSnapshot' | 'verifyReviewSnapshot' | 'approveAsync'>;
type Reader = Pick<StudioCommandRegistry, 'readChangeSetFileReview' | 'readChangeSetResourceReview' | 'readChangeSetResourceModelReview'>;
type Entry = {
  manifest: ReviewDeliveryManifest;
  revision: ReviewRevision;
  identity: { id: string; proposalHash: string; baseFingerprint: string; files: { path: string }[]; operations: { id: string }[] };
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  deadline: number;
  pages: Map<number, { nonce: string; hash: string; commit: () => void }>;
  files: Map<string, { nonce: string; confirmed: boolean }>;
  reading: Set<string>;
  validations: Set<Promise<void>>;
  receipt?: string;
};
type Page = ReviewDeliveryManifest & {
  index: number; offset: number; offsetUnit: 'utf16'; nextPage: number | null;
  fragmentHash: string; jsonFragment: string;
};
export type WorkbenchReviewFile = {
  session: string; path: string; nonce: string;
} & (
  | { kind: 'text'; value: Awaited<ReturnType<Reader['readChangeSetFileReview']>> }
  | { kind: 'resource'; value: Awaited<ReturnType<Reader['readChangeSetResourceReview']>>;
      model: Awaited<ReturnType<Reader['readChangeSetResourceModelReview']>> | null }
);
const token = () => randomBytes(32).toString('hex');
const fail = (code: string, message: string): never => { throw new ProjectError(code, message); };
function fields(input: unknown, allowed: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key)))
    fail('CHANGESET_ARGUMENT_INVALID', '完整审阅参数无效。');
  return input as Record<string, unknown>;
}
function text(value: unknown, max = 256): string {
  if (typeof value !== 'string' || !value.length || value.length > max)
    fail('CHANGESET_ARGUMENT_INVALID', '完整审阅标识无效。');
  return value as string;
}

/** Desktop host building block. No IPC/default admission is enabled by constructing this class.
 * One instance belongs to one workspace AND renderer lifetime. Never accept an owner from IPC.
 * Delivery/confirmation is a precondition, not a substitute for the domain's approval authority.
 */
export class WorkbenchChangeReview {
  readonly #owner = randomUUID();
  readonly #store = new ReviewDeliveryStore();
  readonly #entries = new Map<string, Entry>();
  readonly #changes: Changes;
  readonly #reader: Reader;
  readonly #lifetime = new AbortController();
  readonly #ownerSignal: AbortSignal;
  readonly #onOwnerAbort = () => this.dispose();
  #reads = 0;
  #validations = 0;
  readonly #approving = new Set<string>();
  #closed = false;
  constructor(changes: Changes, reader: Reader, ownerSignal: AbortSignal) {
    this.#changes = changes; this.#reader = reader; this.#ownerSignal = ownerSignal;
    ownerSignal.addEventListener('abort', this.#onOwnerAbort, { once: true });
    if (ownerSignal.aborted) this.dispose();
  }
  #assertOpen() {
    if (this.#closed) fail('CHANGESET_REVIEW_CLOSED', '此工作区审阅会话已关闭。');
  }
  #retire(session: string) {
    const entry = this.#entries.get(session);
    if (!entry) return;
    this.#entries.delete(session); clearTimeout(entry.timer);
    entry.controller.abort(); entry.pages.clear(); entry.files.clear();
    // The store may have already expired/consumed this entry.
    try { this.#store.cancel(this.#owner, session); } catch (error) {
      if (!(error instanceof ProjectError) || !['REVIEW_DELIVERY_UNKNOWN', 'REVIEW_DELIVERY_CLOSED'].includes(error.code)) throw error;
    }
  }
  #sweep() {
    for (const [session, entry] of this.#entries)
      if (performance.now() >= entry.deadline) this.#retire(session);
  }
  async #entry(session: string, requestSignal?: AbortSignal) {
    this.#assertOpen(); this.#sweep();
    const entry = this.#entries.get(session);
    if (!entry) return fail('CHANGESET_REVIEW_UNKNOWN', '审阅会话已失效或不属于此工作区。');
    if (this.#approving.has(entry.manifest.id)) fail('CHANGESET_REVIEW_BUSY', '此提案正在审批。');
    if (this.#validations >= 2) fail('CHANGESET_REVIEW_BUSY', '已有审阅校验正在进行，请稍后重试。');
    const signal = AbortSignal.any([entry.controller.signal, this.#lifetime.signal, ...(requestSignal ? [requestSignal] : [])]);
    signal.throwIfAborted(); this.#validations++;
    let drained!: () => void;
    const drain = new Promise<void>(resolve => { drained = resolve; });
    entry.validations.add(drain);
    try {
      await this.#changes.verifyReviewSnapshot(entry.manifest.id, entry.revision, signal);
      signal.throwIfAborted(); this.#sweep();
      if (this.#entries.get(session) !== entry) fail('CHANGESET_REVIEW_UNKNOWN', '审阅会话已失效。');
      return { entry, change: entry.identity };
    } catch (error) {
      if (!requestSignal?.aborted) this.#retire(session);
      throw error;
    } finally { this.#validations--; entry.validations.delete(drain); drained(); }
  }
  open(input: unknown) {
    this.#assertOpen(); this.#sweep();
    const args = fields(input, ['id', 'proposalHash']);
    if (this.#approving.has(text(args.id))) fail('CHANGESET_REVIEW_BUSY', '此提案正在审批。');
    const { change, revision } = this.#changes.openReviewSnapshot(text(args.id));
    if (change.proposalHash !== text(args.proposalHash)) fail('CHANGESET_REVIEW_STALE', '提案版本已改变。');
    if (change.reviewProtocol !== 'changeset-review/2') fail('CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED', '完整审阅入口要求已明确选择 v2 的提案。');
    if (change.status !== 'awaitingApproval') fail('CHANGESET_NOT_AWAITING_APPROVAL', '提案当前不处于待审批状态。');
    const controller = new AbortController();
    const manifest = this.#store.open(this.#owner, change, JSON.stringify(change), { signal: controller.signal });
    const timer = setTimeout(() => this.#retire(manifest.session), REVIEW_DELIVERY_LIMITS.ttlMs);
    timer.unref();
    this.#entries.set(manifest.session, { manifest, revision, controller, timer,
      identity: { id: change.id, proposalHash: change.proposalHash, baseFingerprint: change.baseFingerprint,
        files: change.files.map(({ path }) => ({ path })), operations: change.operations.map(({ id }) => ({ id })) },
      deadline: performance.now() + REVIEW_DELIVERY_LIMITS.ttlMs, pages: new Map(), files: new Map(), reading: new Set(), validations: new Set() });
    return { ...manifest, coverage: 'proposal-metadata-only' as const, approvalGranted: false as const };
  }
  async page(input: unknown) {
    const args = fields(input, ['session', 'index']);
    const session = text(args.session), { entry, change } = await this.#entry(session);
    if (!Number.isSafeInteger(args.index)) fail('CHANGESET_ARGUMENT_INVALID', '审阅页索引无效。');
    const index = Number(args.index);
    const pending = [...this.#entries.values()].reduce((count, item) => count + item.pages.size, 0);
    if (pending >= 8 && !entry.pages.has(index)) fail('CHANGESET_REVIEW_BUSY', '请先确认已接收的审阅页。');
    const prepared = this.#store.preparePage(this.#owner, session, change, index, 0, entry.controller.signal);
    const page = prepared.result.structuredContent as Page;
    const nonce = token();
    const result = { ...page, nonce };
    if (Buffer.byteLength(JSON.stringify(result)) > 256 * 1024) fail('REVIEW_DELIVERY_ENVELOPE', '完整审阅页超过传输上限。');
    entry.pages.set(index, { nonce, hash: page.fragmentHash, commit: prepared.commitDelivery });
    return result;
  }
  async acknowledgePage(input: unknown) {
    const args = fields(input, ['session', 'index', 'nonce', 'fragmentHash']);
    const { entry } = await this.#entry(text(args.session));
    if (!Number.isSafeInteger(args.index)) fail('CHANGESET_ARGUMENT_INVALID', '审阅页索引无效。');
    const index = Number(args.index), pending = entry.pages.get(index);
    if (!pending || pending.nonce !== text(args.nonce) || pending.hash !== text(args.fragmentHash))
      return fail('CHANGESET_REVIEW_INCOMPLETE', '审阅页确认与已发送内容不一致。');
    pending.commit(); entry.pages.delete(index);
    return { acknowledged: index, approvalGranted: false as const };
  }
  async readFile(input: unknown, requestSignal?: AbortSignal): Promise<WorkbenchReviewFile> {
    const args = fields(input, ['session', 'path']);
    const session = text(args.session), path = text(args.path, 4096);
    this.#assertOpen(); this.#sweep();
    const entry = this.#entries.get(session);
    if (!entry) return fail('CHANGESET_REVIEW_UNKNOWN', '审阅会话已失效或不属于此工作区。');
    const change = entry.identity;
    if (!change.files.some(file => file.path === path)) fail('CHANGESET_REVIEW_FILE_NOT_FOUND', '文件不属于此提案。');
    if (this.#reads >= 2 || entry.reading.has(path)) fail('CHANGESET_REVIEW_BUSY', '已有文件正在读取，请稍后重试。');
    const signal = AbortSignal.any([entry.controller.signal, this.#lifetime.signal, ...(requestSignal ? [requestSignal] : [])]);
    signal.throwIfAborted();
    entry.files.delete(path); entry.reading.add(path); this.#reads++;
    try {
      // Reserve and invalidate synchronously. A concurrent approval cannot use
      // the old file confirmation while this reread waits for revision I/O.
      await this.#entry(session, requestSignal);
      const identity = { id: change.id, proposalHash: change.proposalHash, path };
      const mime = changeSetResourceMime(path);
      let content: Omit<Extract<WorkbenchReviewFile, { kind: 'text' }>, 'session' | 'path' | 'nonce'> | Omit<Extract<WorkbenchReviewFile, { kind: 'resource' }>, 'session' | 'path' | 'nonce'>;
      if (mime) {
        const value = await this.#reader.readChangeSetResourceReview(identity, { signal });
        signal.throwIfAborted(); await this.#entry(session, requestSignal);
        const model = mime === 'model/gltf-binary' ? await this.#reader.readChangeSetResourceModelReview(identity, { signal }) : null;
        content = { kind: 'resource', value, model };
      } else content = { kind: 'text', value: await this.#reader.readChangeSetFileReview(identity, { signal }) };
      signal.throwIfAborted(); await this.#entry(session, requestSignal);
      const nonce = token(); entry.files.set(path, { nonce, confirmed: false });
      return { session, path, nonce, ...content };
    } finally { entry.reading.delete(path); this.#reads--; }
  }
  async confirmFile(input: unknown) {
    const args = fields(input, ['session', 'path', 'nonce']);
    const { entry } = await this.#entry(text(args.session)), path = text(args.path, 4096);
    const file = entry.files.get(path);
    if (!file || file.nonce !== text(args.nonce)) return fail('CHANGESET_REVIEW_INCOMPLETE', '文件尚未完整交付，或确认不属于本次读取。');
    file.confirmed = true;
    return { path, confirmed: true as const, approvalGranted: false as const };
  }
  async complete(input: unknown) {
    const args = fields(input, ['session', 'snapshotHash']);
    const session = text(args.session), { entry, change } = await this.#entry(session);
    if (entry.reading.size || change.files.some(file => !entry.files.get(file.path)?.confirmed))
      fail('CHANGESET_REVIEW_INCOMPLETE', '请先逐一审阅并确认全部变更文件。');
    const result = this.#store.complete(this.#owner, session, change, text(args.snapshotHash));
    entry.receipt = result.receipt;
    return { ...result, fileConfirmations: change.files.length, approvalGranted: false as const };
  }
  async approve(input: unknown, requestSignal?: AbortSignal) {
    const args = fields(input, ['session', 'receipt', 'snapshotHash', 'selectedOperationIds']);
    if (typeof args.session !== 'string' || typeof args.receipt !== 'string')
      fail('CHANGESET_REVIEW_REQUIRED', '请完成此版本的完整审阅后再批准。');
    const session = text(args.session), { entry, change } = await this.#entry(session, requestSignal);
    const signal = AbortSignal.any([this.#lifetime.signal, ...(requestSignal ? [requestSignal] : [])]);
    signal.throwIfAborted();
    const selection = args.selectedOperationIds;
    if (selection !== undefined && (!Array.isArray(selection) || selection.length !== change.operations.length || new Set(selection).size !== selection.length || selection.some(id => !change.operations.some(op => op.id === id))))
      fail('CHANGESET_SELECTION_INVALID', '完整提案审阅不能批准另一组操作，请重新提出并审阅变更。');
    if (entry.receipt !== text(args.receipt)) fail('CHANGESET_REVIEW_REQUIRED', '完整审阅凭据缺失或已失效。');
    // Rereading any file invalidates a completion's content precondition.
    if (entry.reading.size || change.files.some(file => !entry.files.get(file.path)?.confirmed))
      fail('CHANGESET_REVIEW_INCOMPLETE', '文件重新读取后必须再次确认。');
    this.#store.consume(this.#owner, text(args.receipt), change, text(args.snapshotHash));
    this.#approving.add(change.id);
    const drains: Promise<void>[] = [];
    for (const [id, other] of this.#entries) if (other.manifest.id === change.id) {
      drains.push(...other.validations); this.#retire(id);
    }
    try {
      // On Windows, an outstanding validation descriptor may prevent the
      // domain's atomic rename. Abort and close it before entering approval.
      await Promise.all(drains);
      signal.throwIfAborted();
      return await this.#changes.approveAsync(change.id, change.operations.map(op => op.id), { signal, expectedReviewRevision: entry.revision });
    } finally { this.#approving.delete(change.id); }
  }
  cancel(input: unknown) {
    const args = fields(input, ['session']), session = text(args.session);
    this.#assertOpen(); this.#sweep();
    if (!this.#entries.has(session)) fail('CHANGESET_REVIEW_UNKNOWN', '审阅会话不属于当前工作区。');
    this.#retire(session);
    return { canceled: true as const, approvalGranted: false as const };
  }
  get retention() {
    this.#sweep();
    return { ...this.#store.retention, reads: this.#reads,
      pendingPages: [...this.#entries.values()].reduce((n, e) => n + e.pages.size, 0),
      fileRecords: [...this.#entries.values()].reduce((n, e) => n + e.files.size, 0) };
  }
  dispose() {
    if (this.#closed) return;
    this.#closed = true; this.#lifetime.abort();
    this.#ownerSignal.removeEventListener('abort', this.#onOwnerAbort);
    for (const session of this.#entries.keys()) this.#retire(session);
    this.#store.dispose();
  }
}
