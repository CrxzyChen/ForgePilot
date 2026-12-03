"""Verify actual attribution/candidate coverage, original failures and production preservation."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))

progress = Path(read(base / "deformation-details-record.log")["path"])
report = read(bind(progress))
with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(lambda pair: bind(*pair), report["hashes"].items()):
        pass
assert report["status"] == "CURRENT_DEFORMATION_DETAILS_MEASURED_FINITE_SCAN_REJECTED_ORDINARY"
assert not report["productionChanged"] and report["qualification"] == "NOT_RUN"
assert read(report["gate"])["status"] == "PASS"
assert read(report["trial"]["gate"])["status"] == "PASS"
assert read(report["trial"]["failedGate"])["status"] == "FAIL"
assert read(report["previousFailedWindow"]["gate"])["status"] == "FAIL"
assert report["trial"]["local"]["decision"] == "ELIGIBLE_FOR_ORDINARY_TRIAL"
assert report["ordinary"]["decision"] == "REJECT_ORDINARY_INPUT_GATE"
comparison = read(report["ordinary"]["comparison"])
assert comparison["budgets"] == ["PASS"] * 4
assert comparison["windows"][1]["input"]["p95UpperBoundMs"] > comparison["perCandidateLimitMs"]
assert report["validation"] == dict(
    passiveRafs=256, freshSubmissions=51, instancedGroups=204, drawCallbacks=4200,
    originalNegativeControls=12, analysisNegativeControls=9, diagnosticRetiredProcesses=13,
    ordinaryInputs=480, ordinaryWindows=4, pixelControlsPerWindow=5, publicationControlsPerWindow=8,
    ordinaryRetiredProcesses=52, finiteCases=12301, customCalls=4, rejectedCases=5,
    gpuFields=30670848, allocations=210, deletions=210)
for path, digest in report["productionSources"].items():
    bind(path, digest)
planning = json.loads(next(line for line in (base / "deformation-details-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if line.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["deformation-details-record.log", "deformation-details-sync.log", "deformation-details-planning.log"]:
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
    identity="n08-deformation-details-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report["status"], productionChanged=False, qualification="NOT_RUN",
    progress=str(progress), bindings=len(hashes), previousVerifiedBindings=report["previousVerifiedBindings"],
    planning=planning, hashes=hashes)
out = base / "deformation-details-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
