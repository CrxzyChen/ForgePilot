import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { NativeUiPublicationReceiverV2 } from "../../studio/presentation/native-ui-publication-v2.ts";
import { NativeUiPublicationDeliveryV2 } from "../../studio/presentation/native-ui-delivery-v2.ts";
import type { NativeUiPublicationV2 } from "../../studio/contracts/native-ui-publication-v2.ts";
import type { NativeUiViewSummaryV2 } from "../../studio/contracts/native-ui-view-v2.ts";
import type { NativeUiHostReplyV2 } from "../../studio/contracts/native-ui-session-v2.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const rust = verifiedRustRegression();
const priorPath =
  "artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json";
const prior = JSON.parse(readFileSync(priorPath, "utf8"));
assert.equal(
  hashFile("target/debug/ui-runtime-v2.exe"),
  prior.cases[0].details.processBinary.sha256,
);
for (const [path, hash] of Object.entries(prior.hashes))
  if (
    path.replaceAll("\\", "/").startsWith("crates/ui/") ||
    [
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ".cargo/config.toml",
    ].includes(path)
  )
    assert.equal(hashFile(path), hash, path);
mkdirSync("artifacts/engine-functional/r16-studio-ui-session", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-studio-ui-session/run-"),
);
const root = join(out, "project");
cpSync(
  "artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio",
  root,
  { recursive: true },
);
writeFileSync(
  join(root, "scripts/ui-audio.ts"),
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.readInput('ui:activate')===1)ctx.writeField('fixture:row-000','instance:ui','/text','已激活');else if(ctx.tick===0)ctx.writeField('fixture:row-000','instance:ui','/text','已提交');}});\n",
);
const entry = join(out, "control/main.mjs");
const bundle = await build({
  stdin: {
    contents:
      "export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';",
    resolveDir: process.cwd(),
    sourcefile: "ui2-studio-probe.ts",
  },
  outfile: entry,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  metafile: true,
});
const worker = join(out, "native-session-worker/worker.js");
const workerBuild = await build({
  entryPoints: ["studio/workspace/runtime-session-worker.ts"],
  outfile: worker,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  metafile: true,
});
const installed = (await import(pathToFileURL(entry).href)) as {
  StudioCommandRegistry: typeof import("../../studio/workspace/studio-command-registry.ts").StudioCommandRegistry;
  NativeSessionHost: typeof import("../../studio/workspace/session-host-service.ts").NativeSessionHost;
};
const registry = new installed.StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve("target/debug/kernelctl.exe"),
  worldRuntimePath: resolve("target/debug/game-runtime.exe"),
  playerExecutablePath: resolve("target/debug/ai-game-player.exe"),
  uiFontPath: resolve("third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
});
const files = [entry, worker];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
const inputs = [
  ...new Set([
    ...Object.keys(bundle.metafile!.inputs),
    ...Object.keys(workerBuild.metafile!.inputs),
    "scripts/engine/check-r16-studio-ui-session.ts",
    "scripts/engine/evidence.ts",
    "studio/presentation/native-ui-publication-v2.ts",
    "studio/presentation/native-ui-delivery-v2.ts",
    "studio/electron/preload.ts",
    "studio/electron/contracts.ts",
    "studio/electron/renderer/native-ui-command-port.ts",
    "scripts/package-studio-windows.mjs",
    "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
    "target/debug/ui-runtime-v2.exe",
    ...Object.keys(rust.binaries),
    rust.report,
    priorPath,
    "package-lock.json",
    ...readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name)),
  ]),
].filter((p) => p !== "ui2-studio-probe.ts");
let summary: NativeUiViewSummaryV2;
let receiver: NativeUiPublicationReceiverV2 | undefined;
const frames: NativeUiPublicationV2[] = [];
let acknowledge = true;
let delivered: (() => void) | undefined;
registry.onNativeUiPublication((value) => {
  assert.equal(value.version, "native-ui-publication/2");
  const p = value as NativeUiPublicationV2;
  receiver!.apply(p);
  frames.push(p);
  delivered?.();
  delivered = undefined;
  if (acknowledge) registry.ackNativeUi(p.token, p.sequence);
});
const command = (name: string, args: Record<string, unknown> = {}) =>
  registry.executeNativeUi("runtime.ui." + name, args);
const request = (name: string, args: Record<string, unknown> = {}) =>
  command(name, {
    token: summary.token,
    ...args,
  }) as Promise<NativeUiHostReplyV2>;
const install = (s: NativeUiViewSummaryV2) => {
  summary = s;
  receiver?.close();
  receiver = new NativeUiPublicationReceiverV2({
    token: s.token,
    documentSha256: s.source.sha256,
    nodes: s.nodes,
    observeWork: s.observeWork,
  });
  registry.watchNativeUi(s.token);
};
const errorCode = (expected: string) => (error: unknown) =>
  (error as { code?: string }).code === expected;
