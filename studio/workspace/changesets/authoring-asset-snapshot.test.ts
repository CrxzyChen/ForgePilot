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
const root = mkdtempSync(resolve("artifacts/authoring-assets-"));
mkdirSync(join(root, "assets"));
mkdirSync(join(root, "scripts"));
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
// Snapshot transport fixture, not evidence of image decoding/renderability.
const bytes = Buffer.alloc(33 * 1024 * 1024, 17),
  path = "assets/import.png";
writeFileSync(join(root, path), bytes);
const asset = {
  id: "image:fixture",
  kind: "image",
  status: "ready",
  path,
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
};
const save = (entry: object) =>
  writeFileSync(
    join(root, "assets/asset-manifest.json"),
    JSON.stringify({ schemaVersion: "1.0.0", assets: [entry] }),
  );
await test("registered authoring binaries use unchanged asset bounds and complete hashes", async () => {
  save(asset);
  const snap = captureChangeSetAssetSource(root);
  assert.equal(snap.hashes.get(path), asset.sha256);
  assert.equal(snap.fingerprint, fingerprintChangeSetAssetSource(root));
  assert.equal(
    snap.fingerprint,
    await fingerprintChangeSetAssetSourceAsync(root),
  );
  assert.equal(snap.readSelected(["scripts/runtime.json"]).size, 1);
});
await test("Project9 authoring assets retain current catalog admission and complete fingerprints", async () => {
  save(asset);
  const manifest = (version: string) =>
    writeFileSync(
      join(root, "scripts/runtime.json"),
      JSON.stringify({ version, resource_catalog: "assets/runtime.json" }),
    );
  manifest("game-project/9");
  try {
    const snap = captureChangeSetAssetSource(root);
    assert.equal(snap.hashes.get(path), asset.sha256);
    assert.equal(snap.fingerprint, fingerprintChangeSetAssetSource(root));
    assert.equal(
      snap.fingerprint,
      await fingerprintChangeSetAssetSourceAsync(root),
    );
  } finally {
    manifest("game-project/10");
  }
});
await test("unknown project versions remain rejected for large authoring assets", async () => {
  save(asset);
  const manifest = (version: string) =>
    writeFileSync(
      join(root, "scripts/runtime.json"),
      JSON.stringify({ version, resource_catalog: "assets/runtime.json" }),
    );
  manifest("game-project/11");
  try {
    assert.throws(() => captureChangeSetAssetSource(root), {
      code: "CHANGESET_ASSET_METADATA_INVALID",
    });
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), {
      code: "CHANGESET_ASSET_METADATA_INVALID",
    });
  } finally {
    manifest("game-project/10");
  }
});
await test("stale authoring asset hash fails sync and async", async () => {
  save({ ...asset, sha256: "0".repeat(64) });
  assert.throws(() => captureChangeSetAssetSource(root), {
    code: "NATIVE_RESOURCE_HASH_MISMATCH",
  });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), {
    code: "NATIVE_RESOURCE_HASH_MISMATCH",
  });
});
await test("unregistered bytes and text remain source-budgeted", () => {
  writeFileSync(
    join(root, path),
    Buffer.alloc(CHANGESET_SOURCE_BUDGET.bytes + 1, 17),
  );
  save({ ...asset, kind: "text" });
  assert.throws(() => captureChangeSetAssetSource(root), {
    code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
  });
});
await test("editable sources above the former32 MiB boundary retain complete sync/async fingerprints", async () => {
  const sourceRoot = mkdtempSync(
    resolve("artifacts/editable-source-capacity-"),
  );
  mkdirSync(join(sourceRoot, "scripts"));
  writeFileSync(
    join(sourceRoot, "scripts/runtime.json"),
    JSON.stringify({ version: "game-project/10" }),
  );
  const source = Buffer.alloc(10 * 1024 * 1024, 32);
  for (let i = 0; i < 4; i++)
    writeFileSync(join(sourceRoot, `source-${i}.ts`), source);
  const snapshot = captureChangeSetAssetSource(sourceRoot);
  assert.equal(snapshot.hashes.size, 5);
  assert.equal(
    snapshot.hashes.get("source-0.ts"),
    createHash("sha256").update(source).digest("hex"),
  );
  assert.equal(
    snapshot.fingerprint,
    fingerprintChangeSetAssetSource(sourceRoot),
  );
  assert.equal(
    snapshot.fingerprint,
    await fingerprintChangeSetAssetSourceAsync(sourceRoot),
  );
  writeFileSync(
    join(sourceRoot, "overflow.ts"),
    Buffer.alloc(25 * 1024 * 1024, 32),
  );
  assert.throws(() => captureChangeSetAssetSource(sourceRoot), {
    code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
  });
  await assert.rejects(fingerprintChangeSetAssetSourceAsync(sourceRoot), {
    code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
  });
});
await test("registered binary cannot exceed the existing per-file asset budget", () => {
  const large = Buffer.alloc(65 * 1024 * 1024, 5);
  writeFileSync(join(root, path), large);
  save({
    ...asset,
    bytes: large.length,
    sha256: createHash("sha256").update(large).digest("hex"),
  });
  assert.throws(() => captureChangeSetAssetSource(root), {
    code: "CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED",
  });
});
