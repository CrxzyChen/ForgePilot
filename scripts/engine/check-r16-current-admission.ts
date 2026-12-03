import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { NativeUiHost } from "../../studio/runtime-host/native-ui-host.ts";
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";
import { createUiAudioFixture } from "./ui-audio-fixture.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const base = "artifacts/engine-functional/r16-current-admission";
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, "run-")),
  files: string[] = [];
const runtime = resolve("target/debug/game-runtime.exe"),
  uiRuntime = resolve("target/debug/ui-runtime.exe");
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-current-admission.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const tree = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
let fixture: ReturnType<typeof createUiAudioFixture>;
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return value;
}
function errorValue(error: unknown) {
  assert(error instanceof Error);
  return {
    name: error.name,
    message: error.message,
    code: "code" in error ? error.code : null,
  };
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "current-admission",
  "CURRENT_SOURCE_PREPARATION_NOT_P84_FORMAL_OR_WINDOW_AUDIO_ACCEPTANCE",
  [
    {
      id: "fresh-full-fixture-sdk-types-and-template-closure",
      run() {
        fixture = createUiAudioFixture(out);
        files.push(...fixture.files);
        assert.equal(fixture.document.nodes.length, 203);
        assert.equal(
          fixture.document.nodes.filter((n) => n.kind === "button").length,
          200,
        );
        assert.equal(fixture.definition.command.audio!.voices.length, 32);
        assert.equal(fixture.resources.length, 4);
        for (const resource of fixture.resources)
          assert.equal(
            hashFile(join(fixture.root, resource.projectPath)),
            resource.sourceHash,
          );
        assert.equal(
          readFileSync(join(fixture.root, "scripts/game-sdk.d.ts"), "utf8"),
          readFileSync("sdk/game-sdk/game-sdk.d.ts", "utf8"),
        );
        const typed = spawnSync(
          process.execPath,
          [
            resolve("node_modules/typescript/bin/tsc"),
            "--noEmit",
            "--strict",
            "--skipLibCheck",
            "--target",
            "es2022",
            "--module",
            "commonjs",
            join(fixture.root, "scripts/game-sdk.d.ts"),
            join(fixture.root, "scripts/ui-audio.ts"),
          ],
          { encoding: "utf8", windowsHide: true, timeout: 30000 },
        );
        raw("sdk-types", {
          exit: typed.status,
          error: typed.error?.message,
          stdout: typed.stdout,
          stderr: typed.stderr,
        });
        assert.equal(typed.status, 0, typed.stdout + typed.stderr);
        assert(!typed.error);
        const references = [];
        for (const skill of fixture.files.filter((p) =>
          p.endsWith("SKILL.md"),
        )) {
          for (const link of readFileSync(skill, "utf8").matchAll(
            /\]\(((?:references\/|\.\.\/)[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            const target = resolve(dirname(skill), link[1]!);
            assert(existsSync(target), target);
            references.push({ skill, target, sha256: hashFile(target) });
          }
        }
        assert(references.length >= 11);
        return raw("fixture", {
          root: fixture.root,
          revision: fixture.definition.command.project_revision,
          manifest: fixture.manifest.version,
          nodes: 203,
          listItems: 200,
          voices: 32,
          sharedClips: fixture.resources,
          references,
          scope:
            "Compiler and installed SDK only; no layout virtualization or audible-output claim.",
        });
      },
    },
    {
      id: "current-compiler-rejects-invalid-selections-bindings-resources-and-permission-shape",
      run() {
        const rows: unknown[] = [];
        const expectedCodes: Record<string, string> = {
          "unknown-manifest": "NATIVE_PROJECT_VERSION",
          "unavailable-target-manifest": "NATIVE_PROJECT_VERSION",
          "unknown-backend": "NATIVE_PROJECT_FIELD_UNKNOWN",
          "wildcard-permission": "NATIVE_PROJECT_INVALID",
          "unknown-ui-selection": "NATIVE_UI_CATALOG_INVALID",
          "unavailable-target-ui": "NATIVE_UI_CATALOG_INVALID",
          "unknown-audio-selection": "NATIVE_AUDIO_INVALID",
          "unavailable-target-audio": "NATIVE_AUDIO_INVALID",
          "escaped-ui-source": "NATIVE_UI_CATALOG_INVALID",
          "unknown-button": "NATIVE_UI_CATALOG_INVALID",
          "unknown-action": "NATIVE_UI_CATALOG_INVALID",
          "duplicate-binding": "NATIVE_UI_CATALOG_INVALID",
          "text-reservation": "NATIVE_UI_STATE_INVALID",
          "unavailable-target-document": "NATIVE_UI_CATALOG_INVALID",
          "unknown-audio-binding": "NATIVE_AUDIO_INVALID",
          "duplicate-voice": "NATIVE_AUDIO_INVALID",
          "resource-hash": "NATIVE_RESOURCE_HASH_MISMATCH",
          "escaped-audio-resource": "NATIVE_RESOURCE_ENTRY",
        };
        const negative = (
          name: string,
          path: string,
          address: Array<string | number>,
          replacement: unknown,
          append = false,
        ) => {
          const full = join(fixture.root, path),
            before = readFileSync(full),
            value = JSON.parse(before.toString());
          let target: unknown = value;
          for (const part of address.slice(0, -1)) {
            assert(target !== null && typeof target === "object");
            target = (target as Record<string | number, unknown>)[part];
          }
          assert(target !== null && typeof target === "object");
          const record = target as Record<string | number, unknown>;
          const key = address.at(-1)!;
          if (append) {
            const array = record[key];
            assert(Array.isArray(array));
            array.push(replacement);
          } else record[key] = replacement;
          const input = raw("negative-input-" + name, { path, value });
          try {
            writeFileSync(full, JSON.stringify(value));
            let observed: unknown;
            try {
              prepareNativeProjectDefinition(fixture.root);
            } catch (error) {
              observed = error;
            }
            assert(observed, name + " unexpectedly admitted");
            assert.equal(errorValue(observed).code, expectedCodes[name], name);
            rows.push({ name, input, error: errorValue(observed) });
          } finally {
            writeFileSync(full, before);
          }
        };
        negative(
          "unknown-manifest",
          "scripts/runtime.json",
          ["version"],
          "game-project/99",
        );
        negative(
          "unavailable-target-manifest",
          "scripts/runtime.json",
          ["version"],
          "game-project/10",
        );
        negative(
          "unknown-backend",
          "scripts/runtime.json",
          ["backend"],
          "node",
        );
        negative(
          "wildcard-permission",
          "scripts/runtime.json",
          ["systems", 0, "writable"],
          "*",
        );
        negative(
          "unknown-ui-selection",
          "scripts/runtime.json",
          ["ui", "version"],
          "native-ui-catalog/unknown",
        );
        negative(
          "unavailable-target-ui",
          "scripts/runtime.json",
          ["ui", "version"],
          "native-ui-catalog/5",
        );
        negative(
          "unknown-audio-selection",
          "scripts/runtime.json",
          ["audio", "version"],
          "native-scene-audio/unknown",
        );
        negative(
          "unavailable-target-audio",
          "scripts/runtime.json",
          ["audio", "version"],
          "native-scene-audio/2",
        );
        negative(
          "escaped-ui-source",
          "scripts/runtime.json",
          ["ui", "source"],
          "../outside.json",
        );
        negative(
          "unknown-button",
          "ui/catalog.json",
          ["documents", 0, "bindings", 0, "node"],
          "missing",
        );
        negative(
          "unknown-action",
          "ui/catalog.json",
          ["documents", 0, "bindings", 0, "action"],
          "input:missing",
        );
        negative(
          "duplicate-binding",
          "ui/catalog.json",
          ["documents", 0, "bindings"],
          { node: "row-000", action: "ui:activate" },
          true,
        );
        negative(
          "text-reservation",
          "ui/catalog.json",
          ["documents", 0, "stateBindings", 0, "maxTextBytes"],
          1,
        );
        negative(
          "unavailable-target-document",
          "ui/main.ui.json",
          ["version"],
          "native-ui-document/2",
        );
        negative(
          "unknown-audio-binding",
          "audio/voices.json",
          ["version"],
          "native-audio-bindings/unknown",
        );
        negative(
          "duplicate-voice",
          "audio/voices.json",
          ["voices"],
          {
            id: "voice:neutral-00",
            key: { object: "fixture:voice-0", component: "instance:audio" },
          },
          true,
        );
        negative(
          "resource-hash",
          "assets/native-resources.json",
          ["resources", 0, "sourceHash"],
          "0".repeat(64),
        );
        negative(
          "escaped-audio-resource",
          "assets/native-resources.json",
          ["resources", 0, "projectPath"],
          "../outside.wav",
        );
        assert.equal(
          prepareNativeProjectDefinition(fixture.root).command.project_revision,
          fixture.definition.command.project_revision,
        );
        return raw("compiler-negatives", {
          rows,
          restoredRevision: fixture.definition.command.project_revision,
        });
      },
    },
    {
      id: "actual-ui-kernel-source-layout-hit-and-negative-documents",
      async run() {
        const options = { executable: uiRuntime, projectRoot: fixture.root };
        const opened = await NativeUiHost.openSource(
          options,
          "ui/main.ui.json",
          [1280, 720],
          hashFile(join(fixture.root, "ui/main.ui.json")),
        );
        let snapshot;
        try {
          snapshot = await opened.host.snapshot();
          assert.equal(snapshot.nodes.length, 203);
          const rows = snapshot.nodes as Array<{
            id: string;
            clipped: { width: number; height: number };
          }>;
          assert.equal(
            rows.filter(
              (n) =>
                n.id.startsWith("row-") &&
                n.clipped.width > 0 &&
                n.clipped.height > 0,
            ).length,
            20,
          );
          assert.equal(
            (
              await opened.host.input({
                type: "pointer_down",
                point: [60, 110],
              })
            ).routed.consumed,
            true,
          );
          assert.equal(
            (await opened.host.input({ type: "pointer_up", point: [60, 110] }))
              .routed.activated,
            "row-000",
          );
        } finally {
          await opened.host.dispose();
          assert.equal(opened.host.residency.childProcesses, 0);
        }
        const rows = [];
        const mutations: Array<
          [string, (value: typeof fixture.document) => void]
        > = [
          [
            "duplicate-node",
            (d) => {
              d.nodes[4]!.id = d.nodes[3]!.id;
            },
          ],
          [
            "unknown-parent",
            (d) => {
              d.nodes[3]!.parent = "missing";
            },
          ],
          [
            "parent-after-child",
            (d) => {
              d.nodes[3]!.parent = d.nodes[4]!.id;
            },
          ],
          [
            "negative-width",
            (d) => {
              d.nodes[3]!.offsets = [30, 0, 0, 24];
            },
          ],
          [
            "nonfinite-geometry",
            (d) => {
              d.nodes[3]!.offsets[0] = Infinity;
            },
          ],
          [
            "text-budget",
            (d) => {
              d.nodes[1]!.text = "中".repeat(22000);
            },
          ],
          [
            "unavailable-document2",
            (d) => {
              d.version = "native-ui-document/2";
            },
          ],
        ];
        for (const [name, mutate] of mutations) {
          const document = structuredClone(fixture.document);
          mutate(document);
          raw("ui-input-" + name, document);
          let observed: unknown;
          try {
            const unexpected = await NativeUiHost.open(
              options,
              document,
              [1280, 720],
            );
            await unexpected.dispose();
          } catch (error) {
            observed = error;
          }
          assert(observed, name + " unexpectedly admitted");
          assert.equal(errorValue(observed).code, "NATIVE_UI_SOURCE", name);
          rows.push({ name, error: errorValue(observed) });
        }
        return raw("ui-kernel", {
          source: opened.source,
          snapshot,
          negatives: rows,
          scope:
            "Actual headless UI kernel only. 203 retained nodes are not target visible-set virtualization; no DPI/window/font qualification.",
        });
      },
    },
    {
      id: "ordinary-sdk-commits-ui-and-voices-denied-writer-discards-tick",
      async run() {
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          observe: true,
          componentObservation: "presentation-components/4",
        });
        let committed;
        try {
          const receipt = await session.advance([[]]);
          assert.equal(receipt.failure, null);
          committed = await session.checkpoint();
          const components = (
            committed as {
              components: Array<
                [
                  { object: string; component: string },
                  { value: Record<string, unknown> },
                ]
              >;
            }
          ).components;
          assert.equal(
            components.find(([key]) => key.object === "fixture:row-000")![1]
              .value.text,
            "当前 Tick 0",
          );
          const voices = components.filter(
            ([key]) => key.component === "instance:audio",
          );
          assert.equal(voices.length, 32);
          assert(voices.every(([, c]) => c.value.playing === true));
          raw("committed", { receipt, checkpoint: committed });
        } finally {
          await session.close();
        }
        const manifestPath = join(fixture.root, "scripts/runtime.json"),
          original = readFileSync(manifestPath),
          deniedManifest = JSON.parse(original.toString());
        deniedManifest.systems[0].writable =
          deniedManifest.systems[0].writable.filter(
            (key: { object: string }) => key.object !== "fixture:row-000",
          );
        raw("denied-manifest", deniedManifest);
        try {
          writeFileSync(manifestPath, JSON.stringify(deniedManifest));
          const denied = await NativeProjectSession.open(
            fixture.root,
            runtime,
            {
              observe: true,
              componentObservation: "presentation-components/4",
            },
          );
          try {
            const before = await denied.checkpoint();
            denied.takeUiStateChanges();
            const receipt = await denied.advance([[]]);
            assert(receipt.failure);
            assert.equal(receipt.failure.code, "SDK_SYSTEM_FAILED");
            assert.equal(receipt.failure.detail, "SDK_WRITE_DENIED");
            const after = await denied.checkpoint();
            assert.deepEqual(after, before);
            assert.equal(denied.takeUiStateChanges(), undefined);
            return raw("permission-rollback", {
              receipt,
              before,
              after,
              scope:
                "Failed authoritative Tick discards pending UI and all32 audio controls. No audio device was started and no external-I/O rollback is claimed.",
            });
          } finally {
            await denied.close();
          }
        } finally {
          writeFileSync(manifestPath, original);
        }
      },
    },
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    ...nativeRuntimeEvidenceSources(),
    ...tree("templates"),
    runtime,
    uiRuntime,
    "node_modules/typescript/lib/typescript.js",
    "node_modules/typescript/package.json",
    "docs/design/R16-GAME-UI-AUDIO-CONTRACT.json",
  ],
  () => files,
);
