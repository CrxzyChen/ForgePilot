import {readNativeUiProjectSource,type NativeUiProjectSource} from '../compiler/native-ui-project-source.ts';
import { randomUUID } from "node:crypto";
import { ProjectError } from "../contracts/project.ts";
import type {
  NativeUiCommandV2,
  NativeUiDeliveryV2,
  NativeUiHostReplyV2,
} from "../contracts/native-ui-session-v2.ts";
import type {
  NativeUiNodeDescriptorV2,
  NativeUiNodeV2,
  NativeUiWorkV2,
  NativeUiPublicationV2,
  NativeUiDiagnosticV2,
  NativeUiPaintSelection,
  NativeUiPaintState,
} from "../contracts/native-ui-publication-v2.ts";
import {
  readNativeUiResourceSourceV2,
  type NativeUiResourceSourceV2,
} from "../compiler/native-ui-resource-source-v2.ts";
import { resolveNativeUiTextV2 } from "../resource-validation/native-ui-font-v2.ts";
import {
  prepareNativeUiOpenV2,
  type NativeUiLayoutSourceV2,
} from "../compiler/native-ui-prepared-source-v2.ts";
import {
  copyNativeUiCommandV2,
  copyNativeUiPairV2,
} from "../resource-validation/native-ui-command-v2.ts";
import {
  nativeUiRecordV2 as record,
  nativeUiArrayV2 as array,
  nativeUiNodeIdV2,
  copyNativeUiNodeV2,
  copyNativeUiWorkV2,
  claimParsedNativeUiReplyV2,
  copyNativeUiPaintState,
  validateNativeUiPaintSelection,
} from "../resource-validation/native-ui-publication-v2.ts";
import { validateNativeUiPublicationTransitionV2 } from "../resource-validation/native-ui-publication-transition-v2.ts";
import { createNativeUiClientV2 } from "./adapters/native-ui-client-v2.ts";
import { NativeRuntimeClient } from "./adapters/native-runtime-client.ts";
// eslint-disable-next-line typescript/unbound-method -- Compare function identity; never invoke detached.
const originalUiRequest = NativeRuntimeClient.prototype.request;
// eslint-disable-next-line typescript/unbound-method -- Compare function identity; never invoke detached.
const originalUiDecode = NativeRuntimeClient.prototype.requestDecoded;

type Options = Omit<
  Parameters<typeof createNativeUiClientV2>[0],
  "maxQueuedRequests"
> & {
  capacity?: number;
  signal?: AbortSignal;
  observeWork: boolean;
  publish: NativeUiDeliveryV2;
  deliveryTimeoutMs?: number;
  presentation?: NativeUiPaintSelection;
};
const error = (code: string) => new ProjectError(code, code);
const atomicErrors = new Set([
  "NATIVE_UI_REQUEST",
  "NATIVE_UI_OBSERVATION",
  "NATIVE_UI_PATCH",
  "NATIVE_UI_SCROLL",
  "NATIVE_UI_VIEWPORT",
  "NATIVE_UI_LAYOUT",
  "NATIVE_UI_INPUT",
  "NATIVE_UI_REVISION_EXHAUSTED",
]);
/** One source/token/process and one ordered delivery lane. Successful delivery
 * acknowledges a publication before the next command is dispatched. An uncertain
 * result, malformed reply or failed delivery permanently retires this host. */
export class NativeUiHostV2 {
  readonly #presentation: NativeUiPaintSelection | undefined;
  #paint: NativeUiPaintState | undefined;
  readonly #client: ReturnType<typeof createNativeUiClientV2>;
  readonly #token = `ui-session:${randomUUID()}`;
  readonly #hash: string;
  readonly #observe: boolean;
  readonly #capacity: number;
  readonly #timeout: number;
  readonly #abort = new AbortController();
  readonly #source = new Map<
    string,
    { rank: number; descriptor: NativeUiNodeDescriptorV2 }
  >();
  readonly #nodes = new Map<string, NativeUiNodeV2>();
  #order: readonly string[] = [];
  #focus: string | null = null;
  #work: NativeUiWorkV2 | null = null;
  #textBytes = 0;
  #displayBytes = 0;
  #revision = 0;
  #sequence: number | null = null;
  #pending = 0;
  #pendingBytes = 0;
  #publishing = 0;
  #failure: unknown;
  #tail: Promise<void> = Promise.resolve();
  #publish: NativeUiDeliveryV2 | undefined;
  #detach: (() => void) | undefined;
  #resources: NativeUiResourceSourceV2 | undefined;
  #project: NativeUiProjectSource | undefined;
  readonly #sourceTexts = new Map<string, string>();

