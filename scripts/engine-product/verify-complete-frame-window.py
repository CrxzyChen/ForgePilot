"""Verify the measured scopes, unmeasured boundaries and retained failures."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base / "complete-frame-record.log")["path"])
report = read(bind(progress))
with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(lambda pair: bind(*pair), report["hashes"].items()):
        pass
assert report["status"] == "CURRENT_GPU_READY_PRECEDES_BROWSER_FEEDBACK_TAIL_MEASURED"
assert not report["productionChanged"] and report["qualification"] == "NOT_RUN"
assert report["validation"] == dict(
    completeWindows=2, drawCallbacks=8400, normalRetirements=26, failedWindowPostRetirements=13,
    gpuFrames=256, gpuQueriesCreatedAndDeleted=1024, finalJoinedFrames=127,
    finalUnassociatedGpuFrames=1, finalMissingFeedback=3, finalBoundaryBrowserFrames=1,
    gpuControlsPerWindow=8, originalControlsPerWindow=12, browserControls=8,
    missingFeedbackControl=True, tailControls=4, observerCases=2, observerFaults=10)
for capture in report["captures"]:
    assert read(capture["gate"])["status"] == "PASS"
assert read(report["failedTraceGate"])["status"] == "FAIL"
assert read(report["previousFailedWindow"]["gate"])["status"] == "FAIL"
for failure in report["previousForeignFailures"]:
    assert read(failure["gate"])["status"] == "FAIL"
assert report["readyBeforeFeedback"] == 127
assert report["sameFrameParts"]["observedReadyToFeedbackMs"]["minimum"] > 0
assert report["gameSubmissionFeedbackCadenceMs"]["p95"] > 16.7
for path, digest in report["productionSources"].items():
    bind(path, digest)
planning = json.loads(next(line for line in (base / "complete-frame-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if line.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["complete-frame-record.log", "complete-frame-sync.log", "complete-frame-planning.log"]:
    bind(base / name)
for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
             "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
    a = bind(root / "docs/development" / name)
    b = bind(root / "public/engine-product/docs/development" / name)
    assert hashes[str(a)] == hashes[str(b)]
plan = read(root / "docs/development/ENGINE-PLAN.json")
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
bind(__file__)
result = dict(
    identity="n08-complete-frame-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report["status"], productionChanged=False, qualification="NOT_RUN",
    progress=str(progress), bindings=len(hashes), previousVerifiedBindings=report["previousVerifiedBindings"],
    planning=planning, hashes=hashes)
out = base / "complete-frame-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
