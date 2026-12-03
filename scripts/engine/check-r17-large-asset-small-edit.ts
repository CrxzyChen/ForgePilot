import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { build } from "esbuild";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { inspectNativeSpriteImage } from "../../studio/compiler/native-sprite-image-inspection.ts";
import { StudioCommandRegistry } from "../../studio/workspace/studio-command-registry.ts";
import { StudioChangeSetService } from "../../studio/workspace/changesets/index.ts";
import { workspaceFingerprint } from "../../studio/workspace/workspace-fingerprint.ts";
import type { StudioChangeSet } from "../../studio/contracts/commands/changesets.ts";
import { nativeMcpClient } from "../r10/native-mcp-client.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

const contractPath = "docs/testing/R17-LARGE-ASSET-SMALL-EDIT-PROFILE-v2.json";
const baseline = process.argv.includes("--baseline");
const fixturePath =
  "artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json";
const fixture = readJson<{
  version: string;
  presets: Array<{
    preset: string;
    root: string;
    sourceHashes: Record<string, string>;
  }>;
}>(fixturePath);
assert.equal(fixture.version, "r17-neutral-authoring-source/5");
const seed = fixture.presets.find((p) => p.preset === "2d")!;
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const bindingPath =
  "artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json";
const binding = readJson<{
  status: string;
  executable: string;
  executableSha256: string;
  sourceHashes: Record<string, string>;
}>(bindingPath);
assert.equal(binding.status, "PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY");
assert.equal(hashFile(binding.executable), binding.executableSha256);
for (const [p, h] of Object.entries(binding.sourceHashes))
  assert.equal(hashFile(p), h);
const parent = resolve(
  "artifacts/engine-functional/r17-large-asset-small-edit",
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, "run-")),
  root = join(out, "seed");
cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(
  out,
  "owned-compute-service",
);
const table = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let n = 0; n < 8; n++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  return c >>> 0;
});
function chunk(kind: string, data: Buffer) {
  const type = Buffer.from(kind),
    size = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  let value = 0xffffffff;
  for (const part of [type, data])
    for (const b of part) value = (value >>> 8) ^ table[(value ^ b) & 255]!;
  crc.writeUInt32BE((value ^ 0xffffffff) >>> 0);
  return Buffer.concat([size, type, data, crc]);
}
const width = 4096,
  height = 2560,
  stride = 1 + width * 4,
  pixels = Buffer.alloc(stride * height, 0x7f);
for (let y = 0; y < height; y++) pixels[y * stride] = 0;
const header = Buffer.alloc(13);
header.writeUInt32BE(width);
header.writeUInt32BE(height, 4);
header[8] = 8;
header[9] = 6;
const image = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(pixels, { level: 0 })),
  chunk("IEND", Buffer.alloc(0)),
]);
assert(image.length >= 40 * 1024 * 1024 && image.length <= 64 * 1024 * 1024);
const asset = "assets/neutral-large.png";
writeFileSync(join(root, asset), image);
const assetHash = hashFile(join(root, asset));
const put = (p: string, v: unknown) =>
  writeFileSync(join(root, p), JSON.stringify(v, null, 2) + "\n");
const manifest = readJson<{ builtin_components: string[] }>(
  join(root, "scripts/runtime.json"),
);
manifest.builtin_components.push("render:sprite2d");
put("scripts/runtime.json", manifest);
const catalog = readJson<{ resources: unknown[] }>(
  join(root, "assets/native-resources.json"),
);
catalog.resources.push({
  id: "image:neutral-large",
  kind: "image",
  projectPath: asset,
  sourceHash: assetHash,
});
put("assets/native-resources.json", catalog);
const scene = readJson<{ objects: unknown[] }>(
  join(root, "scenes/main.game.json"),
);
scene.objects.push({
  id: "fixture:large-sprite",
  name: "Neutral large sprite",
  enabled: true,
  visible: true,
  parentId: null,
  order: scene.objects.length,
  components: [
    {
      id: "fixture:large-transform",
      type: "core:transform2d",
      enabled: true,
      data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
    },
    {
      id: "fixture:large-sprite",
      type: "render:sprite2d",
      enabled: true,
      data: {
        texture: "image:neutral-large",
        size: { x: 4, y: 2.5 },
        pivot: { x: 0.5, y: 0.5 },
        tint: "#ffffff",
        filter: "nearest",
        layer: 0,
        atlasRegion: "",
      },
    },
  ],
});
put("scenes/main.game.json", scene);
const note = "docs/asset-capacity-note.txt",
  beforeText = "neutral before\n",
  afterText = "neutral after\n";
