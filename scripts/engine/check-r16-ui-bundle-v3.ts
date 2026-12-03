import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { prepareNativeUiBundleV3 } from "../../studio/compiler/native-ui-bundle-v3.ts";
import { loadNativeUiFontV2 } from "../../studio/compiler/native-ui-font-v2.ts";
import {
  readNativeUiResourceSourceV2,
  attachNativeUiImagesV2,
  prepareNativeUiTextSourceV2,
} from "../../studio/compiler/native-ui-resource-source-v2.ts";
import { compileNativeUiStateDocument } from "../../studio/compiler/native-ui-state-source.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const rust = verifiedRustRegression();
mkdirSync("artifacts/engine-functional/r16-ui-bundle-v3", { recursive: true });
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-bundle-v3/run-"),
);
const binary = join(out, "ai-game-player.exe");
copyFileSync("target/debug/ai-game-player.exe", binary);
assert.equal(
  hashFile(binary),
  rust.binaries["target/debug/ai-game-player.exe"],
);
const fixture = createUiAudioTargetFixture(out, false);
const text = readFileSync(join(fixture.root, "ui/main.ui.json"), "utf8");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const font = loadNativeUiFontV2("third-party/ai-game-sans-sc/AIGameSansSC.ttf");
const rows = [
  {
    id: fixture.catalog.documents[0].id,
    text,
    sha256: sha(text),
    bindings: fixture.catalog.documents[0].bindings,
    stateBindings: fixture.catalog.documents[0].stateBindings,
  },
];
const resources = fixture.resources as Parameters<
  typeof prepareNativeUiBundleV3
>[3];
const reads: string[] = [];
const read = (path: string, limit: number) => {
  reads.push(path);
  const bytes = readFileSync(join(fixture.root, path));
  assert(bytes.length <= limit);
  return bytes;
};
const prepare = (documents: unknown) =>
  prepareNativeUiBundleV3(
    rows[0]!.id,
    documents,
    font,
    resources,
    fixture.manifest.input_actions,
    read,
    binary,
  );
const prepared = prepare(rows);
const registry = {
  schemaVersion: "native-registry/3",
  uiBindings: prepared.stateDocuments,
};
const request = {
  bundle: prepared.bundle,
  actions: fixture.manifest.input_actions,
  registry,
  resources,
};
type Mutable<T> = T extends string
  ? string
  : T extends number
    ? number
    : { -readonly [P in keyof T]: Mutable<T[P]> };
type TestRequest = Mutable<
  Omit<typeof request, "bundle" | "actions"> & {
    bundle: Omit<typeof prepared.bundle, "version"> & {
      version: string;
      extra?: boolean;
    };
    actions: Record<string, string>;
  }
