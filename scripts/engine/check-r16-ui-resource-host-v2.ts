import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { loadNativeUiFontV2 } from "../../studio/compiler/native-ui-font-v2.ts";
import { prepareNativeUiResourceSourceV2 } from "../../studio/compiler/native-ui-resource-source-v2.ts";
import { NativeUiHostV2 } from "../../studio/runtime-host/native-ui-host-v2.ts";
import { NativeUiSessionOwnerV2 } from "../../studio/runtime-host/native-ui-session-owner-v2.ts";
import { NativeUiPublicationReceiverV2 } from "../../studio/presentation/native-ui-publication-v2.ts";
import type { NativeUiPublicationV2 } from "../../studio/contracts/native-ui-publication-v2.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

const priorPath =
  process.argv[2] ??
  "artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json";
const prior = readJson<{
  hashes: Record<string, string>;
  cases: Array<{
    details: { processBinary?: { path: string; sha256: string } };
  }>;
}>(priorPath);
const binary = prior.cases[0]!.details.processBinary!;
assert.equal(hashFile(binary.path), binary.sha256);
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
const resourceGatePath =
  process.argv[3] ??
  "artifacts/engine-functional/R16/ui-resources-v2/run-hk1j6c/result.json";
const resourceGate = readJson<{
  status: string;
  cases: Array<{ details: { executable?: { path: string; sha256: string } } }>;
}>(resourceGatePath);
assert.equal(resourceGate.status, "PASS");
const player = resourceGate.cases[2]!.details.executable!;
assert.equal(hashFile(player.path), player.sha256);
mkdirSync("artifacts/engine-functional/r16-ui-resource-host-v2", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-resource-host-v2/run-"),
);
const fixture = createUiAudioTargetFixture(out, false);
const document = JSON.parse(
  readFileSync(join(fixture.root, "ui/main.ui.json"), "utf8"),
);
const font = loadNativeUiFontV2("third-party/ai-game-sans-sc/AIGameSansSC.ttf");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const prepare = (doc: typeof document) => {
  const text = JSON.stringify(doc);
  return prepareNativeUiResourceSourceV2(
    text,
    sha(text),
    font,
    fixture.resources as Parameters<typeof prepareNativeUiResourceSourceV2>[3],
    (path, limit) => {
      const bytes = readFileSync(join(fixture.root, path));
      assert(bytes.length <= limit);
      return bytes;
    },
    player.path,
  );
};
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-ui-resource-host-v2.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const files = [...fixture.files, binary.path, player.path];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return path;
};
const base = {
  executable: binary.path,
  projectRoot: fixture.root,
  observeWork: true,
};
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-resource-host-v2",
  "EXPLICIT_RESOURCE_HOST_NOT_ORDINARY_RENDER_QUALIFICATION",
  [
    {
      id: "resource-preflight-and-single-source-fallback-diagnostic",
      async run() {
        const doc = structuredClone(document);
        doc.font.face = "font:unknown";
        doc.font.missingFace = "bundled-default";
        const source = prepare(doc);
        assert.equal(source.images.length, 1);
        const frames: NativeUiPublicationV2[] = [];
        let receiver: NativeUiPublicationReceiverV2 | undefined;
        const host = await NativeUiHostV2.openWithResources(
          {
            ...base,
            publish(p) {
              receiver ??= new NativeUiPublicationReceiverV2({
                token: p.token,
                documentSha256: source.layout.sha256,
                nodes: source.layout.nodes,
                observeWork: true,
              });
              receiver.apply(p);
              frames.push(p);
            },
          },
          source,
          [1280, 720],
        );
        try {
          assert.deepEqual(frames[0]!.diagnostics, [
            { code: "UI_FONT_FALLBACK", node: null, codepoint: null },
          ]);
          await host.request({ op: "snapshot" });
          await host.request({ op: "scroll", id: "list", offset: 24 });
          await host.request({ op: "patch", id: "title", text: "中文标题 2" });
          await host.request({
            op: "patch",
            id: "row-199",
            text: "屏幕外修改",
          });
          await host.request({ op: "scroll", id: "list", offset: 4800 });
          assert.equal(
            receiver!.snapshot().find((n) => n.id === "row-199")!.text,
            "屏幕外修改",
          );
          assert(frames.slice(1).every((p) => p.diagnostics.length === 0));
          assert.equal(host.summary.revision, 4);
          return {
            sourceSha256: source.layout.sha256,
            images: source.images,
            frames: raw("resource-frames", frames),
            publications: frames.length,
            fallbackDiagnostics: 1,
            offscreenTextRetained: true,
            ordinaryHosts: "NOT_INSTALLED",
          };
        } finally {
          await host.dispose();
          assert(Object.values(host.residency).every((v) => v === 0));
          receiver?.close();
        }
      },
    },
    {
      id: "font-policy-rejects-before-native-write-and-keeps-batch-atomic",
      async run() {
        const rejectPolicyDocument = structuredClone(document);
        rejectPolicyDocument.font.missingGlyph = "reject";
        const source = prepare(rejectPolicyDocument);
        const frames: NativeUiPublicationV2[] = [];
        const host = await NativeUiHostV2.openWithResources(
          {
            ...base,
            publish(p) {
              frames.push(p);
            },
          },
          source,
          [1280, 720],
        );
        try {
          const work = host.work.dispatchedRequests;
          await assert.rejects(
            host.request({
              op: "patch_batch",
              patches: [
                { id: "title", text: "尚未提交" },
                { id: "row-199", text: "\u{10ffff}" },
              ],
            }),
            { code: "NATIVE_UI_GLYPH_UNAVAILABLE" },
          );
          assert.equal(host.work.dispatchedRequests, work);
          assert.equal(host.summary.revision, 0);
          assert.equal(frames.length, 1);
          assert.equal(host.summary.closed, false);
          await host.request({ op: "snapshot" });
          assert.equal(
            frames.at(-1)!.updates.find((n) => n.id === "title")!.text,
            document.nodes.find((n: { id: string }) => n.id === "title").text,
          );
          await host.request({
            op: "patch",
            id: "title",
            text: "后续修改成功",
          });
          assert.equal(host.summary.revision, 1);
          assert.equal(frames.at(-1)!.updates[0]!.text, "后续修改成功");
          // Native atomic shape rejection must not commit source text preflight.
          await assert.rejects(
            host.request({
              op: "patch_batch",
              patches: [
                { id: "title", text: "原生拒绝的批次" },
                { id: "missing", enabled: true },
              ],
            }),
            { code: "NATIVE_UI_PATCH" },
          );
          await host.request({ op: "snapshot" });
          assert.equal(
            frames.at(-1)!.updates.find((n) => n.id === "title")!.text,
            "后续修改成功",
          );
          const rejectDoc = structuredClone(document);
          rejectDoc.font.missingGlyph = "reject";
          rejectDoc.nodes.find((n: { id: string }) => n.id === "title").text =
            "\u{10ffff}";
          assert.throws(() => prepare(rejectDoc), {
            code: "NATIVE_UI_GLYPH_UNAVAILABLE",
          });
          const replacementDoc = structuredClone(rejectDoc);
          replacementDoc.font.missingGlyph = "replacement";
          assert.doesNotThrow(() => prepare(replacementDoc));
          await assert.rejects(
            NativeUiHostV2.openWithResources(
              { ...base, publish() {} },
              { ...source },
              [1280, 720],
            ),
            { code: "NATIVE_UI_RESOURCE_SOURCE_INVALID" },
          );
          return {
            frames: raw("atomic-frames", frames),
            fontRejectionNativeWrites: 0,
            nativeRejectionPreservesTexts: true,
            continuation: true,
            missingGlyphReplacement: "ADMITTED_FONT_PROFILE_2",
          };
        } finally {
          await host.dispose();
          assert(Object.values(host.residency).every((v) => v === 0));
        }
      },
    },
    {
      id: "resource-owner-replacement-validates-before-retiring-live-token",
      async run() {
        const source = prepare(document);
        const frames: NativeUiPublicationV2[] = [];
        const owner = new NativeUiSessionOwnerV2({
          ...base,
          publish(p) {
            frames.push(p);
          },
        });
        try {
          const first = await owner.openWithResources(source, [1280, 720]);
          await assert.rejects(
            owner.openWithResources({ ...source }, [1280, 720]),
            { code: "NATIVE_UI_RESOURCE_SOURCE_INVALID" },
          );
          assert(owner.owns(first.token));
          const second = await owner.openWithResources(source, [1280, 720]);
          assert.notEqual(first.token, second.token);
          await assert.rejects(owner.request(first.token, { op: "snapshot" }), {
            code: "NATIVE_UI_SESSION_STALE",
          });
          await owner.request(second.token, {
            op: "patch",
            id: "title",
            text: "新会话",
          });
          assert.equal(frames.at(-1)!.token, second.token);
          return {
            oldToken: first.token,
            newToken: second.token,
            frames: raw("owner-frames", frames),
            invalidReplacementPreservesLive: true,
          };
        } finally {
          await owner.close();
          assert.equal(owner.summary, undefined);
        }
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(deps.metafile!.inputs),
      priorPath,
      resourceGatePath,
      "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "package-lock.json",
    ]),
  ],
  () => files,
);
