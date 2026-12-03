import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  captureChangeSetAssetSource,
  fingerprintChangeSetAssetSource,
  fingerprintChangeSetAssetSourceAsync,
} from "./asset-source-snapshot.ts";
import { CHANGESET_SOURCE_BUDGET } from "./source-snapshot.ts";
const sha = (b: string | Buffer) =>
  createHash("sha256").update(b).digest("hex");
function fixture(extension = "glb", size = 33 * 1024 * 1024) {
  const root = mkdtempSync(resolve("artifacts/import-snapshot-")),
    importId = "fixture:import/model",
    base = `models/imports/${sha(importId)}`,
    path = `assets/model.${extension}`,
    projectPath = `${base}/source/${path}`,
    bytes = Buffer.alloc(size, 19);
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "assets"));
  mkdirSync(join(root, base, "source/assets"), { recursive: true });
  writeFileSync(
    join(root, "scripts/runtime.json"),
    JSON.stringify({
      version: "game-project/10",
      resource_catalog: "assets/runtime.json",
    }),
  );
  writeFileSync(
    join(root, "assets/runtime.json"),
    JSON.stringify({ version: "native-resource-catalog/3", resources: [] }),
  );
  writeFileSync(join(root, projectPath), bytes);
  const descriptor = {
    schemaVersion: "1.0.0",
    kind: "imported-mesh",
    importerVersion: "forgepilot-gltf/2",
    importId,
    modelId: "fixture:model/main",
    resourceId: "fixture:mesh/main",
    units: "meters",
    coordinateSystem: "right-handed-y-up",
    sourcePath: path,
    sourceHash: sha(bytes),
    mappingPath: `${base}/identities.json`,
    overridesPath: `${base}/overrides.json`,
    sources: [{ path, projectPath, bytes: bytes.length, sha256: sha(bytes) }],
  };
  const save = () =>
    writeFileSync(
      join(root, base, "model.import.json"),
      JSON.stringify(descriptor),
    );
  save();
  return { root, base, descriptor, projectPath, save };
}
// Transport fixtures intentionally do not claim GLB decode or runtime support.
await test("owned model binary uses asset budget with complete sync/async fingerprints", async () => {
  const f = fixture(),
    s = captureChangeSetAssetSource(f.root);
  assert.equal(s.hashes.get(f.projectPath), f.descriptor.sourceHash);
  assert.equal(s.fingerprint, fingerprintChangeSetAssetSource(f.root));
  assert.equal(
    s.fingerprint,
    await fingerprintChangeSetAssetSourceAsync(f.root),
  );
  assert(
    s
      .readSelected([`${f.base}/model.import.json`])
      .has(`${f.base}/model.import.json`),
  );
});
await test("owned model bytes still require their recorded hash", async () => {
  const f = fixture();
  f.descriptor.sources[0].sha256 = "0".repeat(64);
  f.save();
  assert.throws(() => captureChangeSetAssetSource(f.root), {
    code: "NATIVE_RESOURCE_HASH_MISMATCH",
  });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(f.root), {
    code: "NATIVE_RESOURCE_HASH_MISMATCH",
  });
});
await test("owned model size and project path remain checked", async () => {
  for (const field of ["bytes", "projectPath"] as const) {
    const f = fixture();
    if (field === "bytes") f.descriptor.sources[0].bytes--;
    else f.descriptor.sources[0].projectPath = "assets/model.glb";
    f.save();
    assert.throws(() => captureChangeSetAssetSource(f.root), {
      code: "CHANGESET_ASSET_METADATA_INVALID",
    });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(f.root), {
      code: "CHANGESET_ASSET_METADATA_INVALID",
    });
  }
});
await test("owned descriptor must match its import identity directory", () => {
  const f = fixture();
  f.descriptor.importId = "fixture:import/other";
  f.save();
  assert.throws(() => captureChangeSetAssetSource(f.root), {
    code: "CHANGESET_ASSET_METADATA_INVALID",
  });
});
await test("owned JSON and source text do not gain binary exemptions", () => {
  for (const extension of ["gltf", "ts"]) {
    const f = fixture(extension, CHANGESET_SOURCE_BUDGET.bytes + 1);
    assert.throws(() => captureChangeSetAssetSource(f.root), {
      code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
    });
  }
});
await test("owned binary still obeys the existing individual asset limit", () => {
  const f = fixture("glb", 65 * 1024 * 1024);
  assert.throws(() => captureChangeSetAssetSource(f.root), {
    code: "CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED",
  });
});
await test("owned import metadata retains its existing 2 MiB limit", async () => {
  const f = fixture();
  Object.assign(f.descriptor, {
    compatibilityReport: { note: "x".repeat(1100000) },
  });
  f.save();
  const s = captureChangeSetAssetSource(f.root);
  assert.equal(
    s.fingerprint,
    await fingerprintChangeSetAssetSourceAsync(f.root),
  );
  Object.assign(f.descriptor, {
    compatibilityReport: { note: "x".repeat(2 * 1024 * 1024) },
  });
  f.save();
  assert.throws(() => captureChangeSetAssetSource(f.root), {
    code: "CHANGESET_ASSET_METADATA_INVALID",
  });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(f.root), {
    code: "CHANGESET_ASSET_METADATA_INVALID",
  });
});
