import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import {
  captureChangeSetAssetSource,
  fingerprintChangeSetAssetSource,
  fingerprintChangeSetAssetSourceAsync,
} from "../../studio/workspace/changesets/asset-source-snapshot.ts";
import { workspaceFingerprint } from "../../studio/workspace/workspace-fingerprint.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";
import { nativeMcpClient } from "../r10/native-mcp-client.ts";
import { inventorySync } from "../../studio/workspace/changesets/source-snapshot.ts";
import { StudioCommandRegistry } from "../../studio/workspace/studio-command-registry.ts";
import { StudioChangeSetService } from "../../studio/workspace/changesets/index.ts";

const baselinePath =
  "artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-OFOu2F/result.json";
const baseline = readJson(baselinePath),
  preactorPath = Object.keys(baseline.hashes).find((p) =>
    p.endsWith("preactor.json"),
  );
assert.equal(hashFile(preactorPath), baseline.hashes[preactorPath]);
const fixture = readJson(preactorPath);
assert.equal(hashFile(join(fixture.root, fixture.asset)), fixture.assetHash);
const parent = resolve("artifacts/engine-functional/r17-asset-snapshot-v2");
fs.mkdirSync(parent, { recursive: true });
const out = fs.mkdtempSync(join(parent, "run-"));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(
  out,
  "owned-compute-service",
);
const clone = (name) => {
  const root = join(out, name);
  fs.cpSync(fixture.root, root, { recursive: true });
  return root;
};
const patch = (root, p, fn) => {
  const f = join(root, p),
    v = readJson(f);
  fn(v);
  fs.writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
};
const deps = await build({
  entryPoints: [
    process.argv[1],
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
await runEngineGate(
  "R17",
  "r17-studio-ai-delivery/1",
  "P88-01-asset-snapshot-v2",
  "CURRENT_ASSET_SOURCE_BOUNDARIES_NOT_MEMORY_QUALIFICATION",
  [
    {
      id: "streamed-private-copy-complete-fingerprint-and-small-selected-bytes",
      async run() {
        const root = clone("copy"),
          candidate = join(out, "candidate"),
          before = workspaceFingerprint(root);
        let maxRead = 0;
        const old = fs.readSync;
        fs.readSync = function (...args) {
          maxRead = Math.max(
            maxRead,
            typeof args[3] === "number" ? args[3] : 0,
          );
          return Reflect.apply(old, fs, args);
        };
        syncBuiltinESMExports();
        let captured;
        try {
          captured = captureChangeSetAssetSource(root, candidate);
        } finally {
          fs.readSync = old;
          syncBuiltinESMExports();
        }
        assert(maxRead <= 65536);
        assert.equal(captured.fingerprint, before);
        assert.equal(workspaceFingerprint(candidate), before);
        assert.equal(await fingerprintChangeSetAssetSourceAsync(root), before);
        assert.equal(fingerprintChangeSetAssetSource(root), before);
        assert.notEqual(
          fs.statSync(join(root, fixture.asset)).ino,
          fs.statSync(join(candidate, fixture.asset)).ino,
        );
        const selected = captured.readSelected([
          "docs/asset-capacity-note.txt",
        ]);
        assert.equal(selected.size, 1);
        assert.equal(
          selected.values().next().value.toString(),
          "neutral before\n",
        );
        assert.throws(() => captured.readSelected([fixture.asset]), {
          code: "CHANGESET_SELECTED_BYTE_BUDGET_EXCEEDED",
        });
        const fd = fs.openSync(join(candidate, fixture.asset), "r+");
        try {
          fs.writeSync(fd, Buffer.from([0]), 0, 1, 0);
        } finally {
          fs.closeSync(fd);
        }
        assert.equal(hashFile(join(root, fixture.asset)), fixture.assetHash);
        assert.throws(() => captureChangeSetAssetSource(candidate), {
          code: "NATIVE_RESOURCE_HASH_MISMATCH",
        });
        return {
          maxRead,
          privateInodes: true,
          selectedBytes: 15,
          fullFingerprint: true,
          changedLargeAssetRejected: true,
        };
      },
    },
    {
      id: "same-size-external-asset-conflict-and-selected-before-image-conflict",
      async run() {
        const root = clone("conflict"),
          snapshot = captureChangeSetAssetSource(root);
        const fd = fs.openSync(join(root, fixture.asset), "r+");
        try {
          fs.writeSync(fd, Buffer.from([0]), 0, 1, 0);
        } finally {
          fs.closeSync(fd);
        }
        await assert.rejects(() => fingerprintChangeSetAssetSourceAsync(root), {
          code: "NATIVE_RESOURCE_HASH_MISMATCH",
        });
        assert.notEqual(workspaceFingerprint(root), snapshot.fingerprint);
        return { externalConflictRejected: true };
      },
    },
    {
      id: "source-budget-counts-undeclared-bytes-separately",
      async run() {
        const root = clone("source-budget");
        fs.mkdirSync(join(root, "notes"));
        fs.writeFileSync(
          join(root, "notes/undeclared.png"),
          Buffer.alloc(32 * 1024 * 1024 + 1),
        );
        assert.throws(() => captureChangeSetAssetSource(root), {
          code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
        });
        await assert.rejects(() => fingerprintChangeSetAssetSourceAsync(root), {
          code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
        });
        return { extensionDoesNotGrantAssetBudget: true };
      },
    },
    {
      id: "conflicting-catalog-identities-and-oversized-asset",
      async run() {
        const root = clone("catalog-conflict");
        patch(root, "assets/native-resources.json", (c) =>
          c.resources.push({
            id: "image:conflicting",
            kind: "image",
            projectPath: fixture.asset,
            sourceHash: "0".repeat(64),
          }),
        );
        assert.throws(() => captureChangeSetAssetSource(root), {
          code: "NATIVE_RESOURCE_HASH_MISMATCH",
        });
        await assert.rejects(() => fingerprintChangeSetAssetSourceAsync(root), {
          code: "NATIVE_RESOURCE_HASH_MISMATCH",
        });
        const large = clone("oversized");
        fs.truncateSync(join(large, fixture.asset), 64 * 1024 * 1024 + 1);
        assert.throws(() => captureChangeSetAssetSource(large), {
          code: "CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED",
        });
        return {
          conflictingHashesRejected: true,
          perAssetLimitBytes: 67108864,
        };
      },
    },
    {
      id: "candidate-cannot-exceed-separated-32mib-source-budget",
      run() {
        const root = clone("candidate-source-limit");
        const assets = new Set(
          readJson(join(root, "assets/native-resources.json")).resources.map(
            (r) => r.projectPath,
          ),
        );
        const sourceBytes = inventorySync(root, true)
          .files.filter((e) => !assets.has(e.relativePath))
          .reduce((n, e) => n + e.stats.size, 0);
        fs.mkdirSync(join(root, "notes"));
        fs.writeFileSync(
          join(root, "notes/source-capacity.bin"),
          Buffer.alloc(32 * 1024 * 1024 - sourceBytes),
        );
        const before = workspaceFingerprint(root),
          scratch = join(out, "candidate-budget-scratch");
        fs.mkdirSync(scratch);
        const registry = new StudioCommandRegistry({
          projectRoot: root,
          kernelCliPath: resolve("target/debug/kernelctl.exe"),
        });
        const service = new StudioChangeSetService({
          projectRoot: root,
          kernelCliPath: resolve("target/debug/kernelctl.exe"),
          previewDirectory: scratch,
          registry,
        });
        try {
          assert.throws(
            () =>
              service.prepareProposal({
                summary: "One byte over source capacity",
                operations: [
                  {
                    command: "project.file.create",
                    input: { path: "notes/extra.txt", content: "x" },
                  },
                ],
              }),
            { code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED" },
          );
          assert.equal(workspaceFingerprint(root), before);
          assert.deepEqual(fs.readdirSync(scratch), []);
          return {
            sourceBytes: 33554432,
            candidateExtraBytes: 1,
            sourceWrites: 0,
          };
        } finally {
          registry.dispose();
        }
      },
    },
    {
      id: "inverse-flag-cannot-bypass-separated-source-admission",
      async run() {
        const root = clone("inverse-source-limit");
        const assets = new Set(
          readJson(join(root, "assets/native-resources.json")).resources.map(
            (r) => r.projectPath,
          ),
        );
        const sourceBytes = inventorySync(root, true)
          .files.filter((e) => !assets.has(e.relativePath))
          .reduce((n, e) => n + e.stats.size, 0);
        fs.mkdirSync(join(root, "notes"));
        const padding = join(root, "notes/source-capacity.bin");
        fs.writeFileSync(
          padding,
          Buffer.alloc(32 * 1024 * 1024 + 1 - sourceBytes),
        );
        const before = workspaceFingerprint(root),
          registry = new StudioCommandRegistry({
            projectRoot: root,
            kernelCliPath: resolve("target/debug/kernelctl.exe"),
          });
        const service = new StudioChangeSetService({
          projectRoot: root,
          kernelCliPath: resolve("target/debug/kernelctl.exe"),
          registry,
        });
        const proposal = {
          summary: "An inverse flag is not an addressed rollback",
          operations: [
            {
              command: "project.file.create",
              input: { path: "notes/extra.txt", content: "x" },
            },
          ],
        };
        try {
          assert.throws(() => service.prepareProposal(proposal, true), {
            code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED",
          });
          await assert.rejects(
            () =>
              registry.prepareChangeSetProposal(proposal, { inverse: true }),
            { code: "CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED" },
          );
          assert.equal(workspaceFingerprint(root), before);
          assert(!fs.existsSync(join(root, "notes/extra.txt")));
          return {
            sourceBytes: 33554433,
            directAndSharedRejected: true,
            sourceWrites: 0,
          };
        } finally {
          registry.dispose();
        }
      },
    },
    {
      id: "malformed-selection-is-structured-unavailable",
      async run() {
        const root = clone("malformed");
        fs.writeFileSync(join(root, "assets/native-resources.json"), "{");
        assert.throws(() => captureChangeSetAssetSource(root), {
          code: "CHANGESET_ASSET_METADATA_INVALID",
        });
        await assert.rejects(() => fingerprintChangeSetAssetSourceAsync(root), {
          code: "CHANGESET_ASSET_METADATA_INVALID",
        });
        return { malformedMetadataRejected: true };
      },
    },
    {
      id: "actual-mcp-external-asset-edit-rejects-apply-without-source-write",
      async run() {
        const root = clone("mcp-conflict"),
          client = nativeMcpClient(root);
        try {
          await client.listTools();
          const proposed = await client.call(
            "change.propose",
            fixture.proposal,
          );
          assert.equal(proposed.status, "awaitingApproval");
          const asset = join(root, fixture.asset),
            fd = fs.openSync(asset, "r+");
          try {
            fs.writeSync(fd, Buffer.from([0]), 0, 1, 0);
          } finally {
            fs.closeSync(fd);
          }
          const externalHash = hashFile(asset),
            before = workspaceFingerprint(root);
          await assert.rejects(
            () =>
              client.call("change.apply", {
                id: proposed.id,
                proposalHash: proposed.proposalHash,
              }),
            /NATIVE_RESOURCE_HASH_MISMATCH|CHANGESET_BASE_CHANGED/,
          );
          assert.equal(workspaceFingerprint(root), before);
          assert.equal(hashFile(asset), externalHash);
          assert.equal(
            fs.readFileSync(join(root, "docs/asset-capacity-note.txt"), "utf8"),
            "neutral before\n",
          );
          return {
            externalEditPreserved: true,
            textWrites: 0,
            sourceFingerprintUnchanged: true,
          };
        } finally {
          await client.close();
        }
      },
    },
    {
      id: "source-junction-and-existing-candidate-rejected",
      async run() {
        const root = clone("links"),
          external = join(out, "external");
        fs.mkdirSync(external);
        fs.writeFileSync(
          join(external, "outside.txt"),
          "owned fixture outside source",
        );
        fs.symlinkSync(external, join(root, "linked"), "junction");
        assert.throws(() => captureChangeSetAssetSource(root), {
          code: "CHANGESET_SOURCE_KIND_UNSUPPORTED",
        });
        await assert.rejects(() => fingerprintChangeSetAssetSourceAsync(root), {
          code: "CHANGESET_SOURCE_KIND_UNSUPPORTED",
        });
        const clean = clone("destination");
        assert.throws(() => captureChangeSetAssetSource(clean, external), {
          code: "CHANGESET_PREVIEW_ROOT_INVALID",
        });
        assert.equal(
          fs.readFileSync(join(external, "outside.txt"), "utf8"),
          "owned fixture outside source",
        );
        return { sourceLinkRejected: true, existingDestinationUntouched: true };
      },
    },
    {
      id: "actual-asset-growth-is-bounded-and-descriptor-closes",
      run() {
        const root = clone("growth"),
          asset = join(root, fixture.asset),
          oldOpen = fs.openSync,
          oldRead = fs.readSync,
          oldClose = fs.closeSync;
        let target,
          grew = false,
          closed = false,
          bytes = 0,
          maxRead = 0;
        fs.openSync = function (...args) {
          const fd = Reflect.apply(oldOpen, fs, args);
          if (resolve(String(args[0])) === asset) target = fd;
          return fd;
        };
        fs.readSync = function (...args) {
          if (args[0] === target && !grew) {
            grew = true;
            const grow = oldOpen(asset, "r+");
            try {
              fs.ftruncateSync(grow, 64 * 1024 * 1024 + 1);
            } finally {
              oldClose(grow);
            }
          }
          const n = Reflect.apply(oldRead, fs, args);
          if (args[0] === target) {
            bytes += n;
            maxRead = Math.max(maxRead, n);
          }
          return n;
        };
        fs.closeSync = function (fd) {
          if (fd === target) closed = true;
          return oldClose(fd);
        };
        syncBuiltinESMExports();
        try {
          assert.throws(() => captureChangeSetAssetSource(root), {
            code: "CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED",
          });
          assert(grew && closed);
          assert.equal(bytes, 64 * 1024 * 1024 + 1);
          assert(maxRead <= 65536);
          return { bytes, maxRead, closed };
        } finally {
          fs.openSync = oldOpen;
          fs.readSync = oldRead;
          fs.closeSync = oldClose;
          syncBuiltinESMExports();
        }
      },
    },
    {
      id: "async-cancellation-during-asset-read-closes-descriptor",
      async run() {
        const root = clone("cancel"),
          sample = await fsp.open(join(root, fixture.asset), "r"),
          prototype = Object.getPrototypeOf(sample),
          oldRead = prototype.read;
        await sample.close();
        const controller = new AbortController();
        let bytes = 0,
          target;
        prototype.read = async function (...args) {
          const r = await Reflect.apply(oldRead, this, args);
          bytes += r.bytesRead;
          if (bytes > 1024 * 1024 && !controller.signal.aborted) {
            target = this.fd;
            controller.abort();
          }
          return r;
        };
        try {
          await assert.rejects(
            () => fingerprintChangeSetAssetSourceAsync(root, controller.signal),
            { name: "AbortError" },
          );
          assert(controller.signal.aborted && Number.isInteger(target));
          assert.throws(() => fs.fstatSync(target), { code: "EBADF" });
          assert(bytes < 2 * 1024 * 1024);
          return { bytes, closed: true };
        } finally {
          prototype.read = oldRead;
        }
      },
    },
  ],
  [
    process.argv[1],
    baselinePath,
    preactorPath,
    "docs/design/R17-ASSET-SNAPSHOT-CONTRACT-v2.json",
    ...Object.keys(deps.metafile.inputs),
  ],
);