writeFileSync(join(root, note), beforeText);
const proposal = {
  summary: "Small source edit with a supported large sprite",
  operations: [
    {
      command: "project.file.write",
      input: {
        path: note,
        baseHash: hashFile(join(root, note)),
        content: afterText,
      },
    },
  ],
};
const roots = Object.fromEntries(
  ["direct", "shared", "mcp"].map((entry) => {
    const p = join(out, entry);
    cpSync(root, p, { recursive: true });
    return [entry, p];
  }),
);
const expectedFingerprint = workspaceFingerprint(root);
const deps = await build({
  entryPoints: [
    process.argv[1]!,
    "studio/workspace/compute-service-host.ts",
    "studio/server/engine-mcp-server.ts",
  ],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  outdir: join(out, "unused"),
  metafile: true,
  logLevel: "silent",
});
const preactor = join(out, "preactor.json");
writeFileSync(
  preactor,
  JSON.stringify(
    {
      actorsStarted: 0,
      baseline,
      root,
      roots,
      asset,
      assetHash,
      encodedBytes: image.length,
      decodedBytes: width * height * 4,
      expectedFingerprint,
      proposal,
      installedPlayer: binding.executable,
      installedPlayerSha256: binding.executableSha256,
      fixture: fixturePath,
      qualification: "NOT_RUN",
    },
    null,
    2,
  ),
);
const observations: unknown[] = [];
const unchanged = (p: string) => {
  assert.equal(hashFile(join(p, asset)), assetHash);
  assert.equal(workspaceFingerprint(p), expectedFingerprint);
};
function review(p: StudioChangeSet) {
  assert.equal(p.status, "awaitingApproval");
  assert.equal(p.files.length, 1);
  assert.equal(p.files[0]!.path, note);
  assert(Buffer.byteLength(JSON.stringify(p)) < 256 * 1024);
}
await runEngineGate(
  "R17",
  "r17-studio-ai-delivery/1",
  "P88-01-large-asset-small-edit",
  baseline
    ? "BASELINE"
    : "CURRENT_LARGE_ASSET_SMALL_EDIT_NOT_MEMORY_OR_FULL_CAPACITY_QUALIFICATION",
  [
    {
      id: "supported-40mib-sprite-current-compiler-admission",
      run() {
        assert.deepEqual(
          inspectNativeSpriteImage(image, asset, binding.executable),
          [width, height],
        );
        const d = prepareNativeProjectDefinition(root, "scripts/runtime.json", {
          imageInspectorExecutable: binding.executable,
        });
        assert(d.rendering);
        unchanged(root);
        return {
          encodedBytes: image.length,
          decodedBytes: width * height * 4,
          spriteDimensions: [width, height],
          currentCompiler: true,
          currentImageDecoder: true,
          nativeWindow: "NOT_RUN",
        };
      },
    },
    ...(["direct", "shared"] as const).map((entry) => ({
      id: `${entry}-small-review-does-not-copy-asset-into-result`,
      async run() {
        const p = roots[entry]!,
          scratch = join(out, entry + "-scratch");
        mkdirSync(scratch);
        const registry = new StudioCommandRegistry({
          projectRoot: p,
          kernelCliPath: resolve("target/debug/kernelctl.exe"),
        });
        const service = new StudioChangeSetService({
          projectRoot: p,
          kernelCliPath: resolve("target/debug/kernelctl.exe"),
          previewDirectory: scratch,
          registry,
        });
        try {
          const result =
            entry === "direct"
              ? service.prepareProposal(proposal)
              : await registry.prepareChangeSetProposal(proposal);
          review(result);
          observations.push({
            entry,
            status: "PASS",
            reviewBytes: Buffer.byteLength(JSON.stringify(result)),
          });
          return { sourceUnchanged: true, reviewFiles: 1, assetHash };
        } catch (error) {
          observations.push({
            entry,
            status: "FAIL",
            code: (error as { code?: string }).code,
            message: String(error),
          });
          throw error;
        } finally {
          unchanged(p);
          assert.deepEqual(readdirSync(scratch), []);
          const persisted = join(p, ".aigame/local/changes");
          assert(!existsSync(persisted) || readdirSync(persisted).length === 0);
          registry.dispose();
        }
      },
    })),
    {
      id: "actual-mcp-approve-apply-and-addressed-rollback-preserve-large-asset",
      async run() {
        const p = roots.mcp!,
          client = nativeMcpClient(p);
        try {
          const tools = await client.listTools();
          assert(tools.tools.some((t) => t.name === "change.propose_rollback"));
          const proposed = await client.call<StudioChangeSet>(
            "change.propose",
            proposal,
          );
          review(proposed);
          unchanged(p);
          const applied = await client.call<StudioChangeSet>("change.apply", {
            id: proposed.id,
            proposalHash: proposed.proposalHash,
          });
          assert.equal(applied.status, "applied");
          assert.equal(readFileSync(join(p, note), "utf8"), afterText);
          assert.equal(hashFile(join(p, asset)), assetHash);
          const inverse = await client.call<StudioChangeSet>(
            "change.propose_rollback",
            {
              id: applied.id,
              expectedProposalHash: applied.proposalHash,
              summary: "Restore owned neutral text",
            },
          );
          review(inverse);
          const restored = await client.call<StudioChangeSet>("change.apply", {
            id: inverse.id,
            proposalHash: inverse.proposalHash,
          });
          assert.equal(restored.status, "applied");
          unchanged(p);
          return {
            applied: true,
            restored: true,
            assetHash,
            scope: "Owned source only; no solver/external-I/O rollback",
          };
        } catch (error) {
          observations.push({
            entry: "mcp",
            status: "FAIL",
            message: String(error),
            sourceUnchanged: workspaceFingerprint(p) === expectedFingerprint,
            assetUnchanged: hashFile(join(p, asset)) === assetHash,
          });
          throw error;
        } finally {
          await client.close();
        }
      },
    },
  ],
  [
    process.argv[1]!,
    contractPath,
    fixturePath,
    bindingPath,
    preactor,
    ...Object.keys(deps.metafile!.inputs),
  ],
  () => {
    const p = join(out, "observations.json");
    writeFileSync(
      p,
      JSON.stringify(
        { observations, qualification: "NOT_RUN", formalAdmission: false },
        null,
        2,
      ),
    );
    return [
      p,
      join(root, asset),
      ...[
        "scripts/runtime.json",
        "scenes/main.game.json",
        "assets/native-resources.json",
        note,
      ].map((p) => join(root, p)),
    ];
  },
);
