import { createHash, randomBytes } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';
import {
  mcpJsonResult,
  mcpResponseBytes,
  REVIEW_ENVELOPE_BYTES,
} from './mcp-review-page.ts';

export const REVIEW_DELIVERY_LIMITS = Object.freeze({
  pageUtf16Units: 16384,
  liveSessions: 8,
  retainedUtf8Bytes: 128 * 1024 * 1024,
  retainedUtf16Bytes: 128 * 1024 * 1024,
  ttlMs: 5 * 60 * 1000,
});

export type ReviewBinding = Readonly<{
  id: string;
  proposalHash: string;
  baseFingerprint: string;
}>;

export type ReviewDeliveryManifest = ReviewBinding & {
  version: 'review-delivery/2';
  session: string;
  snapshotHash: string;
  utf8Bytes: number;
  utf16Units: number;
  pageCount: number;
  expiresAt: string;
  coverage: 'snapshot-delivery-only';
};

type Session = {
  owner: string;
  manifest: ReviewDeliveryManifest;
  snapshot: string;
  offsets: number[];
  delivered: Uint8Array;
  deliveredCount: number;
  deadline: number;
  timer: ReturnType<typeof setTimeout>;
  abort?: () => void;
  signal?: AbortSignal;
  receipt?: string;
};

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const token = () => randomBytes(32).toString('hex');
const failure = (code: string, message: string) =>
  new ProjectError(code, message);
const sameBinding = (a: ReviewBinding, b: ReviewBinding) =>
  a.id === b.id &&
  a.proposalHash === b.proposalHash &&
  a.baseFingerprint === b.baseFingerprint;

/** Internal delivery ledger only. No method grants approval or writes project state. */
export class ReviewDeliveryStore {
  readonly #sessions = new Map<string, Session>();
  readonly #receipts = new Map<string, string>();
  #utf8 = 0;
  #utf16 = 0;
  #disposed = false;

  #assertOpen() {
    if (this.#disposed)
      throw failure(
        'REVIEW_DELIVERY_CLOSED',
        'Review delivery host is closed.',
      );
  }