>;
const files = [...fixture.files, binary];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
let counter = 0;
const inspect = (value: unknown, pass: boolean) => {
  const wire = JSON.stringify(value);
  const reply = spawnSync(
    binary,
    ["--inspect-ui-bundle-v3-stdin", fixture.root],
    {
      input: wire,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 32768,
    },
  );
  const path = raw(`native-${counter++}`, {
    request: value,
    requestSha256: sha(wire),
    command: [binary, "--inspect-ui-bundle-v3-stdin", fixture.root],
    exit: reply.status,
    error: reply.error?.message,
    stdout: reply.stdout,
    stderr: reply.stderr,
  });
  assert(!reply.error);
  if (pass) {
    assert.equal(reply.status, 0, reply.stderr);
    return { path, response: JSON.parse(reply.stdout) };
  }
  assert.notEqual(reply.status, 0);
  assert.equal(reply.stdout, "");
  return { path, response: null };
};
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-ui-bundle-v3.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-bundle-v3",
  "INDEPENDENT_SOURCE_RESOURCE_DELIVERY_NOT_ORDINARY_PLAYER_VERSION",
  [
    {
      id: "compiler-bundle-original-bytes-and-actual-independent-player-resource-admission",
      run() {
        assert.equal(prepared.bundle.documents[0]!.text, text);
        assert.equal(
          prepared.bundle.documents[0]!.bytes,
          Buffer.byteLength(text),
        );
        assert.equal(prepared.bundle.documents[0]!.sha256, sha(text));
        assert(Object.isFrozen(prepared.bundle));
        assert(Object.isFrozen(prepared.bundle.documents[0]!.stateBindings));
        assert.equal(
          readNativeUiResourceSourceV2(prepared.sources[0]!.source),
          prepared.sources[0]!.source,
        );
        const result = inspect(request, true);
        assert.equal(result.response.kind, "ui-bundle/3");
        assert.deepEqual(result.response.images, {
          images: 1,
          uniqueDecodes: 1,
          decodedBytes: 1024,
        });
        assert.deepEqual(result.response.diagnostics, []);
        assert.equal(result.response.documents[0].sha256, sha(text));
        const before = reads.length;
        const multi = prepare([rows[0], { ...rows[0], id: "ui:second" }]);
        assert.equal(reads.length - before, 1);
        assert.equal(multi.bundle.images.length, 1);
        assert.equal(
          multi.sources[0]!.source.images[0],
          multi.sources[1]!.source.images[0],
        );
        const second = inspect(
          {
            ...request,
            bundle: multi.bundle,
            registry: { ...registry, uiBindings: multi.stateDocuments },
          },
          true,
        );
        assert.equal(second.response.documents.length, 2);
        assert.equal(second.response.images.uniqueDecodes, 1);
        return {
          single: result.path,
          multi: second.path,
          sourceBytes: Buffer.byteLength(text),
          sourceSha256: sha(text),
          sourceNodes: fixture.document.nodes.length,
          stateBindings: prepared.stateDocuments[0]!.bindings.length,
          sharedImageReads: 1,
          images: prepared.bundle.images,
          ordinaryProject: "NOT_REGISTERED",
        };
      },
    },
    {
      id: "independent-player-rejects-tampering-raw-duplicates-and-physical-change",
      run() {
        const cases: Array<{
          name: string;
          change: (value: TestRequest) => void;
        }> = [
          {
            name: "font-hash",
            change: (v) => {
              v.bundle.font.sha256 = "0".repeat(64);
            },
          },
          {
            name: "font-weight",
            change: (v) => {
              v.bundle.font.weight = 500;
            },
          },
          {
            name: "source-bytes",
            change: (v) => {
              v.bundle.documents[0].bytes++;
            },
          },
          {
            name: "source-hash",
            change: (v) => {
              v.bundle.documents[0].sha256 = "0".repeat(64);
            },
          },
          {
            name: "unknown-field",
            change: (v) => {
              v.bundle.extra = true;
            },
          },
          {
            name: "old-bundle",
            change: (v) => {
              v.bundle.version = "native-ui-bundle/2";
            },
          },
          {
            name: "entry",
            change: (v) => {
              v.bundle.entry = "ui:absent";
            },
          },
          {
            name: "label-action-binding",
            change: (v) => {
              v.bundle.documents[0].bindings[0].node = "title";
            },
          },
          {
            name: "action-type",
            change: (v) => {
              v.actions[rows[0]!.bindings[0].action] = "boolean";
            },
          },
          {
            name: "state-limit",
            change: (v) => {
              v.bundle.documents[0].stateBindings[0].maxTextBytes = 0;
            },
          },
          {
            name: "registry-reservation",
            change: (v) => {
              v.registry.uiBindings[0].staticTextBytes++;
            },
          },
          {
            name: "image-dimensions",
            change: (v) => {
              v.bundle.images[0].width = 8193;
            },
          },
          {
            name: "image-shape-lie",
            change: (v) => {
              v.bundle.images[0].width = 32;
              v.bundle.images[0].height = 8;
            },
          },
          {
            name: "image-encoded-size",
            change: (v) => {
              v.bundle.images[0].encodedBytes++;
            },
          },
          {
            name: "image-hash",
            change: (v) => {
              v.bundle.images[0].sha256 = "0".repeat(64);
            },
          },
          {
            name: "image-root-escape",
            change: (v) => {
              v.resources.find(
                (r: { kind: string }) => r.kind === "image",
              )!.projectPath = "../outside.png";
            },
          },
          {
            name: "missing-image",
            change: (v) => {
              v.bundle.images = [];
            },
          },
          {
            name: "duplicate-document",
            change: (v) => {
              v.bundle.documents.push(structuredClone(v.bundle.documents[0]));
            },
          },
          {
            name: "raw-duplicate-field",
            change: (v) => {
              const d = v.bundle.documents[0];
              d.text = d.text.replace(
                '"visible": true',
                '"visible": true,"visible": false',
              );
              assert.notEqual(d.text, text);
              d.sha256 = sha(d.text);
              d.bytes = Buffer.byteLength(d.text);
            },
          },
        ];
        const results = cases.map((c) => {
          const changed = structuredClone(request) as TestRequest;
          c.change(changed);
          return { name: c.name, ...inspect(changed, false) };
        });
        const path = join(fixture.root, fixture.imageResource.projectPath);
        const original = readFileSync(path);
        const changed = Buffer.from(original);
        changed[20] = changed[20]! ^ 1;
        try {
          writeFileSync(path, changed);
          results.push({
            name: "physical-image-change",
            ...inspect(request, false),
          });
        } finally {
          writeFileSync(path, original);
        }
        const valid = inspect(request, true);
        return {
          negativeRequests: results.length,
          cases: raw("negative-index", results),
          validAfterFileRestoration: valid.path,
        };
      },
    },
    {
      id: "compiler-shape-brand-and-version-boundaries-remain-explicit",
      run() {
        assert.throws(
          () =>
            prepare([
              {
                ...rows[0],
                bindings: [{ node: "title", action: "ui:activate" }],
              },
            ]),
          { code: "NATIVE_UI_BUNDLE_BINDING" },
        );
        assert.throws(
          () =>
            prepare([
              {
                ...rows[0],
                stateBindings: [
                  {
                    node: "image",
                    key: { object: "fixture:image", component: "instance:ui" },
                    maxTextBytes: 1,
                  },
                ],
              },
            ]),
          { code: "NATIVE_UI_STATE_INVALID" },
        );
        assert.throws(() => prepare([rows[0], rows[0]]), {
          code: "NATIVE_UI_BUNDLE_SOURCE",
        });
        assert.throws(() => prepare([{ ...rows[0], id: "ui:wrong" }]), {
          code: "NATIVE_UI_BUNDLE_ENTRY",
        });
        let getters = 0;
        assert.throws(() =>
          prepare([
            {
              ...rows[0],
              stateBindings: [
                {
                  get node() {
                    getters++;
                    return "title";
                  },
                  key: { object: "fixture:a", component: "instance:ui" },
                  maxTextBytes: 64,
                },
              ],
            },
          ]),
        );
        assert.equal(getters, 0);
        const source = prepareNativeUiTextSourceV2(text, sha(text), font);
        assert.throws(
          () => attachNativeUiImagesV2(source, [...prepared.bundle.images]),
          { code: "NATIVE_UI_IMAGE_RESOURCE" },
        );
        assert.throws(
          () => attachNativeUiImagesV2({ ...source }, prepared.bundle.images),
          { code: "NATIVE_UI_RESOURCE_SOURCE_INVALID" },
        );
        assert.throws(
          () =>
            compileNativeUiStateDocument("ui:main", fixture.document.nodes, []),
          { code: "NATIVE_UI_STATE_INVALID" },
        );
        const imageState = compileNativeUiStateDocument(
          "ui:main",
          fixture.document.nodes,
          [
            {
              node: "image",
              key: { object: "fixture:image", component: "instance:ui" },
              maxTextBytes: 0,
            },
          ],
          "native-ui-document/2",
        );
        assert.equal(imageState.bindings.length, 1);
        assert.throws(() => prepareNativeProjectDefinition(fixture.root), {
          code: "NATIVE_PROJECT_VERSION",
        });
        return {
          negativeChecks: 9,
          gettersInvoked: getters,
          document1StillRejectsImage: true,
          document2ImageVisibilityBindingZeroText: true,
          project10Admission: "UNAVAILABLE",
        };
      },
    },
    {
      id: "original-ui-state-source-regressions-preserved",
      run() {
        const command = ["scripts/check-r10-native-ui-state-source.ts"];
        const run = spawnSync(process.execPath, command, {
          encoding: "utf8",
          windowsHide: true,
          timeout: 180000,
          maxBuffer: 4 * 1024 * 1024,
        });
        const path = raw("original-ui-state-source", {
          command: [process.execPath, ...command],
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return {
          raw: path,
          scope:
            "Original compiler assertions executed; no acceptance inference from this wrapper alone.",
        };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(deps.metafile!.inputs),
      rust.report,
      ...rust.runs.map((run: { log: string }) => run.log),
      "crates/player/src/native_ui_bundle_v3.rs",
      "crates/player/src/native_ui_bundle_v3_tests.rs",
      "crates/ui/src/document_v2.rs",
      "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "package-lock.json",
    ]),
  ],
  () => files,
);
