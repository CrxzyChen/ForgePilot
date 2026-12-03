from pathlib import Path
import hashlib
import json

root=Path.cwd()
base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))


def sha(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()


progress=Path(read(base/"tick-wait-record.log")["result"])
record=read(progress)
snapshots=read(progress.parent/"plan-snapshots.json")
aliases=[]
for p,h in record["hashes"].items():
    if sha(p)==h:continue
    matches=[s for s in snapshots if s["original"]==p and s["sha256"]==h]
    assert len(matches)==1 and sha(matches[0]["snapshot"])==h,p
    aliases.append(matches[0])
for row in record["historicalSourceAliases"]:
    assert sha(row["snapshot"])==row["sha256"]
planning=json.loads((base/"tick-wait-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"]=="PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"],planning["tasks"],planning["acceptance"])==(20,27,81)
task=next(t for m in read(root/"docs/development/ENGINE-PLAN.json")["milestones"] for t in m["tasks"] if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
assert not record["productionChanged"] and not record["productionAdopted"]
assert [g["status"] for g in record["gates"]]==["FAIL","PASS","PASS"]
assert [len(g["cases"]) for g in record["gates"]]==[1,3,3]
assert all(v["reduction"]<0 for v in record["comparison"].values())
assert record["failedObservedRetirement"]==dict(checked=13,alive=[])
assert record["ordinaryCandidateWindow"]==record["inputTrials"]=="NOT_RUN_LOCAL_PERFORMANCE_REJECTED"
files=[progress,progress.parent/"plan-snapshots.json",Path(__file__).absolute(),
       root/"docs/development/ENGINE-PLAN.json",base/"tick-wait-record.log",
       base/"tick-wait-sync.log",base/"tick-wait-planning.log"]
result=dict(identity="n08-tick-wait-final-verification/1",status=record["status"],
            progress=str(progress),bindings=len(record["hashes"]),
            historicalPlanSources=aliases,productionChanged=False,productionAdopted=False,
            qualification="NOT_RUN",planning=planning,hashes={str(p):sha(p) for p in files})
with (base/"tick-wait-final-verification.json").open("x",encoding="utf-8") as f:
    json.dump(result,f,indent=2)
print(json.dumps(dict(status=result["status"],bindings=result["bindings"],progress=str(progress),planning=planning)))
