import assert from "node:assert/strict";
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
import {
  loadNativeUiFontV2,
  readNativeUiFontV2,
} from "../../studio/compiler/native-ui-font-v2.ts";
import {
  parseNativeUiFontCoverageV2,
  resolveNativeUiTextV2,
  copyNativeUiFontRequestV2,
  nativeUiFontSelectionV2,
} from "../../studio/resource-validation/native-ui-font-v2.ts";
import { NATIVE_UI_FONT_V2 } from "../../studio/contracts/native-ui-resources-v2.ts";
import {
  inspectNativeUiImageV2,
  NATIVE_UI_IMAGE_LIMITS_V2,
} from "../../studio/compiler/native-ui-image-inspection-v2.ts";
import { prepareNativeUiImagesV2 } from "../../studio/compiler/native-ui-images-v2.ts";
import type { RuntimeAssetReference } from "../../studio/contracts/runtime-session-protocol.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { modelPng } from "../fixtures/model-png.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

const regression = verifiedRustRegression();
const probePath =
  process.argv[2] ??
  "artifacts/engine-functional/r16-font-coverage/run-3WrN8i/result.json";
const probe = readJson<{
  status: string;
  output: string;
  hashes: Record<string, string>;
}>(probePath);
assert.equal(probe.status, "PASS");
for (const [path, hash] of Object.entries(probe.hashes))
  assert.equal(hashFile(path), hash, path);
const nativeCoverage = readJson<{
  unicodeScalars: number;
  supported: number[];
  replacementGlyph: number;
  regular400: boolean;
}>(probe.output);
mkdirSync("artifacts/engine-functional/r16-ui-resources-v2", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-resources-v2/run-"),
);
const executable = join(out, "ai-game-player.exe");
copyFileSync("target/debug/ai-game-player.exe", executable);
assert.equal(
  hashFile(executable),
  regression.binaries["target/debug/ai-game-player.exe"],
);
const fixture = createUiAudioTargetFixture(out, false);
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-ui-resources-v2.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const files = [...fixture.files, executable];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
const fontPath = "third-party/ai-game-sans-sc/AIGameSansSC.ttf";
const font = loadNativeUiFontV2(fontPath);
const request = copyNativeUiFontRequestV2({
  face: NATIVE_UI_FONT_V2.id,
  missingFace: "reject",
  missingGlyph: "replacement",
});
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const reject = (run: () => unknown, code?: string) => {
  if (code) assert.throws(run, { code });
  else assert.throws(run);
};

