"""Scoped Rust UI evidence; no host integration or performance qualification."""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "artifacts/r10-ui-source-patch-v1"
OUT.mkdir(parents=True, exist_ok=True)
run = pathlib.Path(tempfile.mkdtemp(prefix="run-", dir=OUT))
inputs = [ROOT / "Cargo.toml", ROOT / "Cargo.lock", ROOT / "crates/ui/Cargo.toml",
          *sorted((ROOT / "crates/ui/src").rglob("*.rs")),
          ROOT / "docs/testing/R10-UI-LAYOUT-KERNEL-v1.json",
          ROOT / "docs/testing/R10-UI-INTERACTION-KERNEL-v1.json",
          ROOT / "docs/testing/R10-UI-INCREMENTAL-CONTROLS-v1.json",
          ROOT / "docs/testing/R10-UI-DOCUMENT-v1.json",
          ROOT / "docs/testing/R10-UI-SESSION-v1.json",
          ROOT / "docs/testing/R10-UI-SOURCE-PATCH-v1.json",
          ROOT / "docs/testing/R10-UI-ATOMIC-STATE-BATCH-v1.json",
          ROOT / "docs/testing/R10-NATIVE-UI-STUDIO-COMMIT-v1.json",
          ROOT / "docs/testing/R10-UI-SCROLL-v1.json",
          ROOT / "docs/testing/R10-UI-WHEEL-v1.json",
          ROOT / "docs/testing/R10-UI-KEYBOARD-REVEAL-v1.json",
          ROOT / "docs/testing/R10-UI-INPUT-ROUTING-v1.json", pathlib.Path(__file__).resolve()]

def hashes():
    return {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}

before = hashes()
checks = []
for name, command in [
    ("test", ["cargo", "test", "--locked", "--offline", "-p", "ai-game-ui"]),
    ("clippy", ["cargo", "clippy", "--locked", "--offline", "-p", "ai-game-ui", "--all-targets", "--", "-D", "warnings"]),
]:
    result = subprocess.run(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), check=False)
    (run / f"{name}.log").write_bytes(result.stdout)
    output = result.stdout.decode("utf-8", errors="replace")
    check = {"name": name, "command": command, "exitCode": result.returncode}
    if name == "test":
        cases = re.findall(r"^test ([\w:]+) \.\.\. ok$", output, re.MULTILINE)
        expected = {
            "session::patch::tests::batch_failure_preserves_source_focus_and_pending_activation",
            "session::patch::tests::batch_parent_child_order_and_local_work_match_rebuild",
            "session::patch::tests::batch_text_budget_uses_final_state_and_rejects_overflow",
            "session::patch::tests::batch_capacity_and_unrelated_nodes_are_bounded",
            "session::scroll::tests::hundred_rows_scroll_hit_clip_resize_and_no_parse",
            "session::scroll::tests::rejected_scroll_preserves_capture_and_geometry",
            "session::scroll::tests::nested_scroll_ranges_remain_independent",
            "session::scroll::tests::wheel_routes_units_boundaries_and_outside",
            "session::scroll::tests::nested_wheel_consumes_inner_boundary_without_bubbling",
            "session::scroll::tests::tab_reveals_every_row_and_reverse_wraps",
            "session::patch::tests::text_patch_is_local_and_persists_through_resize",
            "session::patch::tests::parent_patch_matches_rebuild_and_preserves_release_ownership",
            "session::patch::tests::rejected_patch_and_source_replacement_keep_index_consistent",
            "session::tests::idle_reuses_layout_and_resize_preserves_focus_without_parsing",
            "session::tests::rejected_source_and_resize_preserve_live_menu",
            "session::tests::new_source_removes_capture_without_leaking_release",
            "document::tests::source_menu_resolves_and_routes_at_two_sizes",
            "document::tests::parent_state_suppresses_descendant_interaction",
            "document::tests::malformed_source_and_order_reject",
            "interaction::delta_tests::one_record_update_preserves_collection_and_unrelated_capture",
            "interaction::delta_tests::incremental_matches_rebuild_and_cancels_disabled_capture",
            "interaction::delta_tests::invalid_batches_are_atomic_and_replacement_rebuilds_index",
            "tests::anchored_menu_scales_without_scaling_margins",
            "tests::clipping_and_half_open_hit_boundaries",
            "tests::hundred_row_list_reaches_both_ends_and_partial_rows",
            "tests::invalid_values_do_not_enter_layout",
            *["interaction::tests::" + case for case in [
                "focus_order_and_disabled_removal", "paint_order_capture_and_single_activation",
                "rejected_revision_preserves_live_interaction",
                "pointer_ownership_survives_close_but_never_steals_game_press",
                "keyboard_repeat_release_and_reverse_navigation",
                "focus_lifecycle_cancels_keyboard_activation",
                "keyboard_ownership_and_atomic_capacity_admission"]]
        }
        check.update(cases=cases, coveragePassed=set(cases) == expected and len(cases) == len(expected)
                     and f"{len(expected)} passed; 0 failed; 0 ignored" in output)
    checks.append(check)
after = hashes()
passed = before == after and all(c["exitCode"] == 0 and c.get("coveragePassed", True) for c in checks)
report = {"status": "PASS" if passed else "FAIL", "checks": checks, "before": before, "after": after,
          "integration": "NOT_IMPLEMENTED", "qualification": "NOT_RUN"}
(run / "result.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"status": report["status"], "result": str(run / "result.json")}))
raise SystemExit(0 if passed else 1)
