import { nativeMcpClient } from "../r10/native-mcp-client.ts";
import assert from "node:assert/strict";
import {
  copyFileSync,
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
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

// Exercise actual bundled control and Worker entries, with no source-mode path defaults.
const rust = verifiedRustRegression();
const priorPath =
  "artifacts/engine-functional/R16/project10-ui-delivery/run-Y4ZhJt/result.json";
const prior = JSON.parse(readFileSync(priorPath, "utf8"));
assert.equal(prior.status, "PASS");
assert.equal(prior.cases.length, 5);
for (const [path, hash] of Object.entries(prior.artifactHashes))
  assert.equal(hashFile(path), hash, path);
const base = resolve("artifacts/engine-functional/r16-studio-ui-backend");
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, "run-"));
const root = join(out, "project");
cpSync(
  "artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio",
  root,
  { recursive: true },
);
const font = join(out, "NotoSansSC.ttf");
copyFileSync("third-party/ai-game-sans-sc/AIGameSansSC.ttf", font);
const backend = {
  imageInspectorExecutable: resolve("target/debug/ai-game-player.exe"),
  uiFontPath: font,
};
const runtime = resolve("target/debug/game-runtime.exe");
const files: string[] = [font];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
const controlPath = join(out, "control/main.mjs");
const control = await build({
  stdin: {
    contents: [
      "export { NativeStudioRuntime } from './studio/workspace/runtime-control-service.ts';",
      "export { NativeSessionHost } from './studio/workspace/session-host-service.ts';",
      "export { NativeProjectSession } from './studio/workspace/project-session-service.ts';",
      "export { runNativeProjectTest } from './studio/workspace/runtime-project-test-service.ts';",
      "export { PlayerSaveStore } from './studio/runtime-host/player-save-store.ts';",
      "export { createNativePlayerPackagePreparer } from './studio/workspace/player-build-service.ts';",
    ].join("\n"),
    resolveDir: process.cwd(),
    sourcefile: "studio-backend-probe.ts",
  },
  outfile: controlPath,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  metafile: true,
});
const workerPath = join(out, "native-session-worker/worker.js");
const worker = await build({
  entryPoints: ["studio/workspace/runtime-session-worker.ts"],
  outfile: workerPath,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  metafile: true,
});
const serverPath = join(out, "engine-mcp/server.mjs");
const server = await build({
  entryPoints: ["studio/server/engine-mcp-server.ts"],
  outfile: serverPath,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  metafile: true,
});
files.push(controlPath, workerPath, serverPath);
const installed = (await import(pathToFileURL(controlPath).href)) as {
  runNativeProjectTest: typeof import("../../studio/workspace/runtime-project-test-service.ts").runNativeProjectTest;
  PlayerSaveStore: typeof import("../../studio/runtime-host/player-save-store.ts").PlayerSaveStore;
  NativeStudioRuntime: typeof import("../../studio/workspace/runtime-control-service.ts").NativeStudioRuntime;
  NativeProjectSession: typeof import("../../studio/workspace/project-session-service.ts").NativeProjectSession;
  NativeSessionHost: typeof import("../../studio/workspace/session-host-service.ts").NativeSessionHost;
  createNativePlayerPackagePreparer: typeof import("../../studio/workspace/player-build-service.ts").createNativePlayerPackagePreparer;
};
const actor = { object: "fixture:row-000", component: "instance:ui" };
const code = (expected: string) => (error: unknown) =>
  (error as { code?: string }).code === expected;
