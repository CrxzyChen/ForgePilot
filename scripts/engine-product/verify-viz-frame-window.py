"""Check diagnostic scope, unchanged production and current plan mirrors."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base / "viz-frame-record.log")["path"])
report = read(bind(progress))
with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(lambda pair: bind(*pair), report["hashes"].items()):
        pass
assert report["status"] == "CURRENT_POST_RENDER_WAIT_LOCATED_IN_COMPOSITOR_PIPELINE"
assert not report["productionChanged"] and report["qualification"] == "NOT_RUN"
v = report["validation"]
assert (v["completeWindows"], v["drawCallbacks"], v["measuredCallbacks"], v["nativeCommits"]) == (1, 4200, 3600, 5319)
assert (v["normalRetirements"], v["gpuFrames"], v["gpuQueriesCreatedAndDeleted"], v["joinedFrames"]) == (13, 32, 128, 31)
assert (v["originalControls"], v["gpuControls"], v["browserControls"], v["flowControls"]) == (12, 8, 8, 7)
assert v["missingFeedbackControl"] and v["unassociatedGpuFrames"] == 1
gate(report["gate"])
assert read(report["failedTraceGate"])["status"] == "FAIL"
assert read(report["previousFailedWindow"]["gate"])["status"] == "FAIL"
for failure in report["previousForeignFailures"]:
    assert read(failure["gate"])["status"] == "FAIL"
for path, digest in report["productionSources"].items():
    bind(path, digest)
assert sum(report["partsShare"][k] for k in [
    "EndActivateToSubmitCompositorFrameMs", "SwapEndToPresentationCompositorFrameMs"]) > .93
planning = json.loads(next(line for line in (base/"viz-frame-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if line.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["viz-frame-record.log", "viz-frame-sync.log", "viz-frame-planning.log"]:
    bind(base/name)
for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
             "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
    a = bind(root/"docs/development"/name)
    b = bind(root/"public/engine-product/docs/development"/name)
    assert hashes[str(a)] == hashes[str(b)]
plan = read(root/"docs/development/ENGINE-PLAN.json")
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
bind(__file__)
result = dict(identity="n08-viz-frame-final-verification/1",
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status=report["status"], productionChanged=False, qualification="NOT_RUN",
              progress=str(progress), bindings=len(hashes), previousVerifiedBindings=report["previousVerifiedBindings"],
              planning=planning, hashes=hashes)
out = base/"viz-frame-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
