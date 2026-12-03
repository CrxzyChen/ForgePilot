from pathlib import Path
import hashlib
import json

root = Path.cwd()
base = root/"artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
progress = Path(json.loads((base/"main-allocation-record.log").read_text(encoding="utf-8-sig").strip())["result"])
record = read(progress)
snapshots = read(progress.parent/"plan-snapshots.json")
aliases = []
for name, digest in record["hashes"].items():
    if sha(name) == digest:
        continue
    matches = [s for s in snapshots if s["original"] == name and s["sha256"] == digest]
    assert len(matches) == 1 and sha(matches[0]["snapshot"]) == digest, name
    aliases.append(matches[0])
planning = json.loads((base/"main-allocation-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
plan = read(root/"docs/development/ENGINE-PLAN.json")
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert progress.relative_to(root).as_posix() in task["evidence"]
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert not record["productionChanged"] and not record["productionAdopted"]
assert record["trial"]["decision"] == "REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED"
assert record["trial"]["timeReduction"] >= .10 and record["trial"]["allocationReduction"] < .30
for alias in record["sourceAliases"]:
    assert sha(alias["snapshot"]) == alias["expected"]
files = [progress, progress.parent/"plan-snapshots.json", Path(__file__).resolve(),
         root/"docs/development/ENGINE-PLAN.json", base/"main-allocation-record.log",
         base/"main-allocation-sync.log", base/"main-allocation-planning.log"]
result = dict(identity="n08-main-allocation-final-verification/1", status="SHADOW_SCAN_REJECTED_PRODUCTION_UNCHANGED",
              progress=str(progress), bindings=len(record["hashes"]), historicalPlanSources=aliases,
              productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
              planning=planning, hashes={str(p):sha(p) for p in files})
with (base/"main-allocation-final-verification.json").open("x", encoding="utf-8") as stream:
    json.dump(result, stream, indent=2)
print(json.dumps(result))
