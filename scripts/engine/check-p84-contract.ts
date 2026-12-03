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
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { Ajv2020 } from "ajv/dist/2020.js";
import contract from "../../docs/design/R16-GAME-UI-AUDIO-CONTRACT.json" with { type: "json" };
import schemas from "../../docs/design/R16-TARGET-SOURCE-SCHEMAS.json" with { type: "json" };
import semantics from "../../docs/design/R16-TARGET-SOURCE-SEMANTICS.json" with { type: "json" };
import delivery from "../../docs/design/R16-DELIVERY-CONTRACT.json" with { type: "json" };
import measurement from "../../docs/design/R16-MEASUREMENT-CONTRACT.json" with { type: "json" };
import plan from "../../docs/design/ENGINE-FUNCTIONAL-PLAN.json" with { type: "json" };
import { GAME_SDK } from "../../studio/compiler/game-sdk-contract.ts";
import { gameSdkOperations } from "../../sdk/game-sdk/description.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { referenceMachine } from "./reference-machine.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";
import { CheckedEvidenceDigests } from "./checked-evidence-digests.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";

type Receipt = {
  status: string;
  cases: Array<{ id: string; status: string; details?: unknown }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
};
const base = "artifacts/engine-functional/r16-contract";
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, "run-")),
  files: string[] = [];
