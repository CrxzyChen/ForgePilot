from pathlib import Path
import hashlib
import json

root=Path.cwd()
base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
def sha(p):
    with Path(p).open("rb")as f:return hashlib.file_digest(f,"sha256").hexdigest()

progress=Path(read(base/"deferred-render-record-corrected.log")["result"])
record=read(progress)
snapshots=read(progress.parent/"plan-snapshots.json")
plan_aliases=[]
for path,expected in record["hashes"].items():
    if sha(path)==expected:continue
    matches=[r for r in snapshots if r["original"]==path and r["sha256"]==expected]
    assert len(matches)==1 and sha(matches[0]["snapshot"])==expected,path
    plan_aliases.append(matches[0])
for row in record["historicalSourceAliases"]:assert sha(row["snapshot"])==row["sha256"]
planning=json.loads((base/"deferred-render-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"]=="PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"],planning["tasks"],planning["acceptance"])==(20,27,81)
plan=read(root/"docs/development/ENGINE-PLAN.json")
task=next(t for m in plan["milestones"]for t in m["tasks"]if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN"for a in task["acceptance"])
assert progress.relative_to(root).as_posix()in task["evidence"]
assert record["status"]=="RETAINED_CRITICAL_PATH_REDUCTION_60HZ_UNQUALIFIED"
assert record["productionChanged"] and record["productionAdopted"] and record["qualification"]=="NOT_RUN"
gates=record["gates"]
assert gates["repeat-window"]["status"]=="FAIL"
assert gates["control-window"]["status"]=="FAIL"
assert gates["candidate-window"]["status"]=="PASS"
assert sum(len(gates[k]["cases"])for k in ["check-corrected","lifecycle","retirement"])==11
assert record["windows"]["repeat-window"]["commits"]==3172
assert record["windows"]["repeat-window"]["debtNs"]==102369843
assert record["windows"]["candidate-window"]["drawCallbacks"]==4200
assert record["input"]["control"]["samples"]==record["input"]["candidate"]["samples"]==120
assert record["input"]["candidate"]["p95UpperBoundMs"]<record["input"]["control"]["p95UpperBoundMs"]<100
assert record["visualAcceptance"]["answer"]=="没有闪烁"
files=[progress,progress.parent/"plan-snapshots.json",Path(__file__).absolute(),
       root/"docs/development/ENGINE-PLAN.json",base/"deferred-render-record-corrected.log",
       base/"deferred-render-sync.log",base/"deferred-render-planning.log"]
result=dict(identity="n08-deferred-render-final-verification/1",status=record["status"],
            progress=str(progress),bindings=len(record["hashes"]),historicalPlanSources=plan_aliases,
            productionChanged=True,productionAdopted=True,qualification="NOT_RUN",
            stable60Hz="NOT_ESTABLISHED_REPEAT_OVERLOAD",planning=planning,
            hashes={str(p):sha(p)for p in files})
with (base/"deferred-render-final-verification.json").open("x",encoding="utf-8")as f:
    json.dump(result,f,indent=2)
print(json.dumps(dict(status=result["status"],bindings=result["bindings"],progress=str(progress),planning=planning)))
