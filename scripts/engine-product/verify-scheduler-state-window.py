"""Verify the current deadline cause without upgrading diagnostic qualification."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
progress = Path(read(base/"scheduler-state-record.log")["path"])
report = read(bind(progress))
with ThreadPoolExecutor(max_workers=8) as pool:
    for _ in pool.map(lambda pair: bind(*pair), report["hashes"].items()):
        pass
assert report["status"] == "IMMEDIATE_EXPLAINED_BY_UNDRAWN_PREVIOUS_ACTIVE_TREE"
assert not report["productionChanged"] and report["qualification"] == "NOT_RUN"
assert report["branches"] == {"ACTIVE_TREE_FIRST_DRAW": 31} and report["mainThreadFast"] == 31
assert report["validation"] == dict(callbacks=4200, measured=3600, commits=5214, reusedPixels=355,
    gpuFrames=32, queries=128, joined=31, snapshots=1464, retired=13, originalControls=12,
    gpuControls=8, browserControls=8, flowControls=7, stateControls=8, branchOrderControls=3, missingFeedbackControl=True)
gate(report["gate"])
for path in [report["failedTraceGate"], report["previousFailedWindow"]["gate"]]+[f["gate"] for f in report["previousForeignFailures"]]:
    assert read(path)["status"] == "FAIL"
for p, h in report["productionSources"].items():
    bind(p, h)
planning = json.loads(next(s for s in (base/"scheduler-state-planning.log").read_text(
    encoding="utf-8-sig").splitlines() if s.startswith("{")))
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
for name in ["scheduler-state-record.log", "scheduler-state-sync.log", "scheduler-state-planning.log"]:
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
result = dict(identity="n08-scheduler-state-final-verification/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), status=report["status"],
    productionChanged=False, qualification="NOT_RUN", progress=str(progress), bindings=len(hashes),
    previousVerifiedBindings=report["previousVerifiedBindings"], planning=planning, hashes=hashes)
out = base/"scheduler-state-final-verification.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=result["status"])))
