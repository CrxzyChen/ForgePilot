"""Require actual ordinary direct publication and autonomous render evidence."""
import copy
import hashlib
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root / "artifacts/engine-product/N08")
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(base / "after/build-binding.json")
for path, expected in binding["sourceHashes"].items():
    assert sha(path) == expected, path
assert sha(binding["executable"]) == binding["executableSha256"]
ordinary = read(base / "tick-preparation-review.json")
owner = read(base / "render-owner-acceptance.json")
assert ordinary["status"] == "PASS_ORDINARY_CANDIDATE_VALIDATION_NOT_FULL_QUALIFICATION"
assert owner["status"] == "PASS_ORDINARY_RENDER_OWNER_NOT_FULL_QUALIFICATION"
assert ordinary["totalInputSamples"] == 1440
collection = read(ordinary["collection"]["path"])
assert sha(ordinary["collection"]["path"]) == ordinary["collection"]["sha256"]
studio_join = read(next(row["stdout"] for row in collection["steps"] if row["name"] == "studio-frame-join"))
studio = read(studio_join["path"])
trace = [json.loads(line) for line in (base / "after/window/stderr.txt").read_text(encoding="utf-8").splitlines() if line.startswith("{")]
terminal = [row for row in trace if row.get("stage") == "window-loop-ended"]
assert len(terminal) == 1 and terminal[0]["details"]["failure"] is None
works = {"player": terminal[0]["details"]["renderService"], "studio": studio["renderService"]}

def validate(work):
    assert work["retired"] and work["automaticFrames"] == work["frames"] >= 4200
    assert work["contextUpdates"] > 0
    assert work["captureBoundary"]["requested"] and work["captureBoundary"]["acknowledged"]
    assert work["renderThread"] != work["interactionThread"]
    visual = work["visual"]
    assert visual["version"] == "native-visual-delivery/1" and visual["closed"] and not visual["pending"]
    assert visual["published"] >= visual["consumed"] > 0
    assert 0 <= visual["coalesced"] <= visual["published"]
    assert work["display"]["redraws"] >= work["automaticFrames"]
    assert not work["samplesTruncated"]
    assert [s["presentation"] for s in work["samples"] if s["presentation"] is not None] == list(range(1, 4201))

negative = []
for host, work in works.items():
    validate(work)
    for mutation in ["window-draw", "no-context", "unclosed", "missing-publication", "truncated", "missing-capture-ack"]:
        bad = copy.deepcopy(work)
        if mutation == "window-draw": bad["automaticFrames"] -= 1
        if mutation == "no-context": bad["contextUpdates"] = 0
        if mutation == "unclosed": bad["visual"]["closed"] = False
        if mutation == "missing-publication": bad["visual"]["published"] = 0
        if mutation == "truncated": bad["samplesTruncated"] = True
        if mutation == "missing-capture-ack": bad["captureBoundary"]["acknowledged"] = False
        try:
            validate(bad)
        except AssertionError:
            negative.append(host + ":" + mutation)
        else:
            raise AssertionError("NEGATIVE_CONTROL_ACCEPTED:" + mutation)

rust_path = Path(owner["rust"]["path"])
rust = read(rust_path)
passed = set()
for case in rust["cases"]:
    log = (rust_path.parent / (case["filter"].replace("::", "-") + ".log")).read_text(encoding="utf-8")
    for name, body in re.findall(r"^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)", log, re.M | re.S):
        if body.strip().splitlines()[-1] == "ok": passed.add(name)
for suffix in [
    "prepared_ticks_reach_render_without_window_receipt_or_draw_requests",
    "complete_latest_state_shares_payload_and_preserves_reliable_frames",
    "producer_rejects_wrong_identity_before_replacing_latest",
    "base_dependency_and_replacement_are_validated_before_coalescing",
    "hold_and_close_fence_late_frames_and_require_exact_frontier",
    "coalesced_ui_capture_preserves_initial_painter_and_latest_focus",
    "independent_display_redraws_hidden_restore_and_resize_without_new_tick",
    "unpresented_context_cpu_is_accounted_at_render_retirement",
    "latest_context_does_not_compete_with_a_full_reliable_control_queue",
    "finite_capture_closes_admission_and_acks_all_accepted_context_cost",
    "repeated_ui_values_validate_without_republishing_visual_context",
    "visual_lane_preserves_inflight_cancel_and_terminal_receipt",
]:
    assert any(name.endswith("::" + suffix) for name in passed), suffix
report = dict(
    identity="direct-visual-delivery-acceptance/1",
    status="PASS_ORDINARY_DIRECT_VISUAL_DELIVERY_NOT_FULL_QUALIFICATION",
    build=str(base / "after/build-binding.json"),
    frames=ordinary["frames"], inputs=ordinary["inputs"], totalInputSamples=1440,
    lifecycleCoverage=ordinary["lifecycleCoverage"], rust=owner["rust"], negativeControls=negative,
    direct={host: {key: work[key] for key in ["automaticFrames", "contextUpdates", "captureBoundary", "visual", "display", "retired"]} for host, work in works.items()},
    qualification=ordinary["qualification"], listening="OWNER_DEFERRED",
    evidence=[dict(path=str(p), sha256=sha(p)) for p in [Path(__file__).resolve(), base / "tick-preparation-review.json", base / "render-owner-acceptance.json", rust_path, Path(studio_join["path"]), base / "after/window/stderr.txt"]],
    limitations=["Render queue duration now starts at preparation publication and includes display pacing; it is not CPU execution time.", "Seven-Tick window-consumer hold is a real thread ownership test without GPU; ordinary GPU validation is independently required above.", "Reliable event queues still impose bounded backpressure; direct delivery does not remove GPU/driver waits.", "Average submission rate is not stable 60Hz or physical photon latency."],
)
path = base / "direct-visual-delivery-acceptance.json"
assert not path.exists()
path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(dict(path=str(path), status=report["status"], direct=report["direct"], rust=report["rust"])))