  #retire(id: string) {
    const entry = this.#sessions.get(id);
    if (!entry) return;
    this.#sessions.delete(id);
    clearTimeout(entry.timer);
    if (entry.abort) entry.signal?.removeEventListener('abort', entry.abort);
    if (entry.receipt) this.#receipts.delete(entry.receipt);
    this.#utf8 -= entry.manifest.utf8Bytes;
    this.#utf16 -= entry.snapshot.length * 2;
  }

  #sweep() {
    const now = performance.now();
    for (const [id, entry] of this.#sessions)
      if (now >= entry.deadline) this.#retire(id);
  }

  #lookup(owner: string, session: string, current: ReviewBinding) {
    this.#assertOpen();
    this.#sweep();
    const entry = this.#sessions.get(session);
    if (!entry || entry.owner !== owner)
      throw failure(
        'REVIEW_DELIVERY_UNKNOWN',
        'Review session is unavailable to this host owner.',
      );
    if (!sameBinding(entry.manifest, current)) {
      this.#retire(session);
      throw failure(
        'REVIEW_DELIVERY_STALE',
        'Review proposal or base revision changed.',
      );
    }
    return entry;
  }

  /** snapshotJson is serialized by the trusted domain host, never selected by a tool argument. */
  open(
    owner: string,
    binding: ReviewBinding,
    snapshotJson: string,
    options: { signal?: AbortSignal } = {},
  ): ReviewDeliveryManifest {
    this.#assertOpen();
    options.signal?.throwIfAborted();
    this.#sweep();
    if (
      !owner ||
      owner.length > 256 ||
      !binding.id ||
      Buffer.byteLength(binding.id) > 256 ||
      !/^[a-f0-9]{64}$/u.test(binding.proposalHash) ||
      !/^[a-f0-9]{64}$/u.test(binding.baseFingerprint)
    )
      throw failure(
        'REVIEW_DELIVERY_ARGUMENT',
        'Invalid host review identity.',
      );
    const utf16Bytes = snapshotJson.length * 2;
    if (
      this.#sessions.size >= REVIEW_DELIVERY_LIMITS.liveSessions ||
      utf16Bytes + this.#utf16 > REVIEW_DELIVERY_LIMITS.retainedUtf16Bytes
    )
      throw failure(
        'REVIEW_DELIVERY_CAPACITY',
        'Review retention capacity reached; cancel or finish an existing review.',
      );
    const utf8Bytes = Buffer.byteLength(snapshotJson);
    if (utf8Bytes + this.#utf8 > REVIEW_DELIVERY_LIMITS.retainedUtf8Bytes)
      throw failure(
        'REVIEW_DELIVERY_CAPACITY',
        'Review UTF-8 retention capacity reached.',
      );
    if (!snapshotJson.length)
      throw failure(
        'REVIEW_DELIVERY_ARGUMENT',
        'Empty serialized review snapshot.',
      );
    const offsets = [0];
    while (offsets.at(-1)! < snapshotJson.length) {
      let end = Math.min(
        snapshotJson.length,
        offsets.at(-1)! + REVIEW_DELIVERY_LIMITS.pageUtf16Units,
      );
      const previous = snapshotJson.charCodeAt(end - 1),
        next = snapshotJson.charCodeAt(end);
      if (
        previous >= 0xd800 &&
        previous <= 0xdbff &&
        next >= 0xdc00 &&
        next <= 0xdfff
      )
        end--;
      offsets.push(end);
    }
    const session = token(),
      deadline = performance.now() + REVIEW_DELIVERY_LIMITS.ttlMs;
    const manifest: ReviewDeliveryManifest = {
      id: binding.id,
      proposalHash: binding.proposalHash,
      baseFingerprint: binding.baseFingerprint,
      version: 'review-delivery/2',
      session,
      snapshotHash: hash(snapshotJson),
      utf8Bytes,
      utf16Units: snapshotJson.length,
      pageCount: offsets.length - 1,
      expiresAt: new Date(
        Date.now() + REVIEW_DELIVERY_LIMITS.ttlMs,
      ).toISOString(),
      coverage: 'snapshot-delivery-only',
    };
    const timer = setTimeout(
      () => this.#retire(session),
      REVIEW_DELIVERY_LIMITS.ttlMs,
    );
    timer.unref();
    const entry: Session = {
      owner,
      manifest,
      snapshot: snapshotJson,
      offsets,
      delivered: new Uint8Array(manifest.pageCount),
      deliveredCount: 0,
      deadline,
      timer,
      signal: options.signal,
    };
    this.#sessions.set(session, entry);
    this.#utf8 += utf8Bytes;
    this.#utf16 += utf16Bytes;
    if (options.signal) {
      entry.abort = () => this.#retire(session);
      options.signal.addEventListener('abort', entry.abort, { once: true });
    }
    return structuredClone(manifest);
  }

  /** Returns the exact MCP result whose full envelope was admitted before marking delivery. */
  page(
    owner: string,
    session: string,
    current: ReviewBinding,
    index: number,
    requestId: string | number | null,
    signal?: AbortSignal,
  ) {
    const prepared = this.preparePage(
      owner,
      session,
      current,
      index,
      requestId,
      signal,
    );
    prepared.commitDelivery();
    return prepared.result;
  }

  /** MCP hosts commit only after output succeeded, never merely on construction. */
  preparePage(
    owner: string,
    session: string,
    current: ReviewBinding,
    index: number,
    requestId: string | number | null,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const entry = this.#lookup(owner, session, current);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= entry.manifest.pageCount
    )
      throw failure('REVIEW_DELIVERY_PAGE', 'Invalid review page index.');
    const offset = entry.offsets[index]!,
      end = entry.offsets[index + 1]!;
    const jsonFragment = entry.snapshot.slice(offset, end);
    const result = mcpJsonResult({
      ...entry.manifest,
      index,
      offset,
      offsetUnit: 'utf16',
      nextPage: index + 1 < entry.manifest.pageCount ? index + 1 : null,
      fragmentHash: hash(jsonFragment),
      jsonFragment,
    });
    if (mcpResponseBytes(requestId, result) > REVIEW_ENVELOPE_BYTES)
      throw failure(
        'REVIEW_DELIVERY_ENVELOPE',
        'Review page envelope exceeds 256 KiB for this request identity.',
      );
    signal?.throwIfAborted();
    const binding = {
      id: current.id,
      proposalHash: current.proposalHash,
      baseFingerprint: current.baseFingerprint,
    };
    return {
      result,
      commitDelivery: () => {
        signal?.throwIfAborted();
        const live = this.#lookup(owner, session, binding);
        if (!live.delivered[index]) {
          live.delivered[index] = 1;
          live.deliveredCount++;
        }
      },
    };
  }

  complete(
    owner: string,
    session: string,
    current: ReviewBinding,
    expectedSnapshotHash: string,
  ) {
    const entry = this.#lookup(owner, session, current);
    if (expectedSnapshotHash !== entry.manifest.snapshotHash)
      throw failure(
        'REVIEW_DELIVERY_HASH',
        'Complete review snapshot hash does not match.',
      );
    if (entry.deliveredCount !== entry.manifest.pageCount)
      throw failure(
        'REVIEW_DELIVERY_INCOMPLETE',
        'Not every review page was delivered.',
      );
    if (!entry.receipt) {
      entry.receipt = token();
      this.#receipts.set(entry.receipt, session);
    }
    return {
      ...structuredClone(entry.manifest),
      receipt: entry.receipt,
      deliveredPages: entry.deliveredCount,
    };
  }

  /** Trusted host precondition only. The host must independently authorize any mutation. */
  consume(
    owner: string,
    receipt: string,
    current: ReviewBinding,
    expectedSnapshotHash: string,
  ) {
    this.#assertOpen();
    this.#sweep();
    const session = this.#receipts.get(receipt);
    if (!session)
      throw failure(
        'REVIEW_DELIVERY_RECEIPT',
        'Review delivery receipt is unavailable or already consumed.',
      );
    const entry = this.#lookup(owner, session, current);
    if (expectedSnapshotHash !== entry.manifest.snapshotHash)
      throw failure(
        'REVIEW_DELIVERY_HASH',
        'Review receipt snapshot hash does not match.',
      );
    const manifest = structuredClone(entry.manifest);
    this.#retire(session);
    return manifest;
  }

  cancel(owner: string, session: string) {
    this.#assertOpen();
    this.#sweep();
    const entry = this.#sessions.get(session);
    if (!entry || entry.owner !== owner)
      throw failure(
        'REVIEW_DELIVERY_UNKNOWN',
        'Review session is unavailable to this host owner.',
      );
    this.#retire(session);
  }

  get retention() {
    this.#sweep();
    return {
      sessions: this.#sessions.size,
      receipts: this.#receipts.size,
      utf8Bytes: this.#utf8,
      utf16Bytes: this.#utf16,
    };
  }

  dispose() {
    for (const id of this.#sessions.keys()) this.#retire(id);
    this.#disposed = true;
  }
}
