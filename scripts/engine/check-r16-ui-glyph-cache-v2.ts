import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { verifyR13R14IgnoreLedger } from "./r13-r14-ignore-ledger.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

const rust = verifiedRustRegression();
const probePath =
  "artifacts/engine-functional/r16-ui-glyph-raster/run-58V60u/result.json";
const probe = readJson<{
  status: string;
  output: string;
  hashes: Record<string, string>;
}>(probePath);
assert.equal(probe.status, "PASS");
for (const [path, hash] of Object.entries(probe.hashes))
  assert.equal(hashFile(path), hash, path);
type Residency = {
  entries: number;
  payloadBytes: number;
  leasedEntries: number;
};
type Work = {
  acceptedRequests: number;
  hits: number;
  rasterizations: number;
  evictions: number;
};
type Sample = { codepoint: number; residency: Residency; work: Work };
const result = readJson<{
  scope: string;
  fontSha256: string;
  dpi: Array<{
    dpi: number;
    generation: number;
    image: string;
    rows: Array<{
      text: string;
      size: number;
      widthLogical: number;
      heightLogical: number;
      baselineLogical: number;
      glyphs: number;
    }>;
    work: Work;
    residency: Residency;
    postClose: Residency;
    warmRasterizations: number;
  }>;
  pressure: {
    samples: Sample[];
    uniqueGlyphs: number;
    aliasedCodepoints: number[][];
    work: Work;
    residency: Residency;
    leasedOldestPreserved: boolean;
  };
  postClose: Residency;
}>(probe.output);
const deps = await build({
  entryPoints: ["scripts/engine/check-r16-ui-glyph-cache-v2.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const tests = [
  "pinned_alpha_raster_size_dpi_generation_and_warm_reuse",
  "pressure_3072_supported_cjk_preserves_leases_and_evicts_incrementally",
  "active_capacity_rejects_without_raster_or_eviction_and_releases_incrementally",
  "actual_payload_budget_is_independent_of_entry_count",
  "invalid_missing_and_counter_overflow_preserve_cache",
  "text_runs_align_multiline_keep_frame_leases_and_observation_equivalence",
];
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-glyph-cache-v2",
  "CPU_ALPHA_CACHE_AND_TEXT_RUN_NOT_ORDINARY_WINDOW_QUALIFICATION",
  [
    {
      id: "actual-player-cache-tests-current-full-regression-and-ignore-ledger",
      run() {
        for (const name of tests)
          assert(
            rust.runs[1].cases.some(
              (c: { name: string; status: string }) =>
                c.name === `ui_glyph_cache_v2::tests::${name}` &&
                c.status === "ok",
            ),
            name,
          );
        verifyR13R14IgnoreLedger(rust.ignored);
        const all = rust.runs.flatMap(
          (run: { cases: Array<{ status: string }> }) => run.cases,
        );
        assert.equal(all.length, 916);
        assert.equal(
          all.filter((c: { status: string }) => c.status === "ok").length,
          804,
        );
        return {
          receipt: rust.report,
          tests,
          actualTargetedTests: 6,
          fullCases: 916,
          passed: 804,
          ignoredUnaccepted: 112,
          originalLibraryCoverage: 261,
        };
      },
    },
    {
      id: "actual-pinned-cjk-pressure-ordered-raw-samples-and-lease-preservation",
      run() {
        const pressure = result.pressure;
        assert.equal(pressure.samples.length, 3072);
        assert.equal(pressure.uniqueGlyphs, 3071);
        assert.deepEqual(pressure.aliasedCodepoints, [[0x58ab, 0x58ff]]);
        assert.equal(pressure.work.rasterizations, 3071);
        assert.equal(pressure.work.evictions, 1023);
        assert.equal(pressure.leasedOldestPreserved, true);
        let peakBytes = 0;
        for (const [i, sample] of pressure.samples.entries()) {
          assert.equal(sample.codepoint, 0x4e00 + i);
          assert(sample.residency.entries <= 2048);
          assert(sample.residency.payloadBytes <= 32 * 1024 * 1024);
          assert.equal(sample.residency.leasedEntries, 1);
          peakBytes = Math.max(peakBytes, sample.residency.payloadBytes);
          assert.equal(sample.work.acceptedRequests, i + 2);
          assert.equal(
            sample.work.hits + sample.work.rasterizations,
            sample.work.acceptedRequests,
          );
          if (i > 0) {
            assert(
              sample.work.rasterizations >=
                pressure.samples[i - 1]!.work.rasterizations,
            );
            assert(
              sample.work.evictions >= pressure.samples[i - 1]!.work.evictions,
            );
          }
        }
        assert.deepEqual(result.postClose, {
          entries: 0,
          leasedEntries: 0,
          payloadBytes: 0,
        });
        return {
          raw: probe.output,
          scalars: 3072,
          uniqueGlyphs: 3071,
          aliasScalars: ["U+58AB", "U+58FF"],
          incrementalEvictions: 1023,
          peakBytes,
          finalEntries: pressure.residency.entries,
          leasedOldestPreserved: true,
          closeReleased: true,
        };
      },
    },
    {
      id: "real-cpu-raster-three-dpi-logical-metrics-and-zero-warm-rasterizations",
      run() {
        assert.deepEqual(
          result.dpi.map((row) => row.dpi),
          [1, 1.5, 2],
        );
        let maxMetricDifference = 0;
        for (const row of result.dpi) {
          assert.equal(row.warmRasterizations, 0);
          assert.deepEqual(row.postClose, {
            entries: 0,
            leasedEntries: 0,
            payloadBytes: 0,
          });
          const png = readFileSync(row.image);
          assert.deepEqual(
            [...png.subarray(0, 8)],
            [137, 80, 78, 71, 13, 10, 26, 10],
          );
          assert.equal(png.readUInt32BE(16), 640 * row.dpi);
          assert.equal(png.readUInt32BE(20), 240 * row.dpi);
          assert.equal(row.rows.length, 4);
          assert.equal(row.work.rasterizations, 32);
          assert.equal(row.residency.entries, 34);
          for (const [i, text] of row.rows.entries())
            for (const field of [
              "widthLogical",
              "heightLogical",
              "baselineLogical",
            ] as const) {
              const difference = Math.abs(
                text[field] - result.dpi[0]!.rows[i]![field],
              );
              assert(difference <= 1);
              maxMetricDifference = Math.max(maxMetricDifference, difference);
            }
        }
        return {
          images: result.dpi.map((row) => ({
            dpi: row.dpi,
            path: row.image,
            sha256: hashFile(row.image),
            rows: row.rows,
          })),
          maxLogicalMetricDifference: maxMetricDifference,
          warmRepeatsPerText: 120,
          warmRasterizations: 0,
          manualVisual:
            "Three CPU PNGs inspected: readable CJK/Latin, multiline and right alignment; no visible clipping/overlap in this fixture. This is not live window/DPI capture.",
          gpuWindowQualification: "NOT_RUN",
          missingGlyphReplacement: "UNAVAILABLE_PENDING_OWNER_DECISION",
        };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(deps.metafile!.inputs),
      ...Object.keys(probe.hashes),
      probePath,
      rust.report,
      ...rust.runs.map((run: { log: string }) => run.log),
      "crates/player/src/ui_glyph_cache_v2_tests.rs",
      "docs/design/R16-MEASUREMENT-CONTRACT.json",
      "docs/design/R16-GAME-UI-AUDIO-CONTRACT.json",
      "package-lock.json",
    ]),
  ],
  () => [probe.output, ...result.dpi.map((row) => row.image)],
);
