import { createHash, randomUUID } from 'node:crypto';
import type { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { ProjectError } from '../contracts/project.ts';
import { ReviewDeliveryStore } from './review-delivery-store.ts';
import {
  inspectBinaryReview,
  isBinaryReviewPath,
} from '../workspace/binary-review-inspection.ts';
import {
  mcpJsonResult,
  mcpResponseBytes,
  REVIEW_ENVELOPE_BYTES,
} from './mcp-review-page.ts';

type Proof = { receipt: string; snapshotHash: string };
export async function sendReviewPage(
  output: Pick<NodeJS.WritableStream, 'write'>,
  id: string | number | null,
  prepared: ReturnType<ReviewDeliveryStore['preparePage']>,
  signal?: AbortSignal,
): Promise<boolean> {
  signal?.throwIfAborted();
  const frame =
    JSON.stringify({ jsonrpc: '2.0', id, result: prepared.result }) + '\n';
  if (Buffer.byteLength(frame) > REVIEW_ENVELOPE_BYTES)
    throw new ProjectError(
      'REVIEW_DELIVERY_ENVELOPE',
      'Review output exceeds its complete envelope budget.',
    );
  await new Promise<void>((resolve, reject) =>
    output.write(frame, 'utf8', (error?: Error | null) =>
      error ? reject(error) : resolve(),
    ),
  );
  // A reply may already be in the pipe when cancellation/expiry wins. Never emit
  // a second reply for that id, and never count it as a completed delivery.
  if (signal?.aborted) return false;
  try {
    prepared.commitDelivery();
    return true;
  } catch {
    return false;
  }
}
function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      'Invalid complete-review arguments.',
    );
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.length)
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      'Missing complete-review identity.',
    );
  return value;
}
export function parseReviewApply(input: unknown): {
  input: Record<string, unknown>;
  proof?: Proof;
} {
  const args = fields(input, [
    'id',
    'proposalHash',
    'reviewReceipt',
    'reviewSnapshotHash',
  ]);
  const { reviewReceipt, reviewSnapshotHash, ...domain } = args;
  if (reviewReceipt === undefined && reviewSnapshotHash === undefined)
    return { input: domain };
  return {
    input: domain,
    proof: {
      receipt: text(reviewReceipt),
      snapshotHash: text(reviewSnapshotHash),
    },
  };
}

