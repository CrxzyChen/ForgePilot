from pathlib import Path
import hashlib
import json

root=Path.cwd();base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
def sha(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
progress=Path(read(base/"worker-native-record-final.log")["result"]);record=read(progress)
snapshots=read(progress.parent/"plan-snapshots.json");aliases=[]
for path,digest in record["hashes"].items():
    if sha(path)==digest:continue
    matches=[r for r in snapshots if r["original"]==path and r["sha256"]==digest]
    assert len(matches)==1 and sha(matches[0]["snapshot"])==digest,path
    aliases.append(matches[0])
planning=json.loads((base/"worker-native-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"]=="PASS_PLAN_AND_ISOLATION"
assert(planning["accepted"],planning["tasks"],planning["acceptance"])==(20,27,81)
task=next(t for m in read(root/"docs/development/ENGINE-PLAN.json")["milestones"] for t in m["tasks"] if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
assert not record["productionChanged"] and not record["productionAdopted"]
assert [c["commits"] for c in record["captures"]]==[4294,5418]
assert [c["drawCallbacks"] for c in record["captures"]]==[3476,3642]
assert all(c["originalStatus"]=="FAIL" and c["failedObservedRetirement"]==dict(checked=13,alive=[]) for c in record["captures"])
assert [len(c["negativeControls"]) for c in record["captures"]]==[11,9]
files=[progress,progress.parent/"plan-snapshots.json",Path(__file__).absolute(),
       root/"docs/development/ENGINE-PLAN.json",base/"worker-native-record-final.log",
       base/"worker-native-sync.log",base/"worker-native-planning.log"]
result=dict(identity="n08-worker-native-final-verification/1",
            status=record["status"],progress=str(progress),bindings=len(record["hashes"]),
            historicalPlanSources=aliases,productionChanged=False,productionAdopted=False,
            qualification="NOT_RUN",planning=planning,hashes={str(p):sha(p) for p in files})
with (base/"worker-native-final-verification.json").open("x",encoding="utf-8") as f:json.dump(result,f,indent=2)
print(json.dumps(result))
