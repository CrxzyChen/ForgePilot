"""Check failed-case coverage and unchanged production, then seal the planning receipt."""
from pathlib import Path

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base / "poll-flush-record.log")["path"])
report = bound(progress)
assert report["status"] == "FIRST_POLL_FLUSH_REPRODUCES_FOREIGN_DEVICE_FAILURE_REJECTED"
assert not report["productionChanged"] and report["qualification"] == "NOT_RUN"
assert report["validation"] == dict(
    arms=2, executedVariantsPerArm=2, unexecutedVariantsPerArm=8,
    actualDefaultPasses=2, actualForeignFailures=2, failedGates=2,
    allocations=588, deletions=588, ownedAfterClose=0)
for arm in report["observations"]:
    assert read(arm["gate"])["status"] == "FAIL"
    assert [r["outcome"] for r in arm["rows"]] == ["PASS", "FAIL"]
assert read(report["previousFailedWindow"]["gate"])["status"] == "FAIL"
for path, digest in report["productionSources"].items():
    bind(path, digest)
planning = json.loads(next(line for line in (base / "poll-flush-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if line.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["poll-flush-record.log", "poll-flush-sync.log", "poll-flush-planning.log"]:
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
    identity="n08-poll-flush-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report["status"], productionChanged=False, qualification="NOT_RUN",
    progress=str(progress), bindings=len(hashes), previousVerifiedBindings=report["previousVerifiedBindings"],
    planning=planning, hashes=hashes)
out = base / "poll-flush-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
