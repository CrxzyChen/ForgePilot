import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import contract from "../../docs/design/R16-GAME-UI-AUDIO-CONTRACT.json" with { type: "json" };
import measurement from "../../docs/design/R16-MEASUREMENT-CONTRACT.json" with { type: "json" };
import plan from "../../docs/design/ENGINE-FUNCTIONAL-PLAN.json" with { type: "json" };
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { NativeUiHost } from "../../studio/runtime-host/native-ui-host.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { createUiAudioFixture } from "./ui-audio-fixture.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";
import { referenceMachine, processObservation } from "./reference-machine.ts";
import { percentile } from "./runtime-measurement.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";
import type { NativeAdvance } from "../../studio/contracts/session-data.ts";

const round = plan.rounds.find((r) => r.code === "R16")!,
  parent = round.tasks.find((t) => t.id === "P84-01")!;
assert.equal(
  parent.status,
  "PASSED",
  "P84-01 must pass before freezing/executing the baseline",
);
const parentPath = parent.evidence[0]!;
const parentReceipt = readJson<{
  status: string;
  scope: string;
  cases: Array<{ id: string; status: string }>;
  failures: unknown[];
  skips: unknown[];
}>(parentPath);
assert.equal(parentReceipt.status, "PASS");
assert.equal(parentReceipt.scope, "CONTRACT");
assert.deepEqual(
  parentReceipt.cases.map((c) => c.id),
  contract.acceptance.contract,
);
assert(parentReceipt.cases.every((c) => c.status === "PASS"));
assert.deepEqual(parentReceipt.failures, []);
assert.deepEqual(parentReceipt.skips, []);
const base = "artifacts/engine-functional/r16-baseline";
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, "run-")),
  files: string[] = [];
const runtime = resolve("target/release/game-runtime.exe"),
  ui = resolve("target/debug/ui-runtime.exe");
