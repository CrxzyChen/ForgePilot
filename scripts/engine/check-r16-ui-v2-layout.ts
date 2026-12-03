import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { nativeUiCatalogSelection } from "../../studio/compiler/native-ui-catalog.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

const baselinePath =
  "artifacts/engine-functional/R16/P84-02/run-AMj5fv/result.json";
const baseline = readJson<{
  hashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
}>(baselinePath);
const priorUi = Object.keys(baseline.hashes).filter((path) =>
  path.replaceAll("\\", "/").startsWith("crates/ui/"),
);
assert(priorUi.length > 5);
const uiFiles = readdirSync("crates/ui", {
  recursive: true,
  withFileTypes: true,
})
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name));
const dependencies = await build({
  entryPoints: ["scripts/engine/check-r16-ui-v2-layout.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
mkdirSync("artifacts/engine-functional/r16-ui-v2-layout", { recursive: true });
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-v2-layout/run-"),
);
const artifacts: string[] = [];
function command(name: string, args: string[]) {
  const run = spawnSync("cargo", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const file = join(out, name + ".json");
  writeFileSync(
    file,
    JSON.stringify(
      {
        command: ["cargo", ...args],
        exit: run.status,
        error: run.error?.message,
        stdout: run.stdout,
        stderr: run.stderr,
      },
      null,
      2,
    ) + "\n",
  );
  artifacts.push(file);
  assert(!run.error, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return { file, run };
}
const expected = [
  "ancestor_clip_beyond_short_content_does_not_reintroduce_rows",
  "deep_non_recursive_tree_and_source_capacity_remain_bounded",
  "exact_v2_shapes_require_nullable_fields_and_reject_wrong_kinds",
  "fractional_clipped_rows_match_independent_full_geometry_reference",
  "hidden_rows_are_geometry_validated_before_any_projection",
  "invisible_slots_do_not_collapse_and_descendants_keep_authored_paint_order",
  "rejected_offsets_do_not_mutate_source_or_previous_view",
  "retained_measurement_toggle_and_rejected_text_are_state_equivalent",
  "retained_scroll_delta_and_text_leaf_reuse_preserve_capture_ownership",
  "two_hundred_rows_select_twenty_or_twenty_one_and_clamp_without_scan",
  "v2_topology_utf8_and_list_extent_are_cold_admission_rules",
  "semantic_tab_visits_all_two_hundred_rows_reverse_wraps_and_repeats_do_not_scroll",
  "atomic_state_subtrees_match_full_rebuild_and_release_hidden_list_focus",
  "batch_invalid_late_fields_preserve_source_capture_counters_and_text_reservations",
  "source_order_focus_ignores_disabled_hidden_and_unreachable_overflow_buttons",
  "resize_and_wheel_preserve_patched_state_and_reject_bad_viewports_atomically",
  "state_batch_and_document_capacity_are_distinct_and_rejections_are_atomic",
  "measured_and_unmeasured_focus_state_resize_journeys_are_equivalent",
]
  .map((name) => "document_v2::tests::" + name)
  .concat(
    "document_v2::retained::tests::safe_counter_exhaustion_rejects_without_committing_source_or_capture",
  )
  .sort();
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-v2-layout",
  "INTERNAL_UI_LAYOUT_NOT_HOST_OR_P85_ACCEPTANCE",
  [
    {
      id: "real-v2-admission-visible-geometry-retained-delta-and-original-ui-tests",
      run() {
        const { file, run } = command("tests", [
          "test",
          "--locked",
          "-p",
          "ai-game-ui",
          "--lib",
          "--",
          "--nocapture",
        ]);
        const cases = [
          ...run.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu),
        ].map((m) => ({ id: m[1]!, status: m[2]! }));
        assert.equal(cases.length, 52);
        assert(cases.every((c) => c.status === "ok"));
        assert(
          run.stdout.includes(
            "52 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;",
          ),
        );
        assert.deepEqual(
          cases
            .filter((c) => c.id.startsWith("document_v2::"))
            .map((c) => c.id)
            .sort(),
          expected,
        );
        const originalNames = priorUi
          .filter((path) => path.endsWith(".rs"))
          .flatMap((path) => {
            const source = readFileSync(
              join(dirname(baselinePath), baseline.sourceSnapshots[path]!),
              "utf8",
            );
            return [
              ...source.matchAll(/#\[test\]\s*(?:#\[[^\]]+\]\s*)*fn\s+(\w+)/gu),
            ].map((m) => m[1]!);
          });
        assert.equal(originalNames.length, 33);
        for (const name of originalNames)
          assert.equal(
            cases.filter((c) => c.id.endsWith("::" + name) && c.status === "ok")
              .length,
            1,
            name,
          );
        const binary = run.stderr.match(
          /Running unittests[^\r\n]*\(([^)]+\.exe)\)/u,
        )?.[1];
        assert(binary, "Actual UI test executable identity missing");
        const toolchain = spawnSync("rustc", ["--version", "--verbose"], {
          encoding: "utf8",
          windowsHide: true,
        });
        assert.equal(toolchain.status, 0);
        const identity = join(out, "execution-identity.json");
        writeFileSync(
          identity,
          JSON.stringify(
            {
              binary,
              sha256: hashFile(binary),
              toolchain: toolchain.stdout,
              cases,
            },
            null,
            2,
          ) + "\n",
        );
        artifacts.push(identity);
        return {
          file,
          identity,
          cases,
          originalTests: 33,
          newTests: 19,
          rows: 200,
          alignedVisibleRows: 20,
          fractionalVisibleRows: 21,
          maximumFixtureRetained: 24,
          leafStateVisits: 1,
          leafLayouts: 0,
          reference: "Independent full-row geometry comparison",
          scope:
            "CPU internal source/layout/retained membership only. No font raster, GPU, window, session protocol or performance qualification.",
        };
      },
    },
    {
      id: "legacy-source-bytes-preserved-and-v2-target-catalog-still-unavailable",
      run() {
        for (const path of priorUi) {
          const snapshot = join(
            dirname(baselinePath),
            baseline.sourceSnapshots[path]!,
          );
          assert.equal(hashFile(snapshot), baseline.hashes[path], snapshot);
          let current = readFileSync(path, "utf8");
          if (path.replaceAll("\\", "/") === "crates/ui/src/lib.rs") {
            assert.equal(
              current.match(/^pub mod document_v2;\r?\n/gmu)?.length,
              1,
            );
            current = current.replace(/^pub mod document_v2;\r?\n/mu, "");
          }
          if (path.replaceAll("\\", "/") === "crates/ui/Cargo.toml") {
            // Protocol2 preserves raw document bytes/duplicate fields until
            // typed admission. No dependency version or legacy code changed.
            const feature =
              'serde_json = { version = "1", features = ["raw_value"] }';
            assert.equal(current.split(feature).length, 2);
            current = current.replace(feature, 'serde_json = "1"');
          }
          // Normalized line endings are separately compared as text; immutable
          // baseline snapshots retain their exact byte identity above.
          assert.equal(
            current.replaceAll("\r\n", "\n"),
            readFileSync(snapshot, "utf8").replaceAll("\r\n", "\n"),
            path,
          );
        }
        assert.throws(
          () =>
            nativeUiCatalogSelection({
              version: "native-ui-catalog/5",
              source: "ui/catalog.json",
            }),
          (error: unknown) =>
            (error as { code: string }).code === "NATIVE_UI_CATALOG_INVALID",
        );
        return {
          legacyFiles: priorUi.length,
          onlyLegacyChanges: [
            "lib.rs declares the new internal module",
            "Cargo enables serde_json raw_value for explicit protocol2 source admission",
          ],
          compiler: "CATALOG5_UNAVAILABLE",
          protocol: "EXPLICIT_SESSION2_GEOMETRY_PORT_ONLY",
          studio: "TARGET_NOT_INSTALLED",
          player: "TARGET_NOT_INSTALLED",
          formalP85_01: "NOT_RUN",
          ignoredHistoricalRust: 112,
        };
      },
    },
    {
      id: "ui-all-target-clippy-no-warnings",
      run() {
        return {
          raw: command("clippy", [
            "clippy",
            "--locked",
            "-p",
            "ai-game-ui",
            "--all-targets",
            "--",
            "-D",
            "warnings",
          ]).file,
        };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(dependencies.metafile!.inputs),
      ...uiFiles,
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ".cargo/config.toml",
      baselinePath,
      "docs/design/R16-TARGET-SOURCE-SCHEMAS.json",
      "docs/design/R16-TARGET-SOURCE-SEMANTICS.json",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      ...priorUi.map((path) =>
        join(dirname(baselinePath), baseline.sourceSnapshots[path]!),
      ),
    ]),
  ],
  () => artifacts,
);
