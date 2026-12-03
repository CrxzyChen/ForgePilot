"""Verify rejection, current measurements, original failures and unchanged production."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base/"lifecycle-transition-record.log")["path"])
report = read(bind(progress))
historical_plan_sources = []
plan_files = {str(root/prefix/name) for prefix in ["docs/development", "public/engine-product/docs/development"]
              for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                           "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]}


def verify_binding(pair):
    p, h = pair
    if p in plan_files:
        suffix = Path(p).relative_to(root).as_posix()
        candidates = [s for s, digest in report["hashes"].items()
                      if "lifecycle-transition-plan-before-" in s
                      and "/".join(Path(s).relative_to(base).parts[1:]) == suffix and digest == h]
        assert len(candidates) == 1, p
        bind(candidates[0], h)
        historical_plan_sources.append(dict(original=p, sha256=h, snapshot=candidates[0]))
    else:
        bind(p, h)


def bound(path):
    result = read(bind(path))
    for group in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for pair in result.get(group, {}).items():
            verify_binding(pair)
    return result


with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(verify_binding, report["hashes"].items()):
        pass
assert report["status"] == "REJECTED_ONE_BOUNDARY_RECOVERY_NOT_DURABLE"
assert not report["productionChanged"] and not report["productionAdopted"]
assert report["qualification"] == "NOT_RUN"
assert not (root/"studio/electron/renderer/runtime-presentation-transition.ts").exists()
for p, h in report["productionSources"].items():
    bind(p, h)
v = report["validation"]
assert (v["unitCases"], v["uiScenarios"], v["inputs"], v["currentRetired"]) == (14, 7, 360, 71)
assert (v["ordinaryCallbacks"], v["measuredCallbacks"], v["nativeCommits"]) == (4200, 3600, 5338)
assert (v["gpuFrames"], v["gpuQueries"], v["joinedFrames"], v["unassociatedGpuFrames"]) == (32, 128, 31, 1)
assert (v["schedulerCycles"], v["undrawnActiveTree"], v["missingFeedback"]) == (122, 121, 3)
control = report["inputWindows"][0]["upperBoundMs"]["p95"]
assert 93 < control < 94
for item in report["inputWindows"]:
    gate(item["gate"])
    result = bound(item["analysis"])
    assert result["budget"] == "PASS" and result["upperBoundMs"]["samples"] == 120
    if item["mode"] != "control":
        assert result["upperBoundMs"]["p95"] < control and result["upperBoundMs"]["p95"] <= 100
        assert result["upperBoundMs"]["maximum"] > 100
gate(report["ui"]["gate"])
gate(report["window"]["gate"])
assert report["window"]["submissionStartToFeedbackMs"]["mean"] > 30
for item in report["lifecycleFailures"]:
    assert read(bind(item["gate"]))["status"] == "FAIL"
    assert read(bind(item["raw"]))["status"] == "FAIL"
for p in [report["failedTraceGate"], report["previousFailedWindow"]["gate"]]+[f["gate"] for f in report["previousForeignFailures"]]:
    assert read(bind(p))["status"] == "FAIL"
planning = json.loads(next(s for s in (base/"lifecycle-transition-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if s.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["lifecycle-transition-record.log", "lifecycle-transition-sync.log", "lifecycle-transition-planning.log"]:
    bind(base/name)
for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
             "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
    a, b = bind(root/"docs/development"/name), bind(root/"public/engine-product/docs/development"/name)
    assert hashes[str(a)] == hashes[str(b)]
task = next(t for m in read(root/"docs/development/ENGINE-PLAN.json")["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
repair = read(bind(base/"lifecycle-transition-verification-repair.json"))
for item in repair["copies"].values():
    bind(item["path"], item["sha256"])
bind(base/"lifecycle-transition-verification-corrected.log")
bind(__file__)
out = base/"lifecycle-transition-final-verification.json"
record = dict(identity="n08-lifecycle-transition-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), status=report["status"],
    productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
    progress=str(progress), bindings=len(hashes), previousVerifiedBindings=report["previousVerifiedBindings"],
    planning=planning, historicalPlanSources=list({(r["original"], r["sha256"]): r
        for r in historical_plan_sources}.values()), hashes=hashes)
with out.open("x", encoding="utf-8") as stream:
    json.dump(record, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=record["status"])))