const dependencies = await build({
  entryPoints: ["scripts/engine/check-p84-baseline.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const sourceInputs = Object.keys(dependencies.metafile!.inputs).filter(
  (p) => p !== "docs/design/ENGINE-FUNCTIONAL-PLAN.json",
);
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return value;
}
let current: ReturnType<typeof createUiAudioFixture>,
  target: ReturnType<typeof createUiAudioTargetFixture>;
async function measure(batch: number, observed: boolean, repetition: number) {
  console.log(
    `R16 current baseline batch=${batch} observed=${observed} repetition=${repetition}`,
  );
  const samples: NativeAdvance[] = [];
  let session: NativeProjectSession | undefined,
    warm: ReturnType<typeof processObservation> | undefined,
    final: ReturnType<typeof processObservation> | undefined,
    state: unknown,
    coldReadyMs: number | null = null,
    closeMs: number | null = null,
    failure: unknown = null;
  const start = performance.now();
  try {
    session = await NativeProjectSession.open(current.root, runtime, {
      render: false,
      observe: false,
      observeTiming: observed,
      observeSdkAccess: observed,
    });
    coldReadyMs = performance.now() - start;
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(session.pid!);
      const receipt: NativeAdvance = await session.advance(
        Array.from({ length: batch }, () => []),
      );
      samples.push(receipt);
      if (receipt.failure) {
        failure = { phase: "advance", tick, ...receipt.failure };
        break;
      }
      assert.equal(receipt.next_tick, tick + batch);
    }
    final = processObservation(session.pid!);
    if (!failure) state = await session.checkpoint();
  } catch (error) {
    failure = { phase: "host", error: String(error) };
  } finally {
    if (session) {
      const closing = performance.now();
      await session.close();
      closeMs = performance.now() - closing;
      assert.equal(session.transportResidency.childProcesses, 0);
      assert.equal(session.transportResidency.queuedRequests, 0);
    }
  }
  const timings = samples
    .flatMap((s) => s.timing?.records ?? [])
    .filter((r) => r.tick >= 120 && r.committed)
    .map((r) => r.elapsed_ms);
  const stateHash = state
    ? createHash("sha256").update(JSON.stringify(state)).digest("hex")
    : null;
  const row = {
    batch,
    observed,
    repetition,
    status: failure ? "FAIL" : "PASS",
    failure,
    coldReadyMs,
    closeMs,
    committedTicks: samples.at(-1)?.next_tick ?? 0,
    samples: timings.length,
    p95Ms: timings.length ? percentile(timings, 0.95) : null,
    p99Ms: timings.length ? percentile(timings, 0.99) : null,
    meanProcessCpuMsPerTick:
      warm && final ? (final.cpuMs - warm.cpuMs) / 600 : null,
    warm,
    final,
    stateHash,
    scope:
      "CURRENT_PROJECT9_VOICE_CLOCK_UI_STATE_CPU_ONLY_NOT_TARGET_UI_AUDIO_DEVICE_QUALIFICATION",
  };
  const trace = join(out, `trace-${batch}-${observed}-${repetition}.json.gz`);
  writeFileSync(
    trace,
    gzipSync(Buffer.from(JSON.stringify({ row, samples, state }))),
  );
  files.push(trace);
  return { ...row, trace };
}
await runEngineGate(
  "R16",
  contract.identity,
  "P84-02",
  "BASELINE",
  [
    {
      id: "P84-02-C1",
      run() {
        current = createUiAudioFixture(join(out, "current"));
        target = createUiAudioTargetFixture(join(out, "target"));
        files.push(...current.files, ...target.files);
        assert.equal(
          current.document.nodes.filter((n) => n.kind === "button").length,
          200,
        );
        assert.equal(
          target.document.nodes.filter((n) => n.parent === "list").length,
          200,
        );
        assert.equal(target.audio.voices.length, 32);
        assert.equal(target.document.nodes.length, 204);
        for (const r of target.resources) {
          const expected = measurement.fixture.resources.find(
            (e) => e.id === r.id,
          )!;
          assert(expected);
          assert.equal(
            hashFile(join(target.root, r.projectPath)),
            expected.sourceHash,
          );
        }
        return raw("fixtures", {
          current: {
            root: current.root,
            revision: current.definition.command.project_revision,
            nodes: 203,
            voices: 32,
          },
          target: {
            root: target.root,
            nodes: 204,
            voices: 32,
            admission: "NOT_IMPLEMENTED",
          },
          seed: 1601,
          input: Array.from({ length: 720 }, () => []),
          fixture: measurement.fixture,
          scope:
            "Both full authored target and actually admitted current neutral sources; target not silently downgraded.",
        });
      },
    },
    {
      id: "P84-02-C2",
      async run() {
        let rejected: unknown;
        try {
          prepareNativeProjectDefinition(target.root);
        } catch (e) {
          rejected = e;
        }
        assert(rejected && typeof rejected === "object" && "code" in rejected);
        assert.equal(rejected.code, "NATIVE_PROJECT_VERSION");
        const opened = await NativeUiHost.openSource(
          { executable: ui, projectRoot: current.root },
          "ui/main.ui.json",
          [1280, 720],
        );
        let currentUi;
        try {
          const before = await opened.host.snapshot();
          const patch = await opened.host.patchProjection("row-000", {
            text: "基线字段",
          });
          const scroll = await opened.host.scrollSnapshot("list", 12);
          const after = await opened.host.snapshot();
          currentUi = {
            before,
            patch,
            scroll,
            after,
            scope:
              "Current document1 headless kernel; retained full source is not target document2 virtualization.",
          };
        } finally {
          await opened.host.dispose();
          assert.equal(opened.host.residency.childProcesses, 0);
        }
        const cases = round.tasks
          .filter((t) => !["contract", "baseline"].includes(t.kind))
          .flatMap((t) =>
            t.cases.map((c) => ({
              id: c.id,
              status: "NOT_RUN",
              location:
                "studio/compiler/native-project-loader.ts -> NATIVE_PROJECT_VERSION game-project/10",
              reason:
                "Frozen R16 target source is not admitted; existing partial cores do not establish this case.",
              scenario: c.scenario,
              expected: c.expected,
            })),
          );
        assert.equal(cases.length, 16);
        return raw("failure-baseline", {
          targetAdmission: { status: "NOT_IMPLEMENTED", code: rejected.code },
          cases,
          currentUi,
          endpointCapture: "NOT_RUN",
          distinctEndpointSwitch: "NOT_RUN",
          windowDpiAndFont: "NOT_RUN",
          performanceQualification: "NOT_RUN",
          scope:
            "Actual target rejection and current UI observations. Baseline-recording PASS never turns these16 functional cases into PASS.",
        });
      },
    },
    {
      id: "P84-02-C3",
      async run() {
        const rows = [];
        let expectedState: string | null = null;
        for (const batch of measurement.fixture.batches)
          for (let repetition = 0; repetition < 3; repetition++)
            for (const observed of [false, true]) {
              const row = await measure(batch, observed, repetition);
              rows.push(row);
              if (row.status === "PASS") {
                assert.equal(row.committedTicks, 720);
                assert.equal(row.samples, observed ? 600 : 0);
                expectedState ??= row.stateHash;
                assert.equal(
                  row.stateHash,
                  expectedState,
                  "Counter/batch modes must preserve complete state",
                );
              }
            }
        assert.equal(rows.length, 18);
        return raw("raw-measurements", {
          rows,
          successfulCurrentRuns: rows.filter((r) => r.status === "PASS").length,
          failedCurrentRuns: rows.filter((r) => r.status !== "PASS").length,
          targetLayoutGlyphCounters: "NOT_IMPLEMENTED",
          targetAudioDeviceCounters: "NOT_IMPLEMENTED",
          counterEquality: expectedState
            ? "CURRENT_COMMITTED_STATE_EQUAL_FOR_SUCCESSFUL_RUNS"
            : "NOT_RUN",
          qualification: "NOT_RUN",
          scope:
            "Actual current implementation CPU baseline only. Failure baselines need not meet future performance budgets.",
        });
      },
    },
    {
      id: "P84-02-C4",
      run() {
        assert(contract.frozen && measurement.frozen);
        assert.deepEqual(contract.remainingDecisions, []);
        const machine = referenceMachine();
        assert.equal(machine.id, measurement.reference.id);
        assert.equal(measurement.fixture.cycles, 30);
        assert.equal(measurement.fixture.audioVoices, 32);
        assert.equal(measurement.fixture.listItems, 200);
        assert.deepEqual(measurement.fixture.dpiScales, [1, 1.5, 2]);
        for (const [p, h] of Object.entries(contract.freeze.contracts))
          assert.equal(hashFile(p), h, p);
        return raw("frozen-budgets", {
          machine,
          measurement,
          parent: parentPath,
          qualification: "NOT_RUN",
          rule: "Immutable pre-implementation source/binary snapshots and raw measurements; original thresholds, cases and failures preserved.",
        });
      },
    },
  ],
  [
    ...sourceInputs,
    ...nativeRuntimeEvidenceSources(),
    runtime,
    ui,
    parentPath,
    contract.freeze.receipt,
  ],
  () => files,
);
