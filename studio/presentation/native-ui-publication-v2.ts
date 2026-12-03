import { validateNativeUiPublicationTransitionV2 } from "../resource-validation/native-ui-publication-transition-v2.ts";
import type {
  NativeUiNodeDescriptorV2,
  NativeUiNodeV2,
  NativeUiPublicationV2,
  NativeUiWorkV2,
  NativeUiPaintSelection,
  NativeUiPaintState,
} from "../contracts/native-ui-publication-v2.ts";
import {
  copyNativeUiNodeDescriptorsV2,
  validateNativeUiPaintSelection,
  nativeUiHashV2,
  nativeUiNodeIdV2,
  nativeUiTokenV2,
  rejectNativeUiPublicationV2 as reject,
} from "../resource-validation/native-ui-publication-v2.ts";

const emptyOrder: readonly string[] = Object.freeze([]);
/** One admitted document and one host-owned token. A new source/session gets a
 * new receiver; close is terminal. This does not itself open/register a host. */
export class NativeUiPublicationReceiverV2 {
  readonly #presentation: NativeUiPaintSelection | undefined;
  #paint: NativeUiPaintState | undefined;
  readonly #token: string;
  readonly #hash: string;
  readonly #observe: boolean;
  readonly #source = new Map<
    string,
    { rank: number; descriptor: NativeUiNodeDescriptorV2 }
  >();
  readonly #nodes = new Map<string, NativeUiNodeV2>();
  #order: readonly string[] = emptyOrder;
  #sequence: number | null = null;
  #focus: string | null = null;
  #textBytes = 0;
  #displayBytes = 0;
  #work: NativeUiWorkV2 | null = null;
  #closed = false;
  constructor(options: {
    presentation?: NativeUiPaintSelection;
    token: string;
    documentSha256: string;
    nodes: readonly NativeUiNodeDescriptorV2[];
    observeWork: boolean;
  }) {
    this.#presentation = validateNativeUiPaintSelection(options.presentation);
    this.#token = nativeUiTokenV2(options.token);
    this.#hash = nativeUiHashV2(options.documentSha256);
    if (
      typeof options.observeWork !== "boolean" ||
      !Array.isArray(options.nodes) ||
      options.nodes.length > 4096
    )
      reject("receiver options");
    this.#observe = options.observeWork;
    for (const [rank, node] of copyNativeUiNodeDescriptorsV2(
      options.nodes,
    ).entries()) {
      const id = nativeUiNodeIdV2(node.id);
      if (
        this.#source.has(id) ||
        !["panel", "button", "label", "image"].includes(node.kind)
      )
        reject("source node");
      this.#source.set(id, { rank, descriptor: node });
    }
  }
  get sequence() {
    return this.#sequence;
  }
  get focus() {
    return this.#focus;
  }
  get paint() { return this.#paint; }
  get order() {
    return this.#order;
  }
  get size() {
    return this.#nodes.size;
  }
  get work() {
    return this.#work;
  }
  get closed() {
    return this.#closed;
  }
  node(id: string): NativeUiNodeV2 | undefined {
    return this.#nodes.get(id);
  }
  /** Explicit full observation; ordinary application returns only the delta. */
  snapshot(): readonly NativeUiNodeV2[] {
    return Object.freeze(this.#order.map((id) => this.#nodes.get(id)!));
  }

  /** Validate the whole transaction before mutating retained state. Text-only
   * deltas touch only addressed nodes and reuse the existing order and records.
   * Membership changes check the required whole order; reset is explicitly O(N).
   * Throws NATIVE_UI_PUBLICATION_INVALID with no partial publication. */
  apply(value: unknown): NativeUiPublicationV2 {
    if (this.#closed) reject("closed receiver");
    const {
      publication: p,
      updates,
      removed,
      textBytes: bytes,
      displayBytes,
    } = validateNativeUiPublicationTransitionV2(value, {
      presentation: this.#presentation,
      paint: this.#paint,
      token: this.#token,
      documentSha256: this.#hash,
      sequence: this.#sequence,
      textBytes: this.#textBytes,
      displayBytes: this.#displayBytes,
      observeWork: this.#observe,
      work: this.#work,
      source: this.#source,
      nodes: this.#nodes,
    });
    // All checks precede mutation. The owned frozen records cannot be changed
    // by the sender, by renderer consumers, or by a later partial update.
    if (p.reset) this.#nodes.clear();
    else for (const id of removed) this.#nodes.delete(id);
    for (const [id, node] of updates) this.#nodes.set(id, node);
    if (p.order !== null) this.#order = p.order;
    this.#sequence = p.sequence;
    this.#focus = p.focus;
    this.#paint = p.paint;
    this.#textBytes = bytes;
    this.#displayBytes = displayBytes;
    this.#work = p.work;
    return p;
  }
  close(): void {
    this.#closed = true;
    this.#nodes.clear();
    this.#source.clear();
    this.#order = emptyOrder;
    this.#sequence = null;
    this.#focus = null;
    this.#paint = undefined;
    this.#textBytes = 0;
    this.#displayBytes = 0;
    this.#work = null;
  }
}