const project = {
  id: "fixture:ui2-project",
  name: "UI2 deployment",
  version: "1",
};
const inputs = [
  ...new Set([
    ...Object.keys(control.metafile!.inputs),
    ...Object.keys(worker.metafile!.inputs),
    ...Object.keys(server.metafile!.inputs),
    "scripts/r10/native-mcp-client.ts",
    "scripts/engine/check-r16-studio-ui-backend.ts",
    "scripts/engine/evidence.ts",
    "scripts/r10/architecture-rust-regression.ts",
    "studio/electron/main.ts",
    "studio/workspace/studio-command-registry.ts",
    "studio/server/engine-mcp-server.ts",
    "studio/workspace/studio-game-build-service.ts",
    "scripts/package-studio-windows.mjs",
    "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
    "package.json",
    "package-lock.json",
    runtime,
    backend.imageInspectorExecutable,
    priorPath,
    rust.report,
  ]),
].filter((p) => p !== "studio-backend-probe.ts");
const sceneRoot = join(out, "scene-project");
cpSync(root, sceneRoot, { recursive: true });
const manifest = JSON.parse(
  readFileSync(join(sceneRoot, "scripts/runtime.json"), "utf8"),
);
manifest.persistence = "native-persistence-mailbox/2";
writeFileSync(
  join(sceneRoot, "scripts/runtime.json"),
  JSON.stringify(manifest),
);
writeFileSync(
  join(sceneRoot, "scripts/next.json"),
  JSON.stringify({ ...manifest, seed: 123 }),
);
writeFileSync(
  join(sceneRoot, "scripts/scenes.json"),
  JSON.stringify({
    version: "native-scene-catalog/1",
    scenes: { "scene:next": { manifest: "scripts/next.json" } },
  }),
);
writeFileSync(
  join(sceneRoot, "scripts/ui-audio.ts"),
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene?.('scene:next');}});\n",
);
mkdirSync(join(root, "tests"), { recursive: true });
writeFileSync(
  join(root, "tests/ui2.test.json"),
  JSON.stringify({
    version: "native-project-test/1",
    ticks: 1,
    seed: 0,
    inputs: [{ tick: 0, action: "ui:activate", phase: "value", value: 1 }],
    assertions: [
      {
        id: "assert:ui-label",
        tick: 1,
        target: {
          objectId: actor.object,
          componentId: actor.component,
          field: "text",
        },
        operator: "equals",
        expected: "已激活",
      },
    ],
  }),
);
const fixtureFiles = [root, sceneRoot].flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name)),
);
inputs.push(...fixtureFiles);
try {
  await runEngineGate(
    "R16",
    "r16-game-ui-audio/1",
    "studio-ui-backend",
    "BUNDLED_CONTROL_WORKER_AND_EXPORT_RESOURCE_COMPOSITION_NOT_UI_PRESENTATION_QUALIFICATION",
    [
      {
        id: "bundled-open-rejects-absent-explicit-font-or-decoder",
        async run() {
          await assert.rejects(
            installed.NativeProjectSession.open(root, runtime),
            code("NATIVE_UI_BACKEND_UNAVAILABLE"),
          );
          await assert.rejects(
            installed.NativeProjectSession.open(root, runtime, {
              compilerBackend: {
                imageInspectorExecutable: backend.imageInspectorExecutable,
              },
            }),
            code("NATIVE_UI_BACKEND_UNAVAILABLE"),
          );
          await assert.rejects(
            installed.NativeSessionHost.open(root, runtime, {
              compilerBackend: {
                ...backend,
                uiFontPath: join(out, "missing.ttf"),
              },
            }),
            code("NATIVE_UI_BACKEND_UNAVAILABLE"),
          );
          return { negatives: 3, sourceFallback: false };
        },
      },
      {
        id: "bundled-project-open-input-checkpoint-restore-and-backend-revalidation",
        async run() {
          const options = {
            compilerBackend: { ...backend },
            observe: true,
            render: true,
          };
          const session = await installed.NativeProjectSession.open(
            root,
            runtime,
            options,
          );
          try {
            // Changing caller-owned options cannot redirect the already-installed backend.
            options.compilerBackend.uiFontPath = join(out, "missing.ttf");
            assert.equal(session.uiCatalog?.version, "native-ui-catalog/5");
            await session.advance([
              [{ action: "ui:activate", phase: "value", value: 1 }],
            ]);
            const observation = session.observe([actor]);
            assert.equal(
              (observation.components[0]!.component!.value as { text: string })
                .text,
              "已激活",
            );
            const saved = await session.checkpoint();
            const store = new installed.PlayerSaveStore(
              join(out, "saves"),
              project.id,
            );
            assert.equal(
              (await session.savePersistent(store, "ui2")).status,
              "saved",
            );
            await session.advance([[]]);
            await session.restore(saved);
            assert.equal(session.tick, 1);
            await session.advance([[]]);
            assert.equal(
              (await session.loadPersistent(store, "ui2")).status,
              "loaded",
            );
            assert.equal(session.tick, 1);
            const original = readFileSync(font),
              corrupt = Buffer.from(original);
            corrupt[100] ^= 1;
            writeFileSync(font, corrupt);
            try {
              await assert.rejects(
                session.restore(saved),
                code("NATIVE_UI_FONT_CHANGED"),
              );
            } finally {
              writeFileSync(font, original);
            }
            await session.restore(saved);
            return {
              raw: raw("direct-session", {
                observation,
                saved,
                tick: session.tick,
              }),
              restoredTick: 1,
              changedFontRejected: true,
            };
          } finally {
            await session.close();
          }
        },
      },
      {
        id: "bundled-worker-sdk-scene-replacement-retains-installed-backend",
        async run() {
          const host = await installed.NativeSessionHost.open(
            sceneRoot,
            runtime,
            { compilerBackend: backend, observe: true, render: true },
          );
          try {
            const before = host.identity;
            const receipt = await host.advancePersistent([[]]);
            assert.equal(receipt.status, "replaced");
            assert.equal(receipt.persistence[0]?.status, "switched");
            assert.notEqual(host.identity?.session, before?.session);
            assert.equal(host.selectedSceneId, "scene:next");
            assert.equal(host.seed, 123);
            assert.equal(host.uiCatalog?.version, "native-ui-catalog/5");
            const saved = await host.checkpoint();
            await host.restore(saved);
            assert.equal(host.tick, 0);
            return {
              raw: raw("sdk-scene", { before, receipt, after: host.identity }),
              actualSceneReplacement: true,
            };
          } finally {
            await host.close();
          }
        },
      },
      {
        id: "ordinary-bundled-studio-control-worker-start-switch-restart-and-close",
        async run() {
          const publications: unknown[] = [];
          const studio = new installed.NativeStudioRuntime(
            root,
            runtime,
            (s) => publications.push(s),
            undefined,
            backend,
          );
          try {
            await studio.execute("runtime.start", {
              ticks: 1,
              continuous: false,
            });
            assert.equal(studio.uiDocuments().version, "native-ui-catalog/5");
            const before = studio.summary();
            assert.equal(before.tick, 1);
            assert.notEqual(before.status, "failed");
            const transition = await studio.execute("runtime.switch_scene", {
              sceneId: "scene:next",
              sessionId: before.sessionId,
              generation: before.generation,
              expectedTick: before.tick,
            });
            assert.notEqual(studio.summary().sessionId, before.sessionId);
            assert.equal(studio.uiDocuments().version, "native-ui-catalog/5");
            await studio.execute("runtime.restart", {
              ticks: 1,
              continuous: false,
            });
            assert.equal(studio.summary().tick, 1);
            const trace = await studio.execute("runtime.read_trace", {
              components: [actor],
            });
            await studio.stop();
            assert.equal(studio.summary().status, "stopped");
            return {
              raw: raw("studio-worker", { transition, trace, publications }),
              actualWorker: true,
              renderer: "NOT_RUN",
            };
          } finally {
            await studio.stop();
          }
        },
      },
      {
        id: "bundled-project-test-runner-uses-installed-resources",
        async run() {
          const report = await installed.runNativeProjectTest(
            root,
            runtime,
            "tests/ui2.test.json",
            new AbortController().signal,
            backend,
          );
          assert.equal(report.status, "completed");
          assert.equal(report.assertions.length, 1);
          assert.equal(report.assertions[0]?.status, "passed");
          return { raw: raw("project-test", report) };
        },
      },
      {
        id: "ordinary-bundled-mcp-start-and-project-test-use-host-resources",
        async run() {
          const mcp = nativeMcpClient(root, undefined, process.execPath, {
            command: process.execPath,
            args: [serverPath, "--project", root],
            env: { AIGAME_STUDIO_UI_FONT: font },
          });
          try {
            const started = await mcp.call<{ tick: number }>(
              "runtime.step_tick",
              {},
            );
            assert.equal(started.tick, 1);
            const catalog = await mcp.call<{ version: string }>(
              "runtime.ui.documents",
              {},
            );
            assert.equal(catalog.version, "native-ui-catalog/5");
            const tested = await mcp.call<{ testRunId: string }>("test.run", {
              path: "tests/ui2.test.json",
            });
            const detail = await mcp.call<{
              result: { status: string; assertions: { status: string }[] };
            }>("test.result", { id: tested.testRunId });
            assert.equal(detail.result.status, "completed");
            assert.equal(detail.result.assertions[0]?.status, "passed");
            await mcp.call("runtime.stop", {});
            return {
              raw: raw("mcp", { started, catalog, tested, detail }),
              actualMcpProcess: true,
            };
          } finally {
            await mcp.close();
          }
        },
      },
      {
        id: "bundled-export-installs-fixed-presentation-and-explicit-backend",
        run() {
          const options = { ...backend };
          const prepare = installed.createNativePlayerPackagePreparer(options);
          options.uiFontPath = join(out, "missing.ttf");
          const result = prepare(
            root,
            project,
            "scenes/main.game.json",
            "test",
          );
          assert.equal(
            result.payload.runtime.native.version,
            "native-player/16",
          );
          assert.throws(
            () =>
              installed.createNativePlayerPackagePreparer()(
                root,
                project,
                "scenes/main.game.json",
                "test",
              ),
            code("NATIVE_UI_BACKEND_UNAVAILABLE"),
          );
          return {
            raw: raw("export", result),
            version: result.payload.runtime.native.version,
            missingBackendRejected: true,
          };
        },
      },
    ],
    inputs,
    () => files,
  );
} finally {
  await installed.NativeSessionHost.shutdownIdleWorkers();
}
