from pathlib import Path
import hashlib
import json

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))


def sha(p):
    with Path(p).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


progress = Path(read(base / "host-wait-record.log")["result"])
record = read(progress)
snapshots = read(progress.parent / "plan-snapshots.json")
aliases = []
for name, digest in record["hashes"].items():
    if sha(name) == digest:
        continue
    matching = [s for s in snapshots if s["original"] == name and s["sha256"] == digest]
    assert len(matching) == 1 and sha(matching[0]["snapshot"]) == digest, name
    aliases.append(matching[0])
planning = json.loads((base / "host-wait-planning.log").read_text(encoding="utf-8-sig").strip().splitlines()[-1])
assert planning["status"] == "PASS_PLAN_AND_ISOLATION"
assert (planning["accepted"], planning["tasks"], planning["acceptance"]) == (20, 27, 81)
plan = read(root / "docs/development/ENGINE-PLAN.json")
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
assert progress.relative_to(root).as_posix() in task["evidence"]
assert not record["productionChanged"] and not record["productionAdopted"]
assert [c["commits"] for c in record["captures"]] == [5389, 5633]
assert all(c["retirement"] == dict(checked=13, alive=[]) for c in record["captures"])
assert [len(c["negativeControls"]) for c in record["captures"]] == [7, 8]
files = [progress, progress.parent / "plan-snapshots.json", Path(__file__).absolute(),
         root / "docs/development/ENGINE-PLAN.json", base / "host-wait-record.log",
         base / "host-wait-sync.log", base / "host-wait-planning.log"]
result = dict(identity="n08-host-wait-final-verification/1", status="HOST_PRE_HANDLER_WAIT_ISOLATED_PRODUCTION_UNCHANGED",
              progress=str(progress), bindings=len(record["hashes"]), historicalPlanSources=aliases,
              productionChanged=False, productionAdopted=False, qualification="NOT_RUN", planning=planning,
              hashes={str(p):sha(p) for p in files})
with (base / "host-wait-final-verification.json").open("x", encoding="utf-8") as f:
    json.dump(result, f, indent=2)
print(json.dumps(result))