/** Session ownership comes exclusively from this MCP host, never tool arguments. */
export class McpChangeReview {
  readonly #owner = randomUUID();
  readonly #store = new ReviewDeliveryStore();
  readonly #changes: StudioChangeSetService;
  readonly #signal: AbortSignal;
  readonly #inspectorExecutable: string;
  #opening = false;
  constructor(
    changes: StudioChangeSetService,
    signal: AbortSignal,
    inspectorExecutable: string,
  ) {
    this.#changes = changes;
    this.#signal = signal;
    this.#inspectorExecutable = inspectorExecutable;
    signal.addEventListener('abort', () => this.#store.dispose(), {
      once: true,
    });
  }

  requires(change: StudioChangeSet): boolean {
    if (
      change.files.some(
        (f) =>
          (isBinaryReviewPath(f.path) &&
            (f.beforeHash !== null || f.afterHash !== null)) ||
          (f.beforeHash !== null && f.beforeText === null) ||
          (f.afterHash !== null && f.afterText === null),
      )
    )
      return true;
    // Avoid constructing the doubled envelope for a snapshot already known too large.
    const result = mcpJsonResult(change);
    if (Buffer.byteLength(result.content[0].text) > REVIEW_ENVELOPE_BYTES / 2)
      return true;
    return mcpResponseBytes(0, result) > REVIEW_ENVELOPE_BYTES;
  }

  #current(input: Record<string, unknown>, mismatchCode = 'CHANGESET_REVIEW_STALE') {
    this.#signal.throwIfAborted();
    const change = this.#changes.read(text(input.id));
    if (change.proposalHash !== text(input.proposalHash))
      throw new ProjectError(
        mismatchCode,
        'Proposal hash changed; open a new review.',
      );
    return change;
  }

  async open(input: unknown, requestSignal?: AbortSignal) {
    const signal = requestSignal
      ? AbortSignal.any([this.#signal, requestSignal])
      : this.#signal;
    signal.throwIfAborted();
    if (this.#opening)
      throw new ProjectError(
        'CHANGESET_REVIEW_BUSY',
        'Another complete review is opening; retry after it finishes.',
      );
    this.#opening = true;
    try {
      return await this.#open(input, signal);
    } finally {
      this.#opening = false;
    }
  }

  async #open(input: unknown, signal: AbortSignal) {
    const args = fields(input, ['id', 'proposalHash']),
      change = this.#current(args);
    const omittedText: Array<{
      path: string;
      side: 'before' | 'after';
      fileHash: string;
      text: string;
    }> = [];
    const binaryAssets: Array<{
      path: string;
      side: 'before' | 'after';
      fileHash: string;
      byteLength: number;
      encoding: 'base64';
      content: string;
      inspection: Awaited<ReturnType<typeof inspectBinaryReview>>;
      visualReviewPerformed: false;
      audioPlaybackPerformed: false;
      runtimeAdmission: 'NOT_RUN';
    }> = [];
    for (const file of change.files)
      for (const side of ['before', 'after'] as const) {
        const expected = side === 'before' ? file.beforeHash : file.afterHash;
        if (expected === null) continue;
        let content = side === 'before' ? file.beforeText : file.afterText;
        if (content === null || isBinaryReviewPath(file.path)) {
          signal.throwIfAborted();
          const page = this.#changes.readCompleteReviewBytes({
            id: change.id,
            proposalHash: change.proposalHash,
            path: file.path,
            side,
          });
          if (page.bytes === null || page.fileHash !== expected)
            throw new ProjectError(
              'CHANGESET_REVIEW_INCOMPLETE',
              'Complete file evidence is unavailable.',
            );
          try {
            if (isBinaryReviewPath(file.path) || page.bytes.includes(0))
              throw new Error('binary');
            content = new TextDecoder('utf-8', {
              fatal: true,
              ignoreBOM: true,
            }).decode(page.bytes);
          } catch {
            const inspection = await inspectBinaryReview(
              file.path,
              page.bytes,
              this.#inspectorExecutable,
              signal,
            );
            binaryAssets.push({
              path: file.path,
              side,
              fileHash: expected,
              byteLength: page.bytes.length,
              encoding: 'base64',
              content: page.bytes.toString('base64'),
              inspection,
              visualReviewPerformed: false,
              audioPlaybackPerformed: false,
              runtimeAdmission: 'NOT_RUN',
            });
            continue;
          }
          omittedText.push({
            path: file.path,
            side,
            fileHash: expected,
            text: content,
          });
        }
        if (createHash('sha256').update(content).digest('hex') !== expected)
          throw new ProjectError(
            'CHANGESET_REVIEW_HASH_MISMATCH',
            'Complete review content does not match its file hash.',
          );
      }
    signal.throwIfAborted();
    this.#current(args);
    const snapshot = JSON.stringify({
      version: 'changeset-review-snapshot/2',
      change,
      omittedText,
      binaryAssets,
    });
    const delivery = this.#store.open(this.#owner, change, snapshot, {
      signal,
    });
    return {
      version: 'changeset-review/2',
      delivery,
      pageTool: 'change.review_page',
      completeTool: 'change.review_complete',
      cancelTool: 'change.review_cancel',
      coverage: binaryAssets.length
        ? 'complete-change-dto-text-and-decoded-binary-assets'
        : 'complete-change-dto-and-all-file-text',
      approvalGranted: false,
    };
  }

  preparePage(
    input: unknown,
    requestId: string | number | null,
    signal?: AbortSignal,
  ) {
    const args = fields(input, ['id', 'proposalHash', 'session', 'index']),
      change = this.#current(args);
    if (!Number.isSafeInteger(args.index))
      throw new ProjectError(
        'CHANGESET_ARGUMENT_INVALID',
        'Invalid complete-review page index.',
      );
    return this.#store.preparePage(
      this.#owner,
      text(args.session),
      change,
      Number(args.index),
      requestId,
      signal,
    );
  }

  complete(input: unknown) {
    const args = fields(input, [
        'id',
        'proposalHash',
        'session',
        'snapshotHash',
      ]),
      change = this.#current(args);
    return {
      ...this.#store.complete(
        this.#owner,
        text(args.session),
        change,
        text(args.snapshotHash),
      ),
      approvalGranted: false,
    };
  }

  cancel(input: unknown) {
    const args = fields(input, ['session']);
    this.#store.cancel(this.#owner, text(args.session));
    return {
      session: text(args.session),
      canceled: true,
      approvalGranted: false,
    };
  }

  beforeApply(id: string, proposalHash: string, proof?: Proof) {
    const change = this.#current({ id, proposalHash }, 'CHANGESET_PROPOSAL_CHANGED');
    // Preserve already-committed transaction retry behavior; it grants no new write.
    if (change.status === 'applied' || change.status === 'tested') return;
    if (!proof && !this.requires(change)) return;
    if (!proof)
      throw new ProjectError(
        'CHANGESET_REVIEW_REQUIRED',
        'Read every full-review page and complete the exact snapshot before applying.',
      );
    this.#store.consume(this.#owner, proof.receipt, change, proof.snapshotHash);
  }
}
