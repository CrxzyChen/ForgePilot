import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { callImportMcp as callMcp } from './fixtures/check-import-mcp-preview.ts';
const callImportMcp = <T = unknown>(
  root: string,
  name: string,
  args: Record<string, unknown>,
  options = {},
) =>
  callMcp<T>(root, name, args, {
    ...options,
    ...(process.argv.includes("--expression")
      ? { maxOutputBytes: 64 * 1024 * 1024 }
      : {}),
  });
type Proposal = { id: string; proposalHash: string };
const base = JSON.parse(readFileSync(process.argv[2], "utf8")),
  evidence = mkdtempSync(resolve("artifacts/p51-morph-reimport-")),
  root = join(evidence, "project");
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === ".aigame" || s === ".git"),
});
const read = (p: string) => readFileSync(join(root, p), "utf8"),
  hash = (v: string | Uint8Array) =>
    createHash("sha256").update(v).digest("hex");
const info = base.info,
  morphInfo = info.morphResources[0],
  morphPath = morphInfo.path;
const original = read(morphPath),
  local = JSON.parse(original);
local.tracks[0].keys[1].value = 1.5;
const edit = (morph: unknown) => {
  const preview = callImportMcp<{ operations: unknown[] }>(
    root,
    "animation.morph.preview",
    {
      sourcePath: info.animationPath,
      modelPath: info.modelPath,
      morphPath,
      ...(morphInfo.meshBindingId
        ? { meshBindingId: morphInfo.meshBindingId }
        : { skinId: morphInfo.skinId }),
      expectedSourceHash: hash(read(info.animationPath)),
      expectedModelHash: hash(read(info.modelPath)),
      expectedMorphHash: hash(read(morphPath)),
      morph,
    },
  );
  const p = callImportMcp<Proposal>(root, "change.propose", {
    summary: "Local expression edit",
    operations: preview.operations,
  });
  callImportMcp(root, "change.apply", p);
  return p;
};
const localEdit = edit(local),
  localText = read(morphPath);
const { document, binary } = readGlbContainer(
  readFileSync(join(root, "source.glb")),
);
(document.meshes as { weights: number[] }[])[0].weights[0] = 0.4;
const json = Buffer.from(JSON.stringify(document)),
  padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
json.copy(padded);
const bytes = Buffer.alloc(28 + padded.length + binary!.length);
bytes.writeUInt32LE(0x46546c67, 0);
bytes.writeUInt32LE(2, 4);
bytes.writeUInt32LE(bytes.length, 8);
bytes.writeUInt32LE(padded.length, 12);
bytes.writeUInt32LE(0x4e4f534a, 16);
padded.copy(bytes, 20);
bytes.writeUInt32LE(binary!.length, 20 + padded.length);
bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
Buffer.from(binary!).copy(bytes, 28 + padded.length);
writeFileSync(join(root, "updated.glb"), bytes);
const args = {
  ...base.args,
  sourcePath: "updated.glb",
  expectedSourceHash: hash(bytes),
  descriptorPath: info.descriptorPath,
  expectedDescriptorHash: info.descriptorHash,
};
type Preview = {
  identity: { conflicts: { sourceKey: string; previousIds: string[] }[] };
  morphMerge: {
    resources: Record<
      string,
      {
        targets: { defaultWeight: number }[];
        tracks: { keys: { value: number }[] }[];
      }
    > | null;
    conflicts: { path: string; reason: string }[];
  };
  commitGuards: Record<string, unknown>;
};
const unresolved = callImportMcp<Preview>(
  root,
  "animation.import.preview_reimport",
  args,
);
assert(unresolved.identity.conflicts.length);
const resolutions = unresolved.identity.conflicts.map((c) => {
  assert.equal(c.previousIds.length, 1);
  return { sourceKey: c.sourceKey, previousId: c.previousIds[0] };
});
const resolved = { ...args, resolutions };
const preview = callImportMcp<Preview>(
  root,
  "animation.import.preview_reimport",
  resolved,
);
assert.deepEqual(preview.morphMerge.conflicts, []);
const expression =
  preview.morphMerge.resources![morphInfo.meshBindingId ?? morphInfo.skinId];
assert.equal(expression.targets[0].defaultWeight, 0.4);
assert.equal(expression.tracks[0].keys[1].value, 1.5);
assert.equal(read(morphPath), localText);
const conflictEdit = edit({
  ...local,
  targets: local.targets.map((t: object) => ({ ...t, defaultWeight: 0.8 })),
});
const conflictText = read(morphPath),
  conflict = callImportMcp<Preview>(
    root,
    "animation.import.preview_reimport",
    resolved,
  );
assert.equal(conflict.morphMerge.resources, null);
assert(
  conflict.morphMerge.conflicts.some((c) => c.path.endsWith("/defaultWeight")),
);
assert.equal(read(morphPath), conflictText);
const rollback = (p: Proposal) => {
  const undo = callImportMcp<Proposal>(root, "change.propose_rollback", {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: "Undo expression reimport test",
  });
  callImportMcp(root, "change.apply", undo);
  return undo;
};
rollback(conflictEdit);
assert.equal(read(morphPath), localText);
const propose = () =>
  callImportMcp<Proposal>(root, "change.propose", {
    summary: "Merge upstream defaults and local expression keys",
    operations: [
      {
        command: "animation.import.reimport",
        input: { ...resolved, ...preview.commitGuards },
      },
    ],
  });
const stale = propose();
writeFileSync(join(root, morphPath), localText + "\n");
const rejected = callImportMcp(root, "change.apply", stale, {
  expectError: true,
});
assert.match(
  JSON.stringify(rejected),
  /changed|STALE|BASELINE|CONFLICT|revisions/i,
);
assert.equal(read(morphPath), localText + "\n");
writeFileSync(join(root, morphPath), localText);
const sourceBefore = read(info.animationPath),
  modelBefore = read(info.modelPath),
  descriptorBefore = read(info.descriptorPath),
  manifestBefore = read("assets/asset-manifest.json");
const applied = propose();
callImportMcp(root, "change.apply", applied);
const merged = JSON.parse(read(morphPath));
assert.equal(merged.targets[0].defaultWeight, 0.4);
assert.equal(merged.tracks[0].keys[1].value, 1.5);
assert.equal(merged.meshSourceHash, hash(read(info.modelPath)));
assert.equal(merged.id, JSON.parse(original).id);
callImportMcp(root, "animation.import.query", {
  descriptorPath: info.descriptorPath,
  expectedDescriptorHash: hash(read(info.descriptorPath)),
});
const undo = rollback(applied);
assert.equal(read(morphPath), localText);
assert.equal(read(info.animationPath), sourceBefore);
assert.equal(read(info.modelPath), modelBefore);
assert.equal(read(info.descriptorPath), descriptorBefore);
assert.equal(read("assets/asset-manifest.json"), manifestBefore);
writeFileSync(
  join(evidence, "result.json"),
  JSON.stringify(
    {
      passed: true,
      root,
      localEdit,
      conflict,
      resolutions,
      stale,
      rejected,
      applied,
      undo,
      merged,
    },
    null,
    2,
  ),
);
console.log(
  `PASS morph reimport local/upstream merge, conflict preservation, stale rejection, reconstruction and exact inverse: ${evidence}`,
);