await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-resources-v2",
  "INTERNAL_RESOURCE_ADMISSION_NOT_HOST_RENDER_QUALIFICATION",
  [
    {
      id: "pinned-font-full-unicode-native-parity-and-owned-coverage",
      run() {
        assert.equal(readNativeUiFontV2(font), font);
        reject(() => readNativeUiFontV2({ ...font }), "NATIVE_UI_FONT_INVALID");
        assert.equal(nativeCoverage.regular400, true);
        const supported = new Set(nativeCoverage.supported);
        let checked = 0;
        for (let cp = 0; cp <= 0x10ffff; cp++) {
          if (cp >= 0xd800 && cp <= 0xdfff) continue;
          assert.equal(
            font.coverage.supports(cp),
            supported.has(cp),
            "U+" + cp.toString(16),
          );
          checked++;
        }
        assert.equal(checked, 1112064);
        assert.equal(checked, nativeCoverage.unicodeScalars);
        for (const cp of [-1, 0x110000, 0xd800, 0xdfff, NaN, Infinity, 1.5])
          assert.equal(font.coverage.supports(cp), false);
        for (let cp = 0x4e00; cp <= 0x59ff; cp++)
          assert(font.coverage.supports(cp));
        const bytes = readFileSync(fontPath);
        const owned = parseNativeUiFontCoverageV2(bytes);
        bytes.fill(0);
        assert(owned.supports(0x4e00));
        assert.equal(owned.supports(0x10ffff), false);
        reject(
          () => parseNativeUiFontCoverageV2(bytes),
          "NATIVE_UI_FONT_INVALID",
        );
        const changed = join(out, "changed-font.ttf");
        writeFileSync(changed, bytes);
        files.push(changed);
        reject(() => loadNativeUiFontV2(changed), "NATIVE_UI_FONT_CHANGED");
        const details = {
          unicodeScalars: checked,
          supported: supported.size,
          groups: font.coverage.groups,
          retainedBytes: font.coverage.retainedBytes,
          pressureCharactersSupported: 3072,
          nativeProbe: probePath,
          noCallerBufferReference: true,
        };
        raw("font-parity", details);
        return details;
      },
    },
    {
      id: "supported-text-face-policy-and-explicit-frozen-replacement-conflict",
      run() {
        const original = "中文菜单\r\nStart 123";
        assert.deepEqual(
          resolveNativeUiTextV2(font.coverage, request, "title", original),
          { displayText: original, diagnostics: [] },
        );
        assert.deepEqual(nativeUiFontSelectionV2(request), []);
        reject(
          () => nativeUiFontSelectionV2({ ...request, face: "font:unknown" }),
          "NATIVE_UI_FONT_UNAVAILABLE",
        );
        assert.deepEqual(
          nativeUiFontSelectionV2({
            ...request,
            face: "font:unknown",
            missingFace: "bundled-default",
          }),
          [{ code: "UI_FONT_FALLBACK", node: null, codepoint: null }],
        );
        reject(
          () =>
            resolveNativeUiTextV2(
              font.coverage,
              { ...request, missingGlyph: "reject" },
              "title",
              "\u{10ffff}",
            ),
          "NATIVE_UI_GLYPH_UNAVAILABLE",
        );
        assert(nativeCoverage.replacementGlyph > 0);
        assert.equal(font.coverage.supports(0xfffd), true);
        assert.deepEqual(resolveNativeUiTextV2(font.coverage, request, "title", "\u{10ffff}"), {
          displayText: "\ufffd",
          diagnostics: [{ code: "UI_GLYPH_REPLACEMENT", node: "title", codepoint: 0x10ffff }],
        });
        // Preserve the unavailable-replacement guard with explicitly absent
        // replacement coverage; the adopted profile now contains U+FFFD.
        reject(
          () =>
            resolveNativeUiTextV2(
              { ...font.coverage, supports: (cp: number) => cp !== 0xfffd && font.coverage.supports(cp) },
              request,
              "title",
              "\u{10ffff}",
            ),
          "NATIVE_UI_REPLACEMENT_UNAVAILABLE",
        );
        reject(
          () =>
            resolveNativeUiTextV2(font.coverage, request, "title", "\ud800"),
          "NATIVE_UI_TEXT_INVALID",
        );
        reject(
          () =>
            resolveNativeUiTextV2(
              font.coverage,
              request,
              "title",
              "中".repeat(21846),
            ),
          "NATIVE_UI_TEXT_INVALID",
        );
        reject(() => copyNativeUiFontRequestV2({ ...request, extra: true }));
        let getters = 0;
        reject(() =>
          copyNativeUiFontRequestV2({
            get face() {
              getters++;
              return request.face;
            },
            missingFace: "reject",
            missingGlyph: "replacement",
          }),
        );
        assert.equal(getters, 0);
        const details = {
          supportedText: true,
          facePolicies: true,
          rejectPolicy: true,
          replacement: "AVAILABLE_FONT_PROFILE_2",
          fontPin: NATIVE_UI_FONT_V2,
          originalTextUnchanged: true,
          qualification: "NOT_RUN",
        };
        raw("font-policy", details);
        return details;
      },
    },
    {
      id: "actual-player-decoding-target-dimensions-and-exact-budget",
      run() {
        const image = readFileSync(
          join(fixture.root, fixture.imageResource.projectPath),
        );
        const neutral = inspectNativeUiImageV2(
          image,
          "image/png",
          1024,
          executable,
        );
        assert.deepEqual(neutral, {
          width: 16,
          height: 16,
          encodedBytes: image.length,
          decodedBytes: 1024,
        });
        const wide = modelPng(8192, 255);
        assert.equal(
          inspectNativeUiImageV2(wide, "image/png", 32768, executable).width,
          8192,
        );
        reject(
          () => inspectNativeUiImageV2(wide, "image/png", 32767, executable),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () =>
            inspectNativeUiImageV2(
              modelPng(8193, 255),
              "image/png",
              65536,
              executable,
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () => inspectNativeUiImageV2(image, "image/jpeg", 1024, executable),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () =>
            inspectNativeUiImageV2(
              image.subarray(0, -1),
              "image/png",
              1024,
              executable,
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () =>
            inspectNativeUiImageV2(
              Buffer.alloc(25 * 1024 * 1024 + 1),
              "image/png",
              1024,
              executable,
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () => inspectNativeUiImageV2(image, "image/png", -1, executable),
          "NATIVE_UI_IMAGE_INVALID",
        );
        reject(
          () =>
            inspectNativeUiImageV2(
              image,
              "image/png",
              1024,
              "game-supplied.exe",
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        const details = {
          neutral,
          wide: { width: 8192, decodedBytes: 32768 },
          negativeChecks: 8,
          limits: NATIVE_UI_IMAGE_LIMITS_V2,
          executable: { path: executable, sha256: hashFile(executable) },
          rasterWindow: "NOT_RUN",
        };
        raw("image-decode", details);
        return details;
      },
    },
    {
      id: "semantic-image-closure-verifies-physical-aliases-and-source-changes",
      run() {
        const resource = fixture.imageResource as RuntimeAssetReference;
        const image = readFileSync(join(fixture.root, resource.projectPath));
        const alias: RuntimeAssetReference = {
          ...resource,
          id: "image:alias",
          projectPath: "assets/alias.png",
        };
        const paths: string[] = [];
        const read = (path: string, limit: number) => {
          paths.push(path);
          assert.equal(limit, 25 * 1024 * 1024);
          return image;
        };
        const admitted = prepareNativeUiImagesV2(
          [resource.id, alias.id],
          [resource, alias],
          read,
          executable,
        );
        assert.deepEqual(paths, [resource.projectPath, alias.projectPath]);
        assert.equal(admitted.length, 2);
        assert(Object.isFrozen(admitted));
        assert(admitted.every(Object.isFrozen));
        assert.equal(admitted[0]!.sha256, resource.sourceHash);
        const changed = modelPng(16, 255, 16, [1, 2, 3]);
        reject(
          () =>
            prepareNativeUiImagesV2(
              [resource.id, alias.id],
              [resource, alias],
              (path) => (path === alias.projectPath ? changed : image),
              executable,
            ),
          "NATIVE_UI_IMAGE_HASH_MISMATCH",
        );
        reject(
          () =>
            prepareNativeUiImagesV2(
              [resource.id, resource.id],
              [resource],
              read,
              executable,
            ),
          "NATIVE_UI_IMAGE_RESOURCE",
        );
        reject(
          () =>
            prepareNativeUiImagesV2(
              ["image:absent"],
              [resource],
              read,
              executable,
            ),
          "NATIVE_UI_IMAGE_RESOURCE",
        );
        reject(
          () =>
            prepareNativeUiImagesV2(
              [resource.id],
              [{ ...resource, projectPath: "../outside.png" }],
              read,
              executable,
            ),
          "NATIVE_UI_IMAGE_RESOURCE",
        );
        reject(
          () =>
            prepareNativeUiImagesV2(
              [resource.id],
              [{ ...resource, projectPath: "assets/disguised.jpg" }],
              read,
              executable,
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        const replaced = { ...resource, sourceHash: sha(changed) };
        const revised = prepareNativeUiImagesV2(
          [resource.id],
          [replaced],
          () => changed,
          executable,
        );
        assert.equal(revised[0]!.sha256, sha(changed));
        assert.notEqual(revised[0]!.sha256, admitted[0]!.sha256);
        const details = {
          admitted,
          revised,
          physicalAliasesVerified: true,
          negativeChecks: 5,
          project10Admission: "NOT_REGISTERED",
          display: "NOT_RUN",
        };
        raw("image-closure", details);
        return details;
      },
    },
    {
      id: "unique-image-aggregate-capacity-and-alias-reuse",
      run() {
        const resources: RuntimeAssetReference[] = [];
        const contents = new Map<string, Buffer>();
        for (let i = 0; i < 5; i++) {
          const bytes = modelPng(8192, 255, 2048, [i, 20, 30]);
          const resource: RuntimeAssetReference = {
            id: `image:large-${i}`,
            kind: "image",
            projectPath: `assets/large-${i}.png`,
            sourceHash: sha(bytes),
          };
          resources.push(resource);
          contents.set(resource.projectPath, bytes);
        }
        const reader = (path: string) => contents.get(path)!;
        const first = resources.slice(0, 4);
        const exact = prepareNativeUiImagesV2(
          first.map((r) => r.id),
          resources,
          reader,
          executable,
        );
        assert.equal(
          exact.reduce((sum, r) => sum + r.decodedBytes, 0),
          256 * 1024 * 1024,
        );
        const alias: RuntimeAssetReference = {
          ...resources[0]!,
          id: "image:large-alias",
          projectPath: "assets/large-alias.png",
        };
        contents.set(
          alias.projectPath,
          contents.get(resources[0]!.projectPath)!,
        );
        assert.equal(
          prepareNativeUiImagesV2(
            [...first.map((r) => r.id), alias.id],
            [...resources, alias],
            reader,
            executable,
          ).length,
          5,
        );
        reject(
          () =>
            prepareNativeUiImagesV2(
              resources.map((r) => r.id),
              resources,
              reader,
              executable,
            ),
          "NATIVE_UI_IMAGE_INVALID",
        );
        const details = {
          uniqueAccepted: 4,
          decodedBytes: 256 * 1024 * 1024,
          aliasAtCapacityAccepted: true,
          fifthUniqueRejected: true,
          perImageDecodedBytes: 64 * 1024 * 1024,
        };
        raw("image-capacity", details);
        return details;
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(deps.metafile!.inputs),
      fontPath,
      probePath,
      ...Object.keys(probe.hashes),
      regression.report,
      ...regression.runs.map((run: { log: string }) => run.log),
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "docs/design/R16-TARGET-SOURCE-SEMANTICS.json",
      "package-lock.json",
    ]),
  ],
  () => files,
);
