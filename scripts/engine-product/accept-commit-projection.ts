import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";

const rust = verifiedRustRegression();
const inputs = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Record<
  string,
  string
>;
const base = resolve("artifacts/engine-product/N02");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "acceptance-"));
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const own = [
  "scripts/engine-product/accept-commit-projection.ts",
  "scripts/engine-product/prepare-schedule-window.ts",
  "scripts/engine-product/check-player-window.py",
  "scripts/engine/runtime-window-fixture.ts",
  "scripts/engine/runtime-fixture.ts",
  "docs/development/contracts/N02-COMMIT-IDENTITY.md",
  "docs/development/contracts/N02-PLAYER-PROJECTION-REFRESH.md",
];
const criteria = [
  {
    id: "N02-01-A1",
    status: "NOT_RUN",
    basis:
      "Owned Send/Sync DTOs cross real worker channels; window, UI2 and audio2 consume detached outputs; dependency guard rejects live-world imports.",
  },
  {
    id: "N02-01-A2",
    status: "NOT_RUN",
    basis:
      "Studio replace/reuse/delta and Player ordinary commits reject conflicting, stale and previous-generation identity before output mutation, including late frames after load.",
  },
  {
    id: "N02-01-A3",
    status: "NOT_RUN",
    basis:
      "Actual Player window and scheduled worker recover a lost render baseline without another simulation Tick; ordered audio/UI/input/scene receipts survive. Real Electron subscription refreshes after a dropped packet and retires ownership.",
  },
];
const report: Record<string, unknown> = {
  identity: "engine-product-commit-projection-acceptance/1",
  task: "N02-01",
  status: "FAIL",
  rustReport: rust.report,
  receipts: inputs,
  criteria,
  hashes: {
    ...rust.hashes,
    ...rust.binaries,
    ...Object.fromEntries(own.map((p) => [p, hash(p)])),
  },
  ignored: rust.ignored,
  qualification: "NOT_RUN",
  limitations: [
    "131 existing explicitly ignored tests are not accepted by this task.",
    "Posted messages in the Player test are not physical input/scan-out latency qualification.",
    "N02-02 byte/age capacity and frame coalescing, and N02-03 downstream one-shot event conservation remain separate tasks.",
    "Mock audio device validates actual audio2 revision delivery, not physical sound or device qualification.",
    "Historical round-named runners supply behavior evidence only; no historical task progress is imported.",
  ],
};
try {
  const requiredInputs = [
    "guard",
    "composition",
    "identity",
    "window",
    "stream",
    "electron",
    "delta",
    "audio",
    "ownership",
  ];
  assert.deepEqual(Object.keys(inputs).sort(), requiredInputs.sort());
  const receipts = Object.fromEntries(
    Object.entries(inputs).map(([name, path]) => {
      const r = JSON.parse(readFileSync(path, "utf8"));
      assert.equal(r.status, "PASS", name);
      for (const field of ["failures", "skips", "changedInputs", "changed"])
        if (r[field]) assert.deepEqual(r[field], [], name + ":" + field);
      for (const [p, sha] of Object.entries({
        ...r.hashes,
        ...r.fixtureHashes,
        ...r.artifactHashes,
      }))
        assert.equal(hash(p), sha, p);
      if (r.cases)
        assert(
          r.cases.length > 0 &&
            r.cases.every((c: { status: string }) => c.status === "PASS"),
          name,
        );
      return [name, r];
    }),
  );
  for (const [name, item] of [
    ["guard", "P68-01"],
    ["composition", "P67-03"],
  ]) {
    assert.equal(receipts[name!].item, item);
    assert.equal(receipts[name!].cases.length, 4);
  }
  const required = [
    "player_commit_outputs_are_detached_send_sync_values",
    "player_commit_identity_rejects_foreign_worker_before_any_presentation_mutation",
    "player_commit_identity_rejects_conflicts_before_any_presentation_mutation",
    "player_commit_identity_contiguous_controls_reuse_and_load_generation",
    "player_commit_identity_missing_base_rejects_without_partial_tick_or_audio",
    "player_projection_refresh_ordinary_dispatch_restores_without_replaying_ticks",
    "player_projection_refresh_rejects_wrong_response_then_continues_input_and_ticks",
    "player_projection_refresh_scene_replacement_keeps_receipts_and_new_generation",
    "player_projection_refresh_cancel_terminates_buffer_without_reviving_owner",
    "projection_refresh_barrier_preserves_pause_and_rejects_wrong_ack",
    "player_projection_refresh_delivers_original_ui2_updates_after_full_repair",
    "player_projection_refresh_preserves_audio2_revision_chain_on_ordinary_host",
  ];
  for (const name of required)
    assert(
      rust.runs
        .flatMap((r: { cases: { name: string; status: string }[] }) => r.cases)
        .some(
          (c: { name: string; status: string }) =>
            c.name.endsWith("::" + name) && c.status === "ok",
        ),
      name,
    );
  report.requiredRustCases = required;
  assert.equal(receipts.identity.cases.length, 6);
  assert.equal(receipts.identity.baseline, false);
  const window = receipts.window;
  assert.equal(window.projectionRefreshProbe, true);
  assert.equal(window.indicatorWriteOnChange, true);
  const fixture = JSON.parse(
    readFileSync(resolve(inputs.window!, "..", "fixture.json"), "utf8"),
  );
  const playerPackage = JSON.parse(readFileSync(fixture.packagePath, "utf8"));
  assert.equal(playerPackage.scene.objects.length, 512);
  assert.equal(playerPackage.runtime.native.program.systems.length, 16);
  report.windowFixture = {
    objects: 512,
    systems: 16,
    indicatorWriteOnChange: true,
    performanceComparison: false,
  };
  assert.equal(window.exitCode, 0);
  assert.equal(window.checks.length, 4);
  assert(
    window.checks.includes(
      "ordinary-window-missing-baseline-complete-refresh-without-extra-tick",
    ),
  );
  const repaired = window.observations.find(
    (o: { reason: string }) => o.reason === "projection-refreshed",
  );
  assert(repaired);
  assert.equal(repaired.projectionRefresh.completed, 1);
  assert.equal(repaired.projectionRefresh.frames, 1);
  assert.equal(repaired.presentation.tick, repaired.tick);
  assert.equal(repaired.presentation.commitIdentity.tick, repaired.tick);
  assert.equal(repaired.hostDispatch.projectionRefresh, null);
  assert.equal(receipts.stream.rows.length, 3);
  assert(
    receipts.stream.rows.every(
      (r: { copies: number; reused: number; publications: number }) =>
        r.copies === 0 && r.reused === 128 && r.publications === 128,
    ),
  );
  const electron = receipts.electron;
  assert.equal(electron.drawables, 512);
  assert.equal(electron.reuseMessages, 384);
  assert.equal(electron.dropped, 1);
  assert(
    electron.refreshes >= 3 && electron.seen >= 384 && electron.reused >= 380,
  );
  const streamPath = resolve(inputs.stream!, "..", "stream.json");
  assert.equal(
    electron.hashes[streamPath],
    hash(streamPath),
    "Electron must consume this exact runtime stream",
  );
  const delta = receipts.delta;
  assert.equal(delta.cases.length, 1);
  assert.equal(delta.cases[0].details.actualTicks, 96);
  assert.equal(delta.cases[0].details.negativeCandidates, 768);
  for (const key of ["reset", "removal", "stop", "staticResourcesOmitted"])
    assert.equal(delta.cases[0].details[key], true);
  const audio = receipts.audio;
  assert.equal(audio.cases.length, 13);
  for (const id of [
    "production-publication-cold-delta-isolation-generation-and-stale",
    "production-subscriber-missing-baseline-refresh-and-retirement",
    "audio2-with-render-reset-delta-reuse-and-atomic-cross-stream-failure",
  ])
    assert(
      audio.cases.some(
        (c: { id: string; status: string }) =>
          c.id === id && c.status === "PASS",
      ),
    );
  assert.equal(receipts.ownership.rows.length, 3);
  assert(
    receipts.ownership.rows.every(
      (r: { refreshRequests: number; published: number; removed: number }) =>
        r.refreshRequests === 4 && r.published === 3 && r.removed === 1,
    ),
  );
  report.receiptHashes = Object.fromEntries(
    Object.values(inputs).map((p) => [p, hash(p)]),
  );
  for (const c of criteria) c.status = "PASS";
  report.status = "PASS";
} catch (error) {
  report.error = String(error);
} finally {
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(
  JSON.stringify({
    status: report.status,
    output,
    criteria,
    error: report.error,
  }),
);
assert.equal(report.status, "PASS");
