"""Verify exact evidence plus deliberate planning snapshots after board synchronization."""
from pathlib import Path
import hashlib
import json

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))


def sha(p):
    with Path(p).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


progress = Path(read(base / "binding-content-record.log")["result"])
record = read(progress)
snapshots = read(progress.parent / "plan-snapshots.json")
aliases = []
for name, digest in record["hashes"].items():
    if sha(name) == digest:
        continue
    matching = [s for s in snapshots if s["original"] == name and s["sha256"] == digest]
    assert len(matching) == 1 and sha(matching[0]["snapshot"]) == digest, name
    aliases.append(matching[0])
planning = json.loads((base / "binding-content-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
plan = read(root / "docs/development/ENGINE-PLAN.json")
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
assert not record["productionChanged"] and not record["productionAdopted"]
assert record["status"] == "LOCAL_BENEFIT_ORDINARY_WARMUP_FAILED_NOT_ADOPTED"
assert record["input"]["candidateSamples"] == 0 and record["input"]["candidateP95Ms"] is None
assert record["controlRetirement"] == dict(checked=13, alive=[])
assert record["failedCleanup"] == dict(code=0, signal=None)
files = [progress, progress.parent / "plan-snapshots.json", Path(__file__).resolve(),
         root / "docs/development/ENGINE-PLAN.json", base / "binding-content-record.log",
         base / "binding-content-sync.log", base / "binding-content-planning.log"]
result = dict(identity="n08-binding-content-final-verification/1",
              status="ORDINARY_WARMUP_FAILED_PRODUCTION_UNCHANGED", progress=str(progress),
              bindings=len(record["hashes"]), historicalPlanSources=aliases,
              productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
              planning=planning, hashes={str(p):sha(p) for p in files})
with (base / "binding-content-final-verification.json").open("x", encoding="utf-8") as f:
    json.dump(result, f, indent=2)
print(json.dumps(result))