const deps = await build({
  entryPoints: ["scripts/engine/check-p84-contract.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
// Progress is written after evidence passes. Bind the immutable requirement
// projection below, rather than hashing the whole self-updating status ledger.
const sourceInputs = Object.keys(deps.metafile!.inputs).filter(
  (path) => path !== "docs/design/ENGINE-FUNCTIONAL-PLAN.json",
);
const digests = new CheckedEvidenceDigests();
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return value;
}
async function verifyReceipt(path: string, ids: string[]) {
  const r = readJson<Receipt>(path);
  assert.equal(r.status, "PASS", path);
  assert.deepEqual(
    r.cases.map((c) => c.id),
    ids,
  );
  assert(r.cases.every((c) => c.status === "PASS"));
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.skips, []);
  assert.deepEqual(r.changedInputs, []);
  const all = { ...r.hashes, ...r.artifactHashes };
  await digests.prefetch(Object.keys(all));
  for (const [p, h] of Object.entries(all)) assert.equal(digests.hash(p), h, p);
  files.push(path);
  return r;
}
async function runPreparation(script: string, task: string, ids: string[]) {
  const parent = resolve("artifacts/engine-functional/R16", task);
  const before = new Set(existsSync(parent) ? readdirSync(parent) : []);
  const proc = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
  raw(task + "-process", {
    exit: proc.status,
    error: proc.error?.message,
    stdout: proc.stdout,
    stderr: proc.stderr,
  });
  const added = readdirSync(parent).filter((p) => !before.has(p));
  assert.equal(added.length, 1, task);
  const path = join(parent, added[0]!, "result.json");
  assert.equal(proc.status, 0, proc.stdout + proc.stderr);
  assert(!proc.error);
  return { path, report: await verifyReceipt(path, ids) };
}
await runEngineGate(
  "R16",
  contract.identity,
  "P84-01",
  "CONTRACT",
  [
    {
      id: "P84-01-C1",
      async run() {
        assert.equal(contract.sdk.version, GAME_SDK.version);
        assert.equal(contract.sdk.backend, GAME_SDK.backend);
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        assert.deepEqual(contract.sdk.newPublicOperations, []);
        assert.equal(
          contract.sdk.targetSelectionStatus,
          "NOT_IMPLEMENTED_UNAVAILABLE",
        );
        for (const feature of contract.matrix) {
          assert.deepEqual(Object.keys(feature.current).sort(), [
            "compiler",
            "engine",
            "guest",
            "player",
            "studio",
          ]);
          assert.deepEqual(
            Object.keys(feature.target).sort(),
            Object.keys(feature.current).sort(),
          );
          assert.equal(feature.qualification, "NOT_RUN");
          for (const p of feature.sources) assert(existsSync(p), p);
        }
        const parent = await verifyReceipt(
          contract.entry.currentRevisionEvidence.closing,
          ["P83-02-C1", "P83-02-C2", "P83-02-C3", "P83-02-C4"],
        );
        const strict = readJson<{
          status: string;
          cases: Array<{ status: string }>;
        }>(contract.entry.currentRevisionEvidence.strictPlanning);
        assert.equal(strict.status, "PASS");
        assert.equal(strict.cases.length, 4);
        assert(strict.cases.every((c) => c.status === "PASS"));
        assert.equal(
          contract.entry.currentRevisionEvidence.rustIgnoredUnaccepted,
          112,
        );
        return raw("layered-delivery-and-entry", {
          matrix: contract.matrix,
          selection: contract.sdk.targetSelection,
          prerequisite: contract.entry.currentRevisionEvidence,
          currentParentCases: parent.cases.map((c) => c.id),
          scope:
            "R15 bytes verified; R16 target unavailable. Contract acceptance is not UI/audio delivery.",
        });
      },
    },
    {
      id: "P84-01-C2",
      run() {
        assert.deepEqual(
          contract.sdk.operationContracts.map((o) => o.name),
          contract.sdk.operations,
        );
        for (const row of contract.sdk.operationContracts) {
          const installed = gameSdkOperations.find((o) => o.name === row.name);
          assert(installed, row.name);
          assert(installed.cost.length > 15);
          assert(installed.visibility.length > 15);
          for (const field of [
            "complexity",
            "result",
            "visibility",
            "invalidation",
            "overBudget",
          ] as const)
            assert(row[field].length > 30, row.name + field);
        }
        assert.equal(measurement.budgets.hostQueuedRequests, 16);
        assert.equal(measurement.budgets.decodeLanes, 1);
        assert.equal(measurement.work.hotPcmDecodes, 0);
        assert.equal(measurement.work.textOnlyLayoutNodes, 1);
        assert.equal(measurement.work.fixturePcmBytes, 4 * 48000 * 2 * 4);
        assert.equal(
          delivery.device.bounds.queuedOperations,
          measurement.budgets.hostAudioQueuedOperations,
        );
        assert.equal(
          delivery.device.bounds.operationTimeoutMs,
          measurement.budgets.deviceOperationTimeoutMs,
        );
        assert(delivery.failure.includes("external"));
        assert(delivery.device.lifecycle.includes("await device close"));
        assert(contract.audio.rollback.includes("already emitted sound"));
        return raw("cost-budget-visibility-and-failure", {
          operations: contract.sdk.operationContracts,
          budgets: measurement.budgets,
          work: measurement.work,
          device: delivery.device,
          failure: delivery.failure,
          qualification: "NOT_RUN",
        });
      },
    },
    {
      id: "P84-01-C3",
      async run() {
        const current = await runPreparation(
          "scripts/engine/check-r16-current-admission.ts",
          "current-admission",
          [
            "fresh-full-fixture-sdk-types-and-template-closure",
            "current-compiler-rejects-invalid-selections-bindings-resources-and-permission-shape",
            "actual-ui-kernel-source-layout-hit-and-negative-documents",
            "ordinary-sdk-commits-ui-and-voices-denied-writer-discards-tick",
          ],
        );
        const shape = await runPreparation(
          "scripts/engine/check-r16-target-source-shapes.ts",
          "target-source-shapes",
          [
            "six-exact-target-envelopes-full-neutral-scale-and-font-identity",
            "reject-unknown-fields-wrong-versions-types-and-explicit-capacity-overflow",
          ],
        );
        assert.equal(
          (current.report.cases[1]!.details as { rows: unknown[] }).rows.length,
          18,
        );
        assert.equal(
          (current.report.cases[2]!.details as { negatives: unknown[] })
            .negatives.length,
          7,
        );
        assert.equal(
          (shape.report.cases[1]!.details as { rows: unknown[] }).rows.length,
          30,
        );
        return raw("ordinary-current-admission-and-target-declarations", {
          current: current.path,
          targetShapes: shape.path,
          scope:
            "Actual installed current positive/negative admission, SDK and template closure; target Schema examples only, not compiler registration.",
        });
      },
    },
    {
      id: "P84-01-C4",
      async run() {
        assert(contract.frozen);
        assert.deepEqual(contract.remainingDecisions, []);
        assert(semantics.frozen);
        assert(delivery.frozen);
        assert(measurement.frozen);
        assert.deepEqual(delivery.remainingDecisions, []);
        assert.deepEqual(measurement.remainingDecisions, []);
        assert.deepEqual(semantics.remainingBeforeFreeze, []);
        for (const [p, h] of Object.entries(contract.freeze.contracts))
          assert.equal(hashFile(p), h, p);
        const frozen = readJson<{ after: Record<string, string> }>(
          contract.freeze.receipt,
        );
        for (const [p, h] of Object.entries(frozen.after))
          assert.equal(hashFile(p), h, p);
        const planned = plan.rounds.find((r) => r.code === "R16")!.fixture;
        for (const [k, v] of Object.entries(planned))
          assert.deepEqual(
            (contract.fixture as Record<string, unknown>)[k],
            v,
            k,
          );
        const reference = referenceMachine();
        assert.equal(reference.id, measurement.reference.id);
        assert.equal(measurement.fixture.cycles, 30);
        assert.deepEqual(measurement.fixture.dpiScales, [1, 1.5, 2]);
        assert.equal(measurement.fixture.repetitions, 3);
        const ajv = new Ajv2020({ strict: true, allErrors: true });
        ajv.addSchema(schemas);
        const rows = [];
        for (const journey of [false, true]) {
          const f = createUiAudioTargetFixture(
            join(out, journey ? "journey" : "steady"),
          );
          files.push(...f.files);
          const examples: Array<[string, unknown]> = [
            ["document", f.document],
            ["catalog", f.catalog],
            ["audioSource", f.audio],
            ...f.components.map((c): [string, unknown] => [
              c.type.split(":")[1]!,
              c.data,
            ]),
          ];
          for (const [name, value] of examples) {
            const validate = ajv.getSchema(schemas.$id + "#/$defs/" + name)!;
            assert(validate(value), JSON.stringify(validate.errors));
          }
          assert.equal(f.document.nodes.length, 204);
          assert.equal(f.audio.voices.length, 32);
          assert.equal(f.resources.length, 5);
          const ids = new Set<string>();
          let textBytes = 0;
          for (const n of f.document.nodes) {
            assert.equal(typeof n.id, "string");
            assert(!ids.has(n.id as string));
            assert(n.parent === null || ids.has(n.parent as string));
            ids.add(n.id as string);
            textBytes += Buffer.byteLength(n.text as string);
            if (n.parent === "list") {
              assert.deepEqual(n.anchors_min, [0, 0]);
              assert.deepEqual(n.anchors_max, [1, 0]);
              assert.deepEqual(n.offsets, [0, 0, 0, 0]);
              assert.equal(n.fixed_list, null);
            }
          }
          assert(textBytes <= 65536);
          assert.equal(
            f.document.nodes.filter((n) => n.parent === "list").length,
            200,
          );
          assert.deepEqual(
            f.audio.buses.map((b) => b.id),
            ["bus:master", "bus:effects"],
          );
          assert.equal(new Set(f.audio.voices.map((v) => v.id)).size, 32);
          for (const resource of f.resources) {
            const expected = measurement.fixture.resources.find(
              (r) => r.id === resource.id,
            )!;
            assert(expected);
            assert.equal(
              hashFile(join(f.root, resource.projectPath)),
              expected.sourceHash,
            );
            assert.equal(
              readFileSync(join(f.root, resource.projectPath)).length,
              expected.bytes,
            );
          }
          const proc = spawnSync(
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
              join(f.root, "scripts/game-sdk.d.ts"),
              join(f.root, "scripts/ui-audio.ts"),
            ],
            { encoding: "utf8", windowsHide: true, timeout: 30000 },
          );
          raw("target-types-" + journey, {
            exit: proc.status,
            error: proc.error?.message,
            stdout: proc.stdout,
            stderr: proc.stderr,
          });
          assert.equal(proc.status, 0, proc.stdout + proc.stderr);
          assert(!proc.error);
          assert.throws(() => prepareNativeProjectDefinition(f.root), {
            code: "NATIVE_PROJECT_VERSION",
          });
          rows.push({
            root: f.root,
            journey,
            nodes: 204,
            voices: 32,
            resources: f.resources,
            targetAdmission: "UNAVAILABLE_AS_REQUIRED",
          });
        }
        await digests.verifyUnchangedAsync();
        assert.equal(digests.resources.openFiles, 0);
        assert.equal(digests.resources.buffers, 0);
        return raw("frozen-fixtures-measurement-and-dependency-integrity", {
          rows,
          planRequirements: {
            identity: plan.identity,
            round: "R16",
            fixture: planned,
            cases: plan.rounds
              .find((r) => r.code === "R16")!
              .tasks[0]!.cases.map(({ id, scenario, expected }) => ({
                id,
                scenario,
                expected,
              })),
          },
          delivery,
          measurement,
          reference,
          evidenceWork: digests.work,
          evidenceResources: digests.resources,
          scope:
            "Exact executable source examples and measurement targets; actual baseline and all implementation/device cases NOT_RUN.",
        });
      },
    },
  ],
  [
    ...sourceInputs,
    ...nativeRuntimeEvidenceSources(),
    "scripts/engine/check-r16-current-admission.ts",
    "scripts/engine/check-r16-target-source-shapes.ts",
    "target/debug/ui-runtime.exe",
    "target/debug/game-runtime.exe",
    contract.freeze.receipt,
    "node_modules/typescript/lib/typescript.js",
    "node_modules/ajv/package.json",
    ...measurement.endpointCapture.sourceAudit,
  ],
  () => files,
);
