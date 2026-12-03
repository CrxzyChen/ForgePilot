import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  RuntimePublicationEncoder,
  applyRuntimePublication,
  type RuntimePublication,
} from "../../studio/workspace/native-runtime-publication.ts";
import { subscribeRuntimePublications } from "../../studio/workspace/runtime-publication-subscription.ts";
import type { RuntimeSessionSummary } from "../../studio/workspace/workspace-types.ts";
const baseline = process.argv.includes("--baseline");
const base = resolve("artifacts/engine-product/N02");
mkdirSync(base, { recursive: true });
const out = mkdtempSync(
  join(base, baseline ? "identity-before-" : "identity-"),
);
const files = [
  "studio/workspace/native-runtime-publication.ts",
  "studio/workspace/runtime-publication-subscription.ts",
  "scripts/engine-product/check-publication-identity.ts",
];
const hashes = Object.fromEntries(
  files.map((p) => [
    p,
    createHash("sha256").update(readFileSync(p)).digest("hex"),
  ]),
);
if (baseline)
  files.forEach((p, i) => copyFileSync(p, join(out, i + ".before")));
const state = (
  generation = 1,
  sequence = 1,
  tick = 1,
): RuntimeSessionSummary => ({
  status: "running",
  sessionId: `session:world-${generation}`,
  executionRevision: "revision:one",
  generation,
  sequence,
  tick,
  seed: 1,
  durationMs: null,
  stateHash: null,
  renderSnapshot: {
    protocolVersion: "3.0.0-preview.1",
    kind: "render.snapshot",
    sessionId: `session:world-${generation}`,
    generation,
    sequence,
    tick,
    payload: {
      activeSceneId: "scene:one",
      cameras: [],
      drawables: [],
      lights: [],
      resources: [],
    },
  },
});
const full = (s: RuntimeSessionSummary) =>
  new RuntimePublicationEncoder().encode(s);
const cases: { id: string; status: string; error?: string }[] = [];
async function check(id: string, run: () => void | Promise<void>) {
  try {
    await run();
    cases.push({ id, status: "PASS" });
  } catch (e) {
    cases.push({ id, status: "FAIL", error: String(e) });
  }
}
await check("complete-old-generation-cannot-replace-current-world", () => {
  const newer = applyRuntimePublication(undefined, full(state(2, 3, 0)));
  assert.throws(() => applyRuntimePublication(newer, full(state(1, 99, 4))));
});
await check("complete-regression-and-revision-conflict-rejected", () => {
  const current = state(1, 4, 4);
  assert.throws(() => applyRuntimePublication(current, full(state(1, 3, 3))));
  assert.throws(() =>
    applyRuntimePublication(
      current,
      full({ ...state(1, 5, 5), executionRevision: "revision:other" }),
    ),
  );
});
await check("complete-header-must-match-runtime", () => {
  const p = full(state());
  assert(p.render.snapshot);
  p.render.snapshot = { ...p.render.snapshot, tick: 900 };
  assert.throws(() => applyRuntimePublication(undefined, p));
});
await check("reuse-header-must-match-runtime", () => {
  const a = state();
  const encoder = new RuntimePublicationEncoder();
  encoder.encode(a);
  const b = {
    ...a,
    tick: 2,
    sequence: 2,
    renderSnapshot: { ...a.renderSnapshot!, tick: 2, sequence: 2 },
  };
  const p = encoder.encode(b);
  assert.equal(p.render.kind, "reuse");
  p.runtime = { ...p.runtime, tick: 999 };
  assert.throws(() => applyRuntimePublication(a, p));
});
await check("same-complete-publication-is-idempotent", () => {
  const p = full(state());
  const a = applyRuntimePublication(undefined, p);
  assert.equal(applyRuntimePublication(a, p), a);
});
await check(
  "missing-base-refresh-does-not-forget-generation-or-republish-duplicate",
  async () => {
    let receive!: (p: RuntimePublication) => void;
    let refreshes = 0;
    const seen: RuntimeSessionSummary[] = [];
    const stop = subscribeRuntimePublications(
      (fn) => {
        receive = fn;
        return () => {};
      },
      async () => {
        refreshes++;
      },
      (s) => seen.push(s),
    );
    try {
      await Promise.resolve();
      await Promise.resolve();
      receive(full(state(2, 3, 0)));
      assert.equal(seen.length, 1);
      const p = full(state(2, 5, 2));
      assert(p.render.kind === "replace" && p.render.snapshot);
      const { payload: _, ...snapshot } = p.render.snapshot;
      receive({ ...p, render: { kind: "reuse", baseSequence: 4, snapshot } });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(seen.length, 1);
      assert.equal(refreshes, 2);
      receive(full(state(1, 99, 9)));
      assert.equal(
        seen.length,
        1,
        "Old complete result resurrected while waiting for refresh",
      );
      const fresh = full(state(2, 5, 2));
      receive(fresh);
      assert.equal(seen.length, 2);
      receive(fresh);
      assert.equal(seen.length, 2, "Duplicate complete result published twice");
    } finally {
      stop();
    }
  },
);
const result = {
  status: cases.every((c) => c.status === "PASS") ? "PASS" : "FAIL",
  baseline,
  scope:
    "Publication protocol and actual subscription ownership; not full N02 acceptance",
  cases,
  hashes,
};
writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify({ status: result.status, out, cases }));
if (!baseline) assert.equal(result.status, "PASS");
else assert(cases.some((c) => c.status === "FAIL"));
