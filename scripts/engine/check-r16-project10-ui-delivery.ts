import { createControllerProjectFixture } from "./controller-project-fixture.ts";
import type { SceneObjectDocument } from "../../studio/contracts/scene-documents.ts";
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
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { compileNativePlayerPackage } from "../../studio/compiler/native-player-package.ts";
import { prepareNativePlayerPackage } from "../../studio/workspace/player-build-service.ts";
import { validatePlayerPresentation } from "../../studio/presentation/player-preflight.ts";
import {
  inspectGameRuntimeSelection,
  componentRuntimeSupport,
} from "../../studio/capabilities/runtime-support.ts";
import { assertGameSdkProject } from "../../studio/compiler/game-sdk-contract.ts";
import { nativeUiDelivery } from "../../studio/compiler/native-ui-delivery.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const rust = verifiedRustRegression();
mkdirSync("artifacts/engine-functional/r16-project10-ui-delivery", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-project10-ui-delivery/run-"),
);
const binary = join(out, "ai-game-player.exe");
copyFileSync("target/debug/ai-game-player.exe", binary);
assert.equal(
  hashFile(binary),
  rust.binaries["target/debug/ai-game-player.exe"],
);
const backend = {
  imageInspectorExecutable: binary,
  uiFontPath: resolve("third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
};
const artifacts = [binary];
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  artifacts.push(path);
  return path;
}
function command(name: string, args: string[], expected = 0) {
  const result = spawnSync(args[0]!, args.slice(1), {
    encoding: "utf8",
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const path = raw(name, {
    command: args,
    exit: result.status,
    error: result.error?.message,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert.equal(result.status, expected, result.stdout + result.stderr);
  assert(!result.error);
  return { path, result };
}
let fixture: ReturnType<typeof createUiAudioTargetFixture>;
let definition: ReturnType<typeof prepareNativeProjectDefinition>;
let single: ReturnType<typeof prepareNativePlayerPackage>;
const project = {
  id: "fixture:ui2-project",
  name: "UI2 project10",
  version: "1",
};
function put(path: string, value: unknown) {
  const file = join(fixture.root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n",
  );
  return file;
}
const inputs = [
  "scripts/engine/check-r16-project10-ui-delivery.ts",
  "scripts/engine/ui-audio-target-fixture.ts",
  "scripts/engine/ui-audio-fixture.ts",
  "scripts/engine/controller-project-fixture.ts",
  ...readdirSync("studio/compiler")
    .filter((n) => n.endsWith(".ts"))
    .map((n) => "studio/compiler/" + n),
  "studio/capabilities/runtime-support.ts",
  "studio/contracts/compiled-project.ts",
  "studio/contracts/native-ui-resources-v2.ts",
  "studio/resource-validation/native-render-policy.ts",
  "studio/workspace/player-build-service.ts",
  "studio/presentation/player-preflight.ts",
  "sdk/game-sdk/game-sdk.d.ts",
  "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
  rust.report,
];
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "project10-ui-delivery",
  "COMPILER_AND_PLAYER_UI_ONLY_DELIVERY_NOT_OS_WINDOW_QUALIFICATION",
  [
    {
      id: "ordinary-project10-catalog5-source-sdk-and-native-admission",
      run() {
        fixture = createUiAudioTargetFixture(out, false);
        const manifest = fixture.manifest;
        delete manifest.audio;
        fixture.scene.objects = fixture.scene.objects.filter(
          (o: SceneObjectDocument) =>
            !o.components.some((c) => c.type.startsWith("audio:")),
        );
        const ids = new Set(
          fixture.scene.objects.map((o: SceneObjectDocument) => o.id),
        );
        manifest.systems[0].writable = manifest.systems[0].writable.filter(
          (k: { object: string }) => ids.has(k.object),
        );
        put(manifest.scene, fixture.scene);
        put("scripts/runtime.json", manifest);
        put("assets/native-resources.json", {
          version: "native-resource-catalog/3",
          resources: [fixture.imageResource],
        });
        put("input/actions.json", {
          version: "input-actions/1",
          actions: [{ id: "ui:activate", bindings: ["Enter"] }],
        });
        put(
          "scripts/ui-audio.ts",
          `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('fixture:row-000','instance:ui','/text',ctx.readInput('ui:activate')===1?'已激活':'已提交');}});\n`,
        );
        assertGameSdkProject(fixture.root);
        assert.equal(
          inspectGameRuntimeSelection(fixture.root).problem,
          undefined,
        );
        assert.equal(
          componentRuntimeSupport(fixture.root)("ui:state").state,
          "available",
        );
        assert.equal(
          readFileSync(join(fixture.root, "scripts/game-sdk.d.ts"), "utf8"),
          readFileSync("sdk/game-sdk/game-sdk.d.ts", "utf8"),
        );
        const typed = command("sdk-types", [
          process.execPath,
          "node_modules/typescript/bin/tsc",
          "--noEmit",
          "--skipLibCheck",
          "--target",
          "es2022",
          "--module",
          "commonjs",
          join(fixture.root, "scripts/game-sdk.d.ts"),
          join(fixture.root, "scripts/ui-audio.ts"),
        ]);
        definition = prepareNativeProjectDefinition(
          fixture.root,
          undefined,
          backend,
        );
        assert.equal(definition.ui?.version, "native-ui-catalog/5");
        assert.equal(
          (definition.command.registry as { schemaVersion: string })
            .schemaVersion,
          "native-registry/4",
        );
        assert(!definition.command.audio);
        assert.equal(definition.ui?.stateDocuments?.[0]?.bindings.length, 200);
        const delivery = nativeUiDelivery(fixture.root, definition.ui)!;
        assert.equal(delivery.version, "native-ui-bundle/3");
        assert.equal(
          delivery.documents[0]!.text,
          readFileSync(join(fixture.root, "ui/main.ui.json"), "utf8"),
        );
        return {
          definition: raw("definition", definition),
          delivery: raw("delivery", delivery),
          sdk: typed.path,
          boundRows: 200,
          images: definition.ui!.resourcesV2!.images,
        };
      },
    },
    {
      id: "ordinary-player15-and16-export-independent-verification-and-sdk-commit",
      run() {
        single = prepareNativePlayerPackage(
          fixture.root,
          project,
          fixture.manifest.scene,
          "0.4.0-preview.1",
        );
        assert.equal(single.payload.runtime.native.version, "native-player/15");
        assert.equal(single.resources.length, 1);
        const packagePath = put("ui2.player.json", single.payload);
        const verify = command("player15-verify", [
          binary,
          "--package",
          packagePath,
          "--verify",
        ]);
        assert.equal(JSON.parse(verify.result.stdout).validatedImageCount, 1);
        const request = put("ui2.request.json", {
          ticks: 3,
          inputs: [{ tick: 0, action: "ui:activate", value: 1 }],
        });
        const observation = join(out, "player15-observation.json");
        command("player15-sdk-observe", [
          binary,
          "--package",
          packagePath,
          "--observe-runtime",
          observation,
          "--request",
          request,
        ]);
        artifacts.push(observation);
        const observed = JSON.parse(readFileSync(observation, "utf8"));
        assert.equal(observed.tick, 3);
        const rows = observed.checkpoint.components as Array<
          [{ object: string; component: string }, { value: { text: string } }]
        >;
        assert.equal(
          rows.find(
            ([key]) =>
              key.object === "fixture:row-000" &&
              key.component === "instance:ui",
          )?.[1].value.text,
          "已激活",
        );
        put("scripts/scenes.json", {
          version: "native-scene-catalog/1",
          scenes: { "scene:next": { manifest: "scripts/runtime.json" } },
        });
        const multiple = compileNativePlayerPackage(
          fixture.root,
          project,
          fixture.manifest.scene,
          "0.4.0-preview.1",
          validatePlayerPresentation,
          backend,
        );
        assert.equal(
          multiple.payload.runtime.native.version,
          "native-player/16",
        );
        const multiPath = put("ui2.scenes.player.json", multiple.payload);
        command("player16-verify", [
          binary,
          "--package",
          multiPath,
          "--verify",
        ]);
        return {
          single: raw("single-export", single),
          multiple: raw("scene-export", multiple),
          verify: verify.path,
          observation,
        };
      },
    },
    {
      id: "project10-source-selection-raw-grammar-backend-and-export-revision-negatives",
      run() {
        const failures: Array<{ name: string; code: unknown; source: string }> =
          [];
        const reject = (
          name: string,
          path: string,
          edit: (value: Record<string, unknown>) => void,
        ) => {
          const file = join(fixture.root, path),
            before = readFileSync(file, "utf8");
          const value = JSON.parse(before);
          edit(value);
          const source = JSON.stringify(value);
          writeFileSync(file, source);
          try {
            assert.throws(
              () =>
                prepareNativeProjectDefinition(
                  fixture.root,
                  undefined,
                  backend,
                ),
              (error) => {
                assert(error instanceof Error);
                failures.push({
                  name,
                  code: "code" in error ? error.code : null,
                  source,
                });
                return true;
              },
            );
          } finally {
            writeFileSync(file, before);
          }
        };
        reject(
          "old-ui",
          "scripts/runtime.json",
          (v) =>
            (v.ui = {
              version: "native-ui-catalog/4",
              source: "ui/catalog.json",
            }),
        );
        reject(
          "old-audio",
          "scripts/runtime.json",
          (v) =>
            (v.audio = {
              version: "native-scene-audio/1",
              source: "audio/voices.json",
            }),
        );
        reject(
          "unavailable-audio2",
          "scripts/runtime.json",
          (v) =>
            (v.audio = {
              version: "native-scene-audio/2",
              source: "audio/voices.json",
            }),
        );
        reject("missing-ui", "scripts/runtime.json", (v) => delete v.ui);
        reject(
          "missing-rendering",
          "scripts/runtime.json",
          (v) => delete v.rendering,
        );
        reject(
          "old-project",
          "scripts/runtime.json",
          (v) => (v.version = "game-project/9"),
        );
        reject(
          "unknown-source-field",
          "ui/main.ui.json",
          (v) => (v.backend = "fixture"),
        );
        reject(
          "old-document",
          "ui/main.ui.json",
          (v) => (v.version = "native-ui-document/1"),
        );
        reject("empty-documents", "ui/catalog.json", (v) => (v.documents = []));
        const file = join(fixture.root, "ui/main.ui.json"),
          before = readFileSync(file, "utf8");
        try {
          writeFileSync(
            file,
            before.replace(
              '"visible": true',
              '"visible": true, "visible": false',
            ),
          );
          assert.throws(
            () =>
              prepareNativeProjectDefinition(fixture.root, undefined, backend),
            { code: "NATIVE_UI_NATIVE_ADMISSION" },
          );
          failures.push({
            name: "duplicate-raw-json-field",
            code: "NATIVE_UI_NATIVE_ADMISSION",
            source: readFileSync(file, "utf8"),
          });
          assert.throws(() => nativeUiDelivery(fixture.root, definition.ui), {
            code: "NATIVE_UI_SOURCE_CHANGED",
          });
        } finally {
          writeFileSync(file, before);
        }
        assert.throws(
          () =>
            prepareNativeProjectDefinition(fixture.root, undefined, {
              ...backend,
              uiFontPath: binary,
            }),
          { code: "NATIVE_UI_FONT_CHANGED" },
        );
        assert.throws(() =>
          prepareNativeProjectDefinition(fixture.root, undefined, {
            ...backend,
            imageInspectorExecutable: join(out, "missing.exe"),
          }),
        );
        return {
          failures: raw("negative-sources", failures),
          sourceNegatives: failures.length,
          wrongFontRejected: true,
          missingDecoderRejected: true,
          staleExportRejected: true,
        };
      },
    },
    {
      id: "bundled-compiler-explicit-installed-backend-and-independent-player-tamper",
      async run() {
        const bundled = join(out, "compiler.mjs");
        await build({
          entryPoints: ["studio/compiler/native-project-loader.ts"],
          outfile: bundled,
          bundle: true,
          platform: "node",
          format: "esm",
          packages: "external",
          logLevel: "silent",
        });
        artifacts.push(bundled);
        const bundledCompiler = (await import(
          "file:///" + bundled.replaceAll("\\", "/")
        )) as typeof import("../../studio/compiler/native-project-loader.ts");
        assert.throws(
          () => bundledCompiler.prepareNativeProjectDefinition(fixture.root),
          { code: "NATIVE_UI_BACKEND_UNAVAILABLE" },
        );
        const installed = bundledCompiler.prepareNativeProjectDefinition(
          fixture.root,
          undefined,
          backend,
        );
        assert.equal(installed.ui?.version, "native-ui-catalog/5");
        const deployedFont = join(out, "NotoSansSC.ttf");
        copyFileSync(backend.uiFontPath, deployedFont);
        artifacts.push(deployedFont);
        const cachedBackend = { ...backend, uiFontPath: deployedFont };
        const cached = bundledCompiler.prepareNativeSessionDefinition(
          fixture.root,
          undefined,
          undefined,
          cachedBackend,
        );
        assert.strictEqual(
          bundledCompiler.prepareNativeSessionDefinition(
            fixture.root,
            undefined,
            undefined,
            cachedBackend,
          ),
          cached,
        );
        const fontBytes = readFileSync(deployedFont),
          badFont = Buffer.from(fontBytes);
        badFont[badFont.length - 1] ^= 1;
        try {
          writeFileSync(deployedFont, badFont);
          assert.throws(
            () =>
              bundledCompiler.prepareNativeSessionDefinition(
                fixture.root,
                undefined,
                undefined,
                cachedBackend,
              ),
            { code: "NATIVE_UI_FONT_CHANGED" },
          );
        } finally {
          writeFileSync(deployedFont, fontBytes);
        }
        assert.notStrictEqual(
          bundledCompiler.prepareNativeSessionDefinition(
            fixture.root,
            undefined,
            undefined,
            cachedBackend,
          ),
          cached,
        );

        const imagePath = join(fixture.root, fixture.imageResource.projectPath),
          bytes = readFileSync(imagePath);
        try {
          const bad = Buffer.from(bytes);
          bad[bad.length - 1] ^= 1;
          writeFileSync(imagePath, bad);
          const rejected = spawnSync(
            binary,
            [
              "--package",
              join(fixture.root, "ui2.scenes.player.json"),
              "--verify",
            ],
            { encoding: "utf8", windowsHide: true, timeout: 30000 },
          );
          raw("tampered-image", {
            exit: rejected.status,
            stdout: rejected.stdout,
            stderr: rejected.stderr,
          });
          assert.notEqual(rejected.status, 0);
          assert(rejected.stderr.includes("NATIVE_UI_IMAGE_CHANGED"));
        } finally {
          writeFileSync(imagePath, bytes);
        }
        const wrong = structuredClone(single.payload);
        wrong.runtime.native.version = "native-player/13";
        const path = put("wrong.player.json", wrong);
        const rejected = spawnSync(binary, ["--package", path, "--verify"], {
          encoding: "utf8",
          windowsHide: true,
          timeout: 30000,
        });
        raw("wrong-player-version", {
          exit: rejected.status,
          stdout: rejected.stdout,
          stderr: rejected.stderr,
        });
        assert.notEqual(rejected.status, 0);
        return {
          bundled,
          explicitBackendRequired: true,
          installedFontContentInvalidatesSessionCache: true,
          independentImageTamperRejected: true,
          oldPlayerVersionRejected: true,
        };
      },
    },
    {
      id: "project10-retains-explicit-controller7-physics-and-selected-rendering",
      run() {
        const f = createControllerProjectFixture(
          join(out, "inherited-controller"),
        );
        const manifest = JSON.parse(
          readFileSync(join(f.root, "scripts/runtime.json"), "utf8"),
        );
        manifest.version = "game-project/10";
        manifest.ui = {
          version: "native-ui-catalog/5",
          source: "ui/catalog.json",
        };
        const write = (path: string, value: unknown) => {
          const target = join(f.root, path);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, JSON.stringify(value, null, 2) + "\n");
          return target;
        };
        write("scripts/runtime.json", manifest);
        write("ui/catalog.json", {
          version: "native-ui-catalog/5",
          entry: "ui:main",
          documents: [
            {
              id: "ui:main",
              source: "ui/main.json",
              bindings: [],
              stateBindings: [],
            },
          ],
        });
        write("ui/main.json", {
          version: "native-ui-document/2",
          font: {
            face: "font:noto-sans-sc",
            missingFace: "reject",
            missingGlyph: "reject",
          },
          nodes: [
            {
              id: "status",
              parent: null,
              kind: "label",
              anchors_min: [0, 0],
              anchors_max: [0, 0],
              offsets: [20, 20, 400, 60],
              visible: true,
              enabled: true,
              clip_children: false,
              text: "控制器与界面",
              text_style: { size: 16, align: "left" },
              image: null,
              fixed_list: null,
            },
          ],
        });
        const selected = prepareNativeProjectDefinition(
          f.root,
          undefined,
          backend,
        );
        assert.equal(
          selected.command.animation?.version,
          "native-animation-clocks/7",
        );
        assert.deepEqual(
          selected.command.physics,
          f.definition.command.physics,
        );
        assert.deepEqual(
          selected.controllerResources,
          f.definition.controllerResources,
        );
        assert.equal(selected.rendering?.version, "native-scene-render/1");
        const delivery = compileNativePlayerPackage(
          f.root,
          { ...project, id: "fixture:controller-ui2" },
          manifest.scene,
          "0.4.0-preview.1",
          validatePlayerPresentation,
          backend,
        );
        assert.equal(
          delivery.payload.runtime.native.version,
          "native-player/15",
        );
        const packagePath = write(
          "ui2.controller.player.json",
          delivery.payload,
        );
        const receipt = command("controller-ui2-verify", [
          binary,
          "--package",
          packagePath,
          "--verify",
        ]);
        const verification = JSON.parse(receipt.result.stdout);
        assert.equal(verification.renderer, "wgpu-controller-resident");
        assert.equal(verification.ticksExecuted, 3);
        artifacts.push(
          ...readdirSync(f.root, { recursive: true, withFileTypes: true })
            .filter((e) => e.isFile())
            .map((e) => join(e.parentPath, e.name)),
        );
        return {
          receipt: receipt.path,
          controllerParts: selected.controllerResources!.parts.length,
          actors: selected.command.animation!.bindings.length,
          physicsPreserved: true,
          scope:
            "Actual compiler, independent cold resource and runtime Tick verification; no GPU/window qualification.",
        };
      },
    },
  ],
  inputs,
  () => [
    ...artifacts,
    ...(fixture
      ? readdirSync(fixture.root, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => join(e.parentPath, e.name))
      : []),
  ],
);