try {
  await runEngineGate(
    "R16",
    "r16-game-ui-audio/1",
    "studio-ui-session",
    "ORDINARY_BUNDLED_STUDIO_UI2_SESSION_PUBLICATION_NOT_RENDERER_QUALIFICATION",
    [
      {
        id: "compiled-resource-owner-open-snapshot-and-visible-retention",
        async run() {
          await registry.executeAsync("runtime.start", {
            ticks: 1,
            continuous: false,
          });
          install(
            (await command("open_document", {
              id: "ui:main",
              viewport: [1280, 720],
            })) as NativeUiViewSummaryV2,
          );
          assert.equal(summary.version, "native-ui-view/2");
          assert.equal(summary.nodes.length, 204);
          assert.equal(summary.images.length, 1);
          const snapshot = await request("snapshot");
          assert(snapshot.publication?.reset);
          assert.equal(receiver!.size, 24);
          assert.equal(receiver!.node("row-000")?.text, "已提交");
          assert.equal(receiver!.node("row-199"), undefined);
          return {
            raw: raw("opened", { summary, snapshot }),
            retained: receiver!.size,
            sourceNodes: summary.nodes.length,
          };
        },
      },
      {
        id: "native-input-activates-sdk-and-publishes-one-changed-bound-node",
        async run() {
          const b = receiver!.node("row-000")!.clipped;
          const point = [b.x + 2, b.y + 2];
          await request("input", { event: { type: "pointer_down", point } });
          const up = await request("input", {
            event: { type: "pointer_up", point },
          });
          assert.equal(up.routed?.activated, "row-000");
          const before = frames.length;
          await registry.executeAsync("runtime.step_tick", {});
          assert.equal(receiver!.node("row-000")?.text, "已激活");
          const patch = frames.slice(before);
          assert.equal(patch.length, 1);
          assert.deepEqual(
            patch[0]!.updates.map((n) => n.id),
            ["row-000"],
          );
          assert.equal(patch[0]!.order, null);
          await assert.rejects(
            request("patch", { node: "row-000", fields: { text: "伪造" } }),
            errorCode("NATIVE_UI_STATE_AUTHORITATIVE"),
          );
          await assert.rejects(
            request("patch", { node: "title", fields: { text: "改写" } }),
            errorCode("NATIVE_UI_STATE_AUTHORITATIVE"),
          );
          return {
            raw: raw("input-commit", { up, patch }),
            activation: "row-000",
            changedBoundNodes: 1,
          };
        },
      },
      {
        id: "ordered-delivery-backpressure-wheel-focus-and-late-ack",
        async run() {
          acknowledge = false;
          let seen!: () => void;
          const deliveredFrame = new Promise<void>((r) => {
            seen = r;
          });
          delivered = seen;
          const scroll = request("scroll", { node: "list", offset: 24 * 180 });
          await deliveredFrame;
          const p = frames.at(-1)!;
          let resolved = false;
          const resize = request("resize", { viewport: [1280, 700] }).then(
            (r) => {
              resolved = true;
              return r;
            },
          );
          registry.ackNativeUi("ui-session:wrong", p.sequence);
          registry.ackNativeUi(p.token, p.sequence + 1);
          await new Promise((r) => setTimeout(r, 20));
          assert.equal(resolved, false);
          assert.equal(frames.at(-1)!.sequence, p.sequence);
          acknowledge = true;
          registry.ackNativeUi(p.token, p.sequence);
          await scroll;
          await resize;
          assert(receiver!.node("row-199"));
          assert.equal(receiver!.node("row-000"), undefined);
          await request("input", {
            event: { type: "key_down", key: "tab", shift: false },
          });
          await request("input", { event: { type: "key_up", key: "tab" } });
          assert.equal(receiver!.focus, "row-000");
          assert(receiver!.node("row-000"));
          return {
            raw: raw("ordered", frames),
            lateWrongAckIgnored: true,
            sourceOrderPreserved: true,
          };
        },
      },
      {
        id: "source-and-image-physical-revalidation-rejects-stale-catalog",
        async run() {
          const old = summary.token;
          await command("close", { token: old });
          receiver?.close();
          receiver = undefined;
          registry.watchNativeUi(old, false);
          const path = join(root, "ui/main.ui.json"),
            text = readFileSync(path);
          writeFileSync(path, Buffer.concat([text, Buffer.from(" ")]));
          try {
            await assert.rejects(
              command("open_document", {
                id: "ui:main",
                viewport: [1280, 720],
              }),
              errorCode("NATIVE_UI_SOURCE_CHANGED"),
            );
          } finally {
            writeFileSync(path, text);
          }
          const catalog = (await command(
            "documents",
          )) as import("../../studio/contracts/compiled-project.ts").NativeUiCatalog;
          const imagePath = join(
            root,
            catalog.resourcesV2!.sources[0]!.projectPath,
          );
          const original = readFileSync(imagePath),
            changed = Buffer.from(original);
          changed[changed.length - 1] ^= 1;
          writeFileSync(imagePath, changed);
          try {
            await assert.rejects(
              command("open_document", {
                id: "ui:main",
                viewport: [1280, 720],
              }),
              errorCode("NATIVE_UI_IMAGE_HASH_MISMATCH"),
            );
          } finally {
            writeFileSync(imagePath, original);
          }
          assert.equal(await command("current"), null);
          install(
            (await command("open_document", {
              id: "ui:main",
              viewport: [1280, 720],
            })) as NativeUiViewSummaryV2,
          );
          await request("snapshot");
          await assert.rejects(
            command("snapshot", { token: old }),
            errorCode("NATIVE_UI_SESSION_STALE"),
          );
          assert.notEqual(summary.token, old);
          return {
            staleSourceRejected: true,
            staleImageRejected: true,
            oldTokenRejected: true,
          };
        },
      },
      {
        id: "stop-cancels-unacknowledged-publication-and-reopen-requires-reset",
        async run() {
          acknowledge = false;
          const sent = new Promise<void>((r) => {
            delivered = r;
          });
          const pending = request("resize", { viewport: [1200, 720] });
          const rejected = assert.rejects(pending);
          await sent;
          await registry.executeAsync("runtime.stop", {});
          await rejected;
          acknowledge = true;
          assert.equal(await command("current"), null);
          await registry.executeAsync("runtime.start", {
            ticks: 1,
            continuous: false,
          });
          install(
            (await command("open_document", {
              id: "ui:main",
              viewport: [1280, 720],
            })) as NativeUiViewSummaryV2,
          );
          const count = frames.length;
          await request("patch", { node: "menu", fields: { enabled: false } });
          assert.equal(
            frames.length,
            count,
            "Drop deltas until watcher receives a reset.",
          );
          await request("snapshot");
          assert.equal(frames.length, count + 1);
          assert.equal(receiver!.node("menu")?.enabled, false);
          return {
            pendingCancelled: true,
            newToken: summary.token,
            resetBeforeDeltas: true,
          };
        },
      },
      {
        id: "superseded-opening-and-world-replacement-revoke-ui2-token",
        async run() {
          const old = summary.token;
          const first = command("open_document", {
            id: "ui:main",
            viewport: [1280, 720],
          }).then(
            () => ({ code: "unexpected-success" }),
            (error) => ({ code: (error as { code: string }).code }),
          );
          const second = command("open_document", {
            id: "ui:main",
            viewport: [1280, 720],
          });
          assert.equal((await first).code, "NATIVE_UI_SESSION_STALE");
          install((await second) as NativeUiViewSummaryV2);
          await request("snapshot");
          await assert.rejects(
            command("snapshot", { token: old }),
            errorCode("NATIVE_UI_SESSION_STALE"),
          );
          const before = (await registry.executeAsync("runtime.read_state", {}))
            .data as import("../../studio/workspace/workspace-types.ts").RuntimeSessionSummary;
          const token = summary.token;
          const transition = await registry.executeAsync(
            "runtime.switch_scene",
            {
              sceneId: "scene:next",
              sessionId: before.sessionId,
              generation: before.generation,
              expectedTick: before.tick,
            },
          );
          assert.equal(await command("current"), null);
          await assert.rejects(
            command("snapshot", { token }),
            errorCode("NATIVE_UI_SESSION_STALE"),
          );
          install(
            (await command("open_document", {
              id: "ui:main",
              viewport: [1280, 720],
            })) as NativeUiViewSummaryV2,
          );
          await request("snapshot");
          return {
            raw: raw("superseded", { transition, token, current: summary }),
            supersededOpenRejected: true,
            worldReplacementRevokesUi: true,
          };
        },
      },
      {
        id: "publication-delivery-retirement-and-abort-release-one-slot",
        async run() {
          const received: NativeUiPublicationV2[] = [];
          const port = new NativeUiPublicationDeliveryV2((p) =>
            received.push(p),
          );
          const p = frames.at(-1)!;
          const abort = new AbortController();
          port.watch(p.token);
          const promise = port.push(p, abort.signal);
          assert.equal(port.work.inFlight, 1);
          const rejected = assert.rejects(
            Promise.resolve(promise),
            errorCode("NATIVE_UI_DELIVERY_RETIRED"),
          );
          abort.abort();
          await rejected;
          assert.equal(port.work.inFlight, 0);
          const next = port.push(p, new AbortController().signal);
          const retired = assert.rejects(
            Promise.resolve(next),
            errorCode("NATIVE_UI_DELIVERY_RETIRED"),
          );
          port.watch("ui-session:replacement");
          await retired;
          assert.equal(port.work.inFlight, 0);
          return {
            delivered: received.length,
            postCloseInFlight: port.work.inFlight,
          };
        },
      },
    ],
    inputs,
    () => files,
  );
} finally {
  acknowledge = true;
  await registry.executeAsync("runtime.stop", {}).catch(() => {});
  receiver?.close();
  registry.dispose();
  await installed.NativeSessionHost.shutdownIdleWorkers();
}