  private constructor(
    options: Options,
    source: NativeUiLayoutSourceV2,
    resources?: NativeUiResourceSourceV2,
    project?: NativeUiProjectSource,
  ) {
    this.#hash = source.sha256;
    this.#presentation = validateNativeUiPaintSelection(options.presentation);
    this.#observe = options.observeWork;
    this.#capacity = options.capacity ?? 16;
    this.#timeout = options.deliveryTimeoutMs ?? 5000;
    if (
      !Number.isSafeInteger(this.#capacity) ||
      this.#capacity < 1 ||
      this.#capacity > 16 ||
      !Number.isSafeInteger(this.#timeout) ||
      this.#timeout < 1 ||
      this.#timeout > 5000 ||
      typeof options.publish !== "function" ||
      typeof this.#observe !== "boolean"
    )
      throw error("NATIVE_UI_HOST_OPTIONS");
    for (const [rank, descriptor] of source.nodes.entries())
      this.#source.set(descriptor.id, { rank, descriptor });
    this.#resources = resources;
    this.#project = project;
    if (resources || project)
      for (const row of (resources ?? project)!.texts)
        this.#sourceTexts.set(row.id, row.text);
    this.#publish = options.publish;
    this.#client = createNativeUiClientV2({ ...options, maxQueuedRequests: 1 });
    void this.#client.closed.then(() =>
      this.#stop(error("NATIVE_UI_HOST_CLOSED")),
    );
    if (options.signal) {
      const abort = () => this.#stop(error("NATIVE_UI_HOST_ABORTED"));
      options.signal.addEventListener("abort", abort, { once: true });
      this.#detach = () => options.signal!.removeEventListener("abort", abort);
      if (options.signal.aborted) abort();
    }
  }

  static async open(
    options: Options,
    source: NativeUiLayoutSourceV2,
    viewport: readonly [number, number],
  ) {
    return NativeUiHostV2.#open(options, source, viewport);
  }
  /** Explicit resource-aware entry. Layout-only callers cannot fabricate an
   * admitted resource source or silently opt into ordinary project admission. */
  static async openWithResources(
    options: Options,
    source: NativeUiResourceSourceV2,
    viewport: readonly [number, number],
  ) {
    const admitted = readNativeUiResourceSourceV2(source);
    return NativeUiHostV2.#open(options, admitted.layout, viewport, admitted);
  }
  static async openWithProjectResources(options: Options, source: NativeUiProjectSource, viewport: readonly [number,number]) {
    const admitted=readNativeUiProjectSource(source);
    return NativeUiHostV2.#open({...options,presentation:'native-ui-project-paint/1'},admitted.layout,viewport,undefined,admitted);
  }
  static async #open(
    options: Options,
    source: NativeUiLayoutSourceV2,
    viewport: readonly [number, number],
    resources?: NativeUiResourceSourceV2,
    project?: NativeUiProjectSource,
  ) {
    if (options.signal?.aborted) throw error("NATIVE_UI_HOST_ABORTED");
    const size = copyNativeUiPairV2(viewport, true);
    // Check the compiler-owned brand before creating a child process.
    prepareNativeUiOpenV2(
      source,
      "ui-session:admission",
      size,
      options.observeWork,
      options.presentation,
    );
    const host = new NativeUiHostV2(options, source, resources, project);
    try {
      if(project) {
        const begin=await host.#client.request({op:'project_fonts',version:'native-ui-project-fonts/1',fonts:project.fonts});
        if(record(begin,['accepted']).accepted!==true)throw error('NATIVE_UI_HOST_RESPONSE');
        for(const [i,font] of project.fonts.fonts.entries()) {
          const bytes=project.payloads[i]!;
          for(let offset=0;offset<bytes.byteLength;offset+=262144) {
            host.#live();
            const accepted=await host.#client.request({op:'project_font_chunk',id:font.id,offset,hex:bytes.subarray(offset,offset+262144).toString('hex')});
            if(record(accepted,['accepted']).accepted!==true)throw error('NATIVE_UI_HOST_RESPONSE');
          }
        }
      }
      const packet = prepareNativeUiOpenV2(
        source,
        host.#token,
        size,
        options.observeWork,
        options.presentation,
      );
      const value = await host.#client.requestPreparedUiOpenV2(packet);
      host.#live();
      const row = record(value, [
        "session",
        "revision",
        "nodes",
        "focus",
        "work",
        ...(host.#presentation ? ["paint"] : []),
      ]);
      if (row.session !== host.#token || row.revision !== 0)
        throw error("NATIVE_UI_HOST_RESPONSE");
      await host.#publishReply(row, true, undefined, resources?.diagnostics);
      return host;
    } catch (cause) {
      host.#stop(cause);
      await host.dispose();
      throw cause;
    }
  }
  get token() {
    return this.#token;
  }
  get pid() {
    return this.#client.pid;
  }
  get summary() {
    return Object.freeze({
      token: this.#token,
      documentSha256: this.#hash,
      revision: this.#revision,
      sequence: this.#sequence,
      closed: this.#abort.signal.aborted,
    });
  }
  get residency() {
    return {
      ...this.#client.residency,
      hostPending: this.#pending,
      hostQueuedBytes: this.#pendingBytes,
      publicationsInFlight: this.#publishing,
      sourceNodes: this.#source.size,
      retainedNodes: this.#nodes.size,
    };
  }
  get work() {
    return { ...this.#client.work, revision: this.#revision };
  }
  #live() {
    if (this.#abort.signal.aborted)
      throw this.#failure ?? error("NATIVE_UI_HOST_CLOSED");
  }
  #stop(cause: unknown) {
    if (this.#abort.signal.aborted) return;
    this.#failure = cause;
    this.#publish = undefined;
    this.#detach?.();
    this.#detach = undefined;
    this.#abort.abort();
    this.#nodes.clear();
    this.#source.clear();
    this.#sourceTexts.clear();
    this.#resources = undefined;
    this.#project = undefined;
    this.#order = [];
    this.#focus = null;
    this.#paint = undefined;
    this.#work = null;
    this.#textBytes = 0;
    this.#displayBytes = 0;
    void this.#client.dispose();
  }
  async dispose() {
    this.#stop(error("NATIVE_UI_HOST_CLOSED"));
    await this.#client.dispose();
    await this.#tail;
  }

  async request(command: NativeUiCommandV2): Promise<NativeUiHostReplyV2> {
    this.#live();
    const owned = copyNativeUiCommandV2(command);
    const bytes = Buffer.byteLength(JSON.stringify(owned)) + 512;
    if (this.#pending >= this.#capacity || this.#pendingBytes + bytes > 8388608)
      throw error("NATIVE_UI_HOST_QUEUE_LIMIT");
    this.#pending++;
    this.#pendingBytes += bytes;
    const operation = this.#tail
      .then(async () => {
        this.#live();
        if (
          owned.op !== "observe" &&
          this.#sequence === Number.MAX_SAFE_INTEGER
        )
          throw error("NATIVE_UI_SEQUENCE_EXHAUSTED");
        const mutates = owned.op !== "snapshot" && owned.op !== "observe";
        if (mutates && this.#revision === Number.MAX_SAFE_INTEGER)
          throw error("NATIVE_UI_REVISION_EXHAUSTED");
        // Preflight before any write to Rust. A policy rejection is atomic and
        // does not consume a native revision or poison the live session.
        const textChanges = new Map<string, string>();
        const diagnostics: NativeUiDiagnosticV2[] = [];
        if (this.#resources || this.#project) {
          const patches =
            owned.op === "patch"
              ? [owned]
              : owned.op === "patch_batch" || owned.op === "patch_document"
                ? owned.patches
                : [];
          for (const patch of patches) {
            if (patch.text === undefined) continue;
            const previous = this.#sourceTexts.get(patch.id);
            if (previous === undefined) throw error("NATIVE_UI_PATCH");
            if (previous === patch.text) continue;
            if(!this.#resources){textChanges.set(patch.id,patch.text);continue;}
            const resolved = resolveNativeUiTextV2(
              this.#resources.font.coverage,
              this.#resources.request,
              patch.id,
              patch.text,
            );
            diagnostics.push(...resolved.diagnostics);
            if (diagnostics.length > 256)
              throw error("NATIVE_UI_DIAGNOSTIC_CAPACITY");
            textChanges.set(patch.id, patch.text);
          }
        }
        let value: unknown;
        try {
          const command = { ...owned, session: this.#token, revision: this.#revision };
          // An overridden request/decoder may return caller graphs. Keep their
          // original strict descriptor validation and do not execute a clone.
          const native = this.#client.request === originalUiRequest
            && this.#client.requestDecoded === originalUiDecode;
          value = await (native
            ? this.#client.requestDecoded(command, value => value,
                { command, decode: claimParsedNativeUiReplyV2 })
            : this.#client.request(command));
        } catch (cause) {
          if (!atomicErrors.has((cause as { code?: string })?.code ?? ""))
            this.#stop(cause);
          throw cause;
        }
        try {
          this.#live();
          const expected =
            owned.op === "observe"
              ? ["revision", "nodes"]
              : owned.op === "snapshot"
                ? ["revision", "nodes", "focus", "work"]
                : [
                    "revision",
                    "delta",
                    "focus",
                    "work",
                    ...(owned.op === "input"
                      ? ["routed"]
                      : owned.op === "wheel"
                        ? ["consumed"]
                        : []),
                  ];
          if (owned.op !== "observe" && this.#presentation) expected.push("paint");
          const row = record(value, expected);
          if (row.revision !== this.#revision + (mutates ? 1 : 0))
            throw error("NATIVE_UI_HOST_RESPONSE");
          if (owned.op === "observe") return this.#observed(row, owned.ids);
          if (owned.op === "snapshot") this.#snapshotMatches(row);
          const publication = await this.#publishReply(
            row,
            owned.op === "snapshot",
            owned,
            diagnostics,
            textChanges,
          );
          for (const [id, text] of textChanges) this.#sourceTexts.set(id, text);
          this.#revision = row.revision as number;
          return Object.freeze({
            revision: this.#revision,
            publication,
            ...(owned.op === "input"
              ? {
                  routed: Object.freeze({
                    ...(row.routed as {
                      consumed: boolean;
                      activated: string | null;
                    }),
                  }),
                }
              : {}),
            ...(owned.op === "wheel"
              ? { consumed: row.consumed as boolean }
              : {}),
          });
        } catch (cause) {
          this.#stop(cause);
          throw cause;
        }
      })
      .finally(() => {
        this.#pending--;
        this.#pendingBytes -= bytes;
      });
    this.#tail = operation.then(
      () => {},
      () => {},
    );
    return operation;
  }

  #observed(
    row: Record<string, unknown>,
    ids: readonly string[],
  ): NativeUiHostReplyV2 {
    const nodes = array(row.nodes, 256).map(n=>copyNativeUiNodeV2(n,!!this.#project));
    if (nodes.length !== ids.length) throw error("NATIVE_UI_HOST_RESPONSE");
    for (const [i, node] of nodes.entries())
      if (
        node.id !== ids[i] ||
        JSON.stringify(node) !== JSON.stringify(this.#nodes.get(node.id))
      )
        throw error("NATIVE_UI_HOST_RESPONSE");
    return Object.freeze({
      revision: this.#revision,
      nodes: Object.freeze(nodes),
    });
  }
  #snapshotMatches(row: Record<string, unknown>) {
    if(this.#presentation) {
      const next=copyNativeUiPaintState(row.paint,this.#presentation);
      const {raster:nextRaster,...nextPaint}=next;
      const {raster:oldRaster,...oldPaint}=this.#paint!;
      if(JSON.stringify(nextPaint)!==JSON.stringify(oldPaint)||nextRaster?.fontIdentity!==oldRaster?.fontIdentity)throw error('NATIVE_UI_HOST_RESPONSE');
    }
    const nodes = array(row.nodes, 4096).map(n=>copyNativeUiNodeV2(n,!!this.#project));
    if (
      nodes.length !== this.#order.length ||
      row.focus !== this.#focus ||
      JSON.stringify(copyNativeUiWorkV2(row.work)) !==
        JSON.stringify(this.#work)
    )
      throw error("NATIVE_UI_HOST_RESPONSE");
    for (const [i, node] of nodes.entries())
      if (
        node.id !== this.#order[i] ||
        JSON.stringify(node) !== JSON.stringify(this.#nodes.get(node.id))
      )
        throw error("NATIVE_UI_HOST_RESPONSE");
  }
  async #publishReply(
    row: Record<string, unknown>,
    reset: boolean,
    command?: NativeUiCommandV2,
    diagnostics: readonly NativeUiDiagnosticV2[] = [],
    textChanges: ReadonlyMap<string, string> = new Map(),
  ) {
    const delta = reset
      ? null
      : record(row.delta, ["updates", "removed", "order"]);
    const nodes = reset ? array(row.nodes, 4096) : undefined;
    const next = (this.#sequence ?? -1) + 1;
    const transaction = validateNativeUiPublicationTransitionV2(
      {
        version: "native-ui-publication/2",
        token: this.#token,
        documentSha256: this.#hash,
        sequence: next,
        baseSequence: reset ? null : this.#sequence,
        reset,
        updates: reset ? nodes : delta!.updates,
        removed: reset ? [] : delta!.removed,
        order: reset
          ? nodes!.map((n) => copyNativeUiNodeV2(n,!!this.#project).id)
          : delta!.order,
        focus: row.focus,
        diagnostics,
        work: row.work,
        ...(this.#presentation ? {paint: row.paint} : {}),
      },
      {
        token: this.#token,
        documentSha256: this.#hash,
        sequence: this.#sequence,
        textBytes: this.#textBytes,
        displayBytes: this.#displayBytes,
        observeWork: this.#observe,
        work: this.#work,
        presentation: this.#presentation,
        paint: this.#paint,
        source: this.#source,
        nodes: this.#nodes,
      },
    );
    if (this.#resources || this.#project)
      for (const [id, node] of transaction.updates) {
        if (node.text !== (textChanges.get(id) ?? this.#sourceTexts.get(id)))
          throw error("NATIVE_UI_HOST_RESPONSE");
      }
    if (command?.op === "input") {
      const routed = record(row.routed, ["consumed", "activated"]);
      if (typeof routed.consumed !== "boolean")
        throw error("NATIVE_UI_HOST_RESPONSE");
      if (routed.activated !== null) {
        const id = nativeUiNodeIdV2(routed.activated);
        const node =
          transaction.updates.get(id) ??
          (transaction.removed.has(id) ? undefined : this.#nodes.get(id));
        if (
          !routed.consumed ||
          !node ||
          node.kind !== "button" ||
          !node.visible ||
          !node.enabled ||
          node.clipped.width <= 0 ||
          node.clipped.height <= 0 ||
          !["pointer_up", "key_up"].includes(command.event.type)
        )
          throw error("NATIVE_UI_HOST_RESPONSE");
      }
    }
    if (command?.op === "wheel" && typeof row.consumed !== "boolean")
      throw error("NATIVE_UI_HOST_RESPONSE");
    await this.#deliver(transaction.publication);
    this.#live();
    if (reset) this.#nodes.clear();
    else for (const id of transaction.removed) this.#nodes.delete(id);
    for (const [id, node] of transaction.updates) this.#nodes.set(id, node);
    if (transaction.publication.order !== null)
      this.#order = transaction.publication.order;
    this.#sequence = next;
    this.#focus = transaction.publication.focus;
    this.#paint = transaction.publication.paint;
    this.#work = transaction.publication.work;
    this.#textBytes = transaction.textBytes;
    this.#displayBytes = transaction.displayBytes;
    return transaction.publication;
  }
  async #deliver(publication: NativeUiPublicationV2) {
    this.#live();
    const send = this.#publish!;
    const signal = this.#abort.signal;
    this.#publishing++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detach = () => {};
    try {
      await new Promise<void>((resolve, reject) => {
        const abort = () =>
          reject(this.#failure ?? error("NATIVE_UI_HOST_CLOSED"));
        signal.addEventListener("abort", abort, { once: true });
        detach = () => signal.removeEventListener("abort", abort);
        timer = setTimeout(
          () => reject(error("NATIVE_UI_DELIVERY_TIMEOUT")),
          this.#timeout,
        );
        Promise.resolve()
          .then(() => {
            this.#live();
            return send(publication, signal);
          })
          .then(() => resolve(), reject);
        if (signal.aborted) abort();
      });
    } finally {
      clearTimeout(timer);
      detach();
      this.#publishing--;
    }
  }
}
