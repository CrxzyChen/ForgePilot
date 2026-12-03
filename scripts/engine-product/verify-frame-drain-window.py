"""Verify causal improvement, intervention cost and unchanged production ownership."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base/"frame-drain-record.log")["path"])
report = read(bind(progress))
with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(lambda pair: bind(*pair), report["hashes"].items()):
        pass
assert report["status"] == "PIPELINE_BACKLOG_RECOVERABLE_WITH_MEASURED_ONE_SHOT_STALL"
assert not report["productionChanged"] and not report["productionAdopted"] and report["qualification"] == "NOT_RUN"
v = report["validation"]
assert (v["windows"], v["callbacks"], v["measuredCallbacks"], v["nativeCommits"]) == (3, 12600, 10800, 16258)
assert (v["retired"], v["gpuFrames"], v["gpuQueries"], v["joinedFrames"], v["unassociatedGpu"]) == (39, 96, 384, 95, 1)
comparison = bound(report["comparison"])
assert comparison["stableObservedAfterCycles"] == 110 and comparison["afterCyclesWithUndrawnTree"] == 0
assert comparison["holdActualMs"] >= 50 and comparison["longestInterventionDrawGapMs"] > 80
assert comparison["nativeTicksDuringHold"] == 4 and len(comparison["negativeControls"]) == 6
assert comparison["holdAfterMeanMs"] < min(comparison["controlAfterMeansMs"])
assert comparison["withinHoldArmReductionMs"] > 16
for capture in report["captures"]:
    gate(capture["gate"])
for path in [report["failedTraceGate"], report["previousFailedWindow"]["gate"]]+[f["gate"] for f in report["previousForeignFailures"]]:
    assert read(path)["status"] == "FAIL"
for p, h in report["productionSources"].items():
    bind(p, h)
planning = json.loads(next(s for s in (base/"frame-drain-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if s.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["frame-drain-record.log", "frame-drain-sync.log", "frame-drain-planning.log"]:
    bind(base/name)
for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
             "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
    a = bind(root/"docs/development"/name)
    b = bind(root/"public/engine-product/docs/development"/name)
    assert hashes[str(a)] == hashes[str(b)]
task = next(t for m in read(root/"docs/development/ENGINE-PLAN.json")["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
bind(__file__)
result = dict(identity="n08-frame-drain-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), status=report["status"],
    productionChanged=False, qualification="NOT_RUN", progress=str(progress), bindings=len(hashes),
    previousVerifiedBindings=report["previousVerifiedBindings"], planning=planning, hashes=hashes)
out = base/"frame-drain-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
