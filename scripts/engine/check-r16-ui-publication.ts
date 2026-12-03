import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import type {
  NativeUiNodeDescriptorV2,
  NativeUiNodeV2,
  NativeUiPublicationV2,
} from "../../studio/contracts/native-ui-publication-v2.ts";
import { NativeUiPublicationReceiverV2 } from "../../studio/presentation/native-ui-publication-v2.ts";
import { copyNativeUiPublicationV2 } from "../../studio/resource-validation/native-ui-publication-v2.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

mkdirSync("artifacts/engine-functional/r16-ui-publication", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-publication/run-"),
);
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-ui-publication.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
type Frame = {
  action: string;
  publication: NativeUiPublicationV2;
  expectedNodes: NativeUiNodeV2[];
  expectedFocus: string | null;
};
let observed: Frame[] = [],
  plain: Frame[] = [];
let source: NativeUiNodeDescriptorV2[];
let sha: string;
const token = "ui-session:publication-probe";
const receiver = (observeWork = true) =>
  new NativeUiPublicationReceiverV2({
    token,
    documentSha256: sha,
    nodes: source,
    observeWork,
  });
const rejected = (operation: () => unknown) =>
  assert.throws(
    operation,
    (e: unknown) =>
      (e as { code: string }).code === "NATIVE_UI_PUBLICATION_INVALID",
  );
const clone = (value: unknown): Record<string, unknown> =>
  structuredClone(value) as Record<string, unknown>;
const first = (p: Record<string, unknown>) =>
  (p.updates as Array<Record<string, unknown>>)[0]!;
function run(name: string, program: string, args: string[], env = process.env) {
  const child = spawnSync(program, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
    env,
  });
  raw(name, {
    command: [program, ...args],
    exit: child.status,
    error: child.error?.message,
    stdout: child.stdout,
    stderr: child.stderr,
  });
  assert(!child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  return child;
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-publication-v2",
  "INTERNAL_PUBLICATION_RECEIVER_NOT_SESSION_OR_WINDOW",
  [
    {
      id: "real-rust-retained-deltas-cross-language-two-observation-modes",
      run() {
        run("rustc-version", "rustc", ["--version", "--verbose"]);
        run("cargo-version", "cargo", ["--version", "--verbose"]);
        const fixture = createUiAudioTargetFixture(out);
        files.push(...fixture.files);
        assert.equal(fixture.document.nodes.length, 204);
        assert.equal(
          fixture.document.nodes.filter((n) => n.kind === "button").length,
          200,
        );
        source = fixture.document.nodes.map((n) => ({
          id: n.id as string,
          kind: n.kind as NativeUiNodeV2["kind"],
          text_style: n.text_style as NativeUiNodeV2["text_style"],
          image: n.image as NativeUiNodeV2["image"],
        }));
        const documentPath = join(fixture.root, "ui/main.ui.json");
        sha = hashFile(documentPath);
        const project = join(out, "probe");
        mkdirSync(join(project, "src"), { recursive: true });
        const manifest = join(project, "Cargo.toml");
        const serdeVersion = readFileSync("Cargo.lock", "utf8").match(
          /name = "serde_json"\r?\nversion = "([^"]+)"/u,
        )?.[1];
        assert(serdeVersion);
        writeFileSync(
          manifest,
          `[package]\nname = "r16-ui-publication-probe"\nversion = "0.0.0"\nedition = "2024"\n[workspace]\n[dependencies]\nai-game-ui = { path = ${JSON.stringify(resolve("crates/ui").replaceAll("\\", "/"))} }\nserde_json = "=${serdeVersion}"\n`,
        );
        copyFileSync(
          "scripts/engine/r16-ui-publication-probe.rs",
          join(project, "src/main.rs"),
        );
        const target = resolve("target/r16-ui-publication-probe");
        const env = { ...process.env, CARGO_TARGET_DIR: target };
        run(
          "lock",
          "cargo",
          ["generate-lockfile", "--offline", "--manifest-path", manifest],
          env,
        );
        run(
          "build",
          "cargo",
          ["build", "--locked", "--offline", "--manifest-path", manifest],
          env,
        );
        const builtExecutable = join(
          target,
          "debug/r16-ui-publication-probe.exe",
        );
        const executable = join(out, "r16-ui-publication-probe.exe");
        copyFileSync(builtExecutable, executable);
        assert.equal(hashFile(executable), hashFile(builtExecutable));
        files.push(
          manifest,
          join(project, "src/main.rs"),
          join(project, "Cargo.lock"),
          executable,
        );
        for (const mode of ["observed", "plain"]) {
          const path = join(out, mode + "-frames.json");
          run(mode, executable, [documentPath, sha, path, mode]);
          files.push(path);
          const frames = readJson<Frame[]>(path);
          assert.equal(frames.length, 450);
          if (mode === "observed") observed = frames;
          else plain = frames;
          const sink = receiver(mode === "observed");
          for (const frame of frames) {
            sink.apply(frame.publication);
            assert.deepEqual(
              sink.snapshot(),
              frame.expectedNodes,
              frame.action,
            );
            assert.equal(sink.focus, frame.expectedFocus);
            assert.equal(sink.sequence, frame.publication.sequence);
          }
          sink.close();
          assert.equal(sink.size, 0);
          assert.equal(sink.order.length, 0);
        }
        for (let i = 0; i < observed.length; i++) {
          assert.deepEqual(observed[i]!.expectedNodes, plain[i]!.expectedNodes);
          assert.equal(observed[i]!.expectedFocus, plain[i]!.expectedFocus);
        }
        const delivery = readJson<{
          versions: { uiPublication: string };
          uiProtocol: {
            publication: {
              fields: string[];
              updates: { fields: string[]; rectFields: string[] };
              work: { fields: string[] };
            };
          };
        }>("docs/design/R16-DELIVERY-CONTRACT.json");
        const firstPacket = observed[0]!.publication;
        assert.equal(firstPacket.version, delivery.versions.uiPublication);
        assert.deepEqual(
          Object.keys(firstPacket).sort(),
          [...delivery.uiProtocol.publication.fields].sort(),
        );
        for (const node of firstPacket.updates) {
          assert.deepEqual(
            Object.keys(node).sort(),
            [...delivery.uiProtocol.publication.updates.fields].sort(),
          );
          assert.deepEqual(
            Object.keys(node.bounds).sort(),
            [...delivery.uiProtocol.publication.updates.rectFields].sort(),
          );
        }
        assert.deepEqual(
          Object.keys(firstPacket.work!).sort(),
          [...delivery.uiProtocol.publication.work.fields].sort(),
        );
        const peak = Math.max(
          ...observed.map((frame) => frame.expectedNodes.length),
        );
        assert.equal(peak, 25);
        return {
          framesPerMode: 450,
          totalFrames: 900,
          sourceNodes: 204,
          listRows: 200,
          peakRetainedNodes: peak,
          executable,
          phases: [
            "cold reset",
            "text leaf",
            "fractional/end scroll",
            "hide/show membership",
            "resize",
            "220 forward/reverse Tab pairs",
            "blur",
          ],
          transport:
            "Isolated probe wraps actual Rust deltas; not normal session2 or a window",
          fontsImages: "METADATA_ONLY_NOT_RASTER_QUALIFICATION",
        };
      },
    },
    {
      id: "late-invalid-identities-order-geometry-and-focus-reject-atomically",
      run() {
        const mutations: Array<[string, (p: Record<string, unknown>) => void]> =
          [
            [
              "old version",
              (p) => {
                p.version = "native-ui-publication/1";
              },
            ],
            [
              "wrong token",
              (p) => {
                p.token = "ui-session:stale";
              },
            ],
            [
              "wrong hash",
              (p) => {
                p.documentSha256 = "a".repeat(64);
              },
            ],
            [
              "duplicate sequence",
              (p) => {
                p.sequence = 0;
              },
            ],
            [
              "unsafe sequence",
              (p) => {
                p.sequence = Number.MAX_SAFE_INTEGER + 1;
              },
            ],
            [
              "wrong base",
              (p) => {
                p.baseSequence = 3;
              },
            ],
            [
              "reset base",
              (p) => {
                p.reset = true;
              },
            ],
            [
              "missing field",
              (p) => {
                delete p.focus;
              },
            ],
            [
              "unknown field",
              (p) => {
                p.extra = true;
              },
            ],
            [
              "duplicate update",
              (p) => {
                p.updates = [first(p), first(p)];
              },
            ],
            [
              "unknown source",
              (p) => {
                first(p).id = "unknown";
              },
            ],
            [
              "source kind",
              (p) => {
                first(p).kind = "label";
              },
            ],
            [
              "missing style",
              (p) => {
                first(p).text_style = null;
              },
            ],
            [
              "changed static size",
              (p) => {
                (first(p).text_style as Record<string, unknown>).size = 32;
              },
            ],
            [
              "changed static alignment",
              (p) => {
                (first(p).text_style as Record<string, unknown>).align =
                  "right";
              },
            ],
            [
              "changed image resource",
              (p) => {
                const image = clone(
                  observed[0]!.publication.updates.find(
                    (n) => n.kind === "image",
                  )!,
                );
                (image.image as Record<string, unknown>).resource =
                  "image:unknown";
                p.updates = [image];
              },
            ],
            [
              "changed image fit",
              (p) => {
                const image = clone(
                  observed[0]!.publication.updates.find(
                    (n) => n.kind === "image",
                  )!,
                );
                (image.image as Record<string, unknown>).fit = "stretch";
                p.updates = [image];
              },
            ],
            [
              "bad alignment",
              (p) => {
                (first(p).text_style as Record<string, unknown>).align =
                  "justify";
              },
            ],
            [
              "nonfinite geometry",
              (p) => {
                (first(p).bounds as Record<string, unknown>).x = Infinity;
              },
            ],
            [
              "negative size",
              (p) => {
                (first(p).bounds as Record<string, unknown>).width = -1;
              },
            ],
            [
              "escape clip",
              (p) => {
                (first(p).clipped as Record<string, unknown>).width = 1e9;
              },
            ],
            [
              "too much UTF8",
              (p) => {
                first(p).text = "界".repeat(21846);
              },
            ],
            [
              "invalid surrogate",
              (p) => {
                first(p).text = "\ud800";
              },
            ],
            [
              "overlap remove",
              (p) => {
                p.removed = [first(p).id];
              },
            ],
            [
              "unknown remove",
              (p) => {
                p.removed = ["missing"];
              },
            ],
            [
              "duplicate remove",
              (p) => {
                p.removed = ["title", "title"];
              },
            ],
            [
              "missing membership order",
              (p) => {
                p.removed = ["title"];
              },
            ],
            [
              "extra unchanged order",
              (p) => {
                p.order = observed[0]!.publication.order;
              },
            ],
            [
              "unknown focus",
              (p) => {
                p.focus = "missing";
              },
            ],
            [
              "non-button focus",
              (p) => {
                p.focus = "title";
              },
            ],
            [
              "hidden focus",
              (p) => {
                first(p).visible = false;
                p.focus = first(p).id;
              },
            ],
            [
              "disabled focus",
              (p) => {
                first(p).enabled = false;
                p.focus = first(p).id;
              },
            ],
            [
              "unknown diagnostic",
              (p) => {
                p.diagnostics = [{ code: "BAD", node: null, codepoint: null }];
              },
            ],
            [
              "diagnostic source",
              (p) => {
                p.diagnostics = [
                  {
                    code: "UI_GLYPH_REPLACEMENT",
                    node: "missing",
                    codepoint: 65,
                  },
                ];
              },
            ],
            [
              "surrogate diagnostic",
              (p) => {
                p.diagnostics = [
                  {
                    code: "UI_GLYPH_REPLACEMENT",
                    node: "title",
                    codepoint: 0xd800,
                  },
                ];
              },
            ],
            [
              "duplicate diagnostic",
              (p) => {
                const d = {
                  code: "UI_FONT_FALLBACK",
                  node: null,
                  codepoint: null,
                };
                p.diagnostics = [d, d];
              },
            ],
            [
              "diagnostic capacity",
              (p) => {
                p.diagnostics = Array(257).fill({
                  code: "UI_FONT_FALLBACK",
                  node: null,
                  codepoint: null,
                });
              },
            ],
            [
              "missing observed work",
              (p) => {
                p.work = null;
              },
            ],
            [
              "regressed work",
              (p) => {
                (p.work as Record<string, unknown>).layoutNodes = 0;
              },
            ],
            [
              "false peak",
              (p) => {
                (p.work as Record<string, unknown>).maxVisibleNodes = 0;
              },
            ],
            [
              "unsafe work",
              (p) => {
                (p.work as Record<string, unknown>).stateNodes =
                  Number.MAX_SAFE_INTEGER + 1;
              },
            ],
          ];
        for (const [name, mutate] of mutations) {
          const sink = receiver();
          sink.apply(observed[0]!.publication);
          const before = sink.snapshot(),
            order = sink.order,
            work = sink.work;
          const p = clone(observed[1]!.publication);
          mutate(p);
          rejected(() => sink.apply(p));
          assert.deepEqual(sink.snapshot(), before, name);
          assert.equal(sink.order, order, name);
          assert.equal(sink.work, work, name);
          assert.equal(sink.sequence, 0, name);
          assert.equal(sink.focus, null, name);
          sink.apply(observed[1]!.publication);
          assert.equal(sink.node("row-000")!.text, "实际引擎文本更新");
        }
        const membership = observed.find(
          (f) => !f.publication.reset && f.publication.removed.length > 0,
        )!;
        for (const mode of ["duplicate", "missing", "unknown", "reverse"]) {
          const sink = receiver();
          for (const frame of observed.slice(
            0,
            membership.publication.sequence,
          ))
            sink.apply(frame.publication);
          const p = clone(membership.publication),
            order = [...membership.publication.order!];
          if (mode === "duplicate") order[0] = order[1]!;
          if (mode === "missing") order.pop();
          if (mode === "unknown") order[0] = "missing";
          if (mode === "reverse") order.reverse();
          p.order = order;
          const before = sink.snapshot();
          rejected(() => sink.apply(p));
          assert.deepEqual(sink.snapshot(), before, mode);
        }
        return {
          negativeCases: mutations.length + 4,
          recovery:
            "Original next delta remains applicable after each rejected packet",
        };
      },
    },
    {
      id: "owned-data-hidden-accessors-capacities-and-text-only-reuse",
      run() {
        const sink = receiver();
        const original = clone(observed[0]!.publication);
        sink.apply(original);
        const title = sink.node("title"),
          order = sink.order;
        first(original).visible = false;
        assert.equal(sink.node("menu")!.visible, true);
        sink.apply(observed[1]!.publication);
        assert.equal(sink.node("title"), title);
        assert.equal(sink.order, order);
        assert(
          Object.isFrozen(title) &&
            Object.isFrozen(title!.bounds) &&
            Object.isFrozen(order),
        );
        assert.throws(() => {
          (title as unknown as { text: string }).text = "mutated";
        }, TypeError);
        let invoked = 0;
        for (const target of ["top", "node", "array", "style"]) {
          const p = clone(observed[1]!.publication);
          const object =
            target === "top"
              ? p
              : target === "node"
                ? first(p)
                : target === "array"
                  ? (p.updates as object)
                  : (first(p).text_style as object);
          const key =
            target === "top"
              ? "focus"
              : target === "node"
                ? "text"
                : target === "array"
                  ? "0"
                  : "align";
          Object.defineProperty(object, key, {
            enumerable: true,
            get() {
              invoked++;
              throw new Error("accessor evaluated");
            },
          });
          rejected(() => copyNativeUiPublicationV2(p));
        }
        const badSource = structuredClone(source);
        Object.defineProperty(badSource[0]!, "kind", {
          enumerable: true,
          get() {
            invoked++;
            throw new Error("source getter");
          },
        });
        rejected(
          () =>
            new NativeUiPublicationReceiverV2({
              token,
              documentSha256: sha,
              nodes: badSource,
              observeWork: true,
            }),
        );
        assert.equal(invoked, 0);
        const mutableSource = structuredClone(source);
        const bound = new NativeUiPublicationReceiverV2({
          token,
          documentSha256: sha,
          nodes: mutableSource,
          observeWork: true,
        });
        (
          mutableSource.find((n) => n.id === "row-000")!.text_style as {
            size: number;
          }
        ).size = 32;
        bound.apply(observed[0]!.publication);
        bound.apply(observed[1]!.publication);
        assert.equal(bound.node("row-000")!.text_style!.size, 16);
        const p = clone(observed[1]!.publication);
        Object.defineProperty(first(p), "hidden", {
          value: {},
          enumerable: false,
        });
        rejected(() => copyNativeUiPublicationV2(p));
        const sparse = clone(observed[1]!.publication);
        sparse.updates = Array(1);
        rejected(() => copyNativeUiPublicationV2(sparse));
        const huge = clone(observed[1]!.publication);
        huge.updates = Array(4097).fill(first(huge));
        rejected(() => copyNativeUiPublicationV2(huge));
        const sum = clone(observed[1]!.publication);
        const a = clone(first(sum)),
          b = clone(first(sum));
        a.text = "a".repeat(40000);
        b.text = "b".repeat(40000);
        b.id = "row-001";
        sum.updates = [a, b];
        rejected(() => copyNativeUiPublicationV2(sum));
        const bounded = receiver();
        bounded.apply(observed[0]!.publication);
        const large = clone(observed[1]!.publication);
        first(large).text = "a".repeat(40000);
        bounded.apply(large);
        const overflow = clone(observed[1]!.publication);
        Object.assign(overflow, { sequence: 2, baseSequence: 1 });
        first(overflow).id = "row-001";
        first(overflow).text = "b".repeat(30000);
        const before = bounded.snapshot();
        rejected(() => bounded.apply(overflow));
        assert.deepEqual(bounded.snapshot(), before);
        assert.equal(bounded.sequence, 1);
        first(overflow).text = "b".repeat(60000);
        overflow.removed = ["row-000"];
        overflow.order = bounded.order.filter((id) => id !== "row-000");
        bounded.apply(overflow);
        assert.equal(bounded.node("row-001")!.text.length, 60000);
        assert.equal(bounded.node("row-000"), undefined);
        const unobserved = receiver(false);
        rejected(() => unobserved.apply(observed[0]!.publication));
        unobserved.apply(plain[0]!.publication);
        return {
          ownership:
            "Deep frozen copied nodes and reused unrelated record/order",
          accessorInvocations: invoked,
          bounds: "4096 nodes,65536 UTF8 bytes,256 diagnostics",
        };
      },
    },
    {
      id: "reset-source-binding-close-and-reopen-retire-old-receiver",
      run() {
        const sink = receiver();
        rejected(() => sink.apply(observed[1]!.publication));
        sink.apply(observed[0]!.publication);
        const empty = clone(observed[0]!.publication);
        Object.assign(empty, {
          sequence: 1,
          updates: [],
          removed: [],
          order: [],
          focus: null,
        });
        sink.apply(empty);
        assert.equal(sink.size, 0);
        const reset = clone(observed[0]!.publication);
        reset.sequence = 2;
        sink.apply(reset);
        assert.deepEqual(sink.snapshot(), observed[0]!.expectedNodes);
        const changed = clone(observed[1]!.publication);
        Object.assign(changed, {
          sequence: 3,
          baseSequence: 2,
          documentSha256: "b".repeat(64),
        });
        rejected(() => sink.apply(changed));
        sink.close();
        sink.close();
        assert(sink.closed);
        assert.equal(sink.size, 0);
        assert.equal(sink.order.length, 0);
        assert.equal(sink.focus, null);
        assert.equal(sink.work, null);
        rejected(() => sink.apply(reset));
        const freshToken = "ui-session:fresh-reopen";
        const fresh = new NativeUiPublicationReceiverV2({
          token: freshToken,
          documentSha256: sha,
          nodes: source,
          observeWork: true,
        });
        rejected(() => fresh.apply(observed[0]!.publication));
        const initial = clone(observed[0]!.publication);
        initial.token = freshToken;
        fresh.apply(initial);
        assert.deepEqual(fresh.snapshot(), observed[0]!.expectedNodes);
        return {
          receiverClose: "Terminal; source/member maps cleared",
          reopen: "Explicit new expected token",
          hostTokenAllocation: "NOT_INSTALLED_OR_CLAIMED",
        };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(deps.metafile!.inputs),
      ...readdirSync("crates/ui", { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
      "scripts/engine/r16-ui-publication-probe.rs",
      "Cargo.toml",
      "Cargo.lock",
      ".cargo/config.toml",
      "rust-toolchain.toml",
      "package.json",
      "package-lock.json",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "docs/design/R16-TARGET-SOURCE-SCHEMAS.json",
    ]),
  ],
  () => files,
);
