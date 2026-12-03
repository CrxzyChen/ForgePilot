"""Exact native/Worker duration joins in the preserved failed diagnostic capture."""
from pathlib import Path
import copy
import hashlib
import json
import math

root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
def sha(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
contract=root/"docs/development/contracts/N08-WORKER-NATIVE-ANALYSIS.json"
spec=read(contract)
for p,h in spec["hashes"].items():assert sha(p)==h,p
raw_path=Path(spec["raw"]);folder=raw_path.parent;raw=read(raw_path)
main=read(folder/"host-wait-phases.json");worker=read(folder/"worker-wait-2.json")
ledger=read(folder/"ledger.json")["report"];native=read(folder/"worker-native-cost.json")
assert raw["status"]=="FAIL" and raw["progress"]==dict(status="COLLECTING",frames=3642,nativeTick=5418,runtimeStatus="paused")
assert raw["failedRuntime"]["hostScheduleOverload"]==spec["overload"]
assert raw["cleanupExit"]==dict(code=0,signal=None) and not raw.get("forcedCleanup")
assert ledger["status"]=="COMPLETE" and ledger["afterTick"]==5418
retirement_path=root/"artifacts/engine-product/N08/worker-native-failed-retirement.json"
assert read(retirement_path)==dict(checked=13,alive=[])
main_source=Path(spec["hostAnalyzer"])
prefix=main_source.read_text(encoding="utf-8").split("raw_path = Path(sys.argv[1]).absolute()")[0]
before="    assert not overloads"
after="    assert len(overloads)==1 and overloads[0]['debtNs']==102535661 and overloads[0]['owner']==1"
assert prefix.count(before)==1
ns={};exec(compile(prefix.replace(before,after),str(main_source),"exec"),ns)
main_join=ns["validate"](main,ledger,raw["startup"]["pid"])
worker_source=root/"scripts/engine-product/analyze-worker-reply-phases.py"
prefix=worker_source.read_text(encoding="utf-8").split("raw_path = Path(sys.argv[1]).absolute()")[0]
assert prefix.count('worker["gcCapacity"] == 2048')==1
wns={};exec(compile(prefix.replace('worker["gcCapacity"] == 2048','worker["gcCapacity"] == 4096'),str(worker_source),"exec"),wns)
joined=wns["validate"](worker,main,ledger,dict(pid=main["pid"],rows=main_join["rows"]))
assert len(joined["rows"])==5417 and len(joined["warm"])==3600
rows_by_tick={r["tick"]:r for r in joined["rows"]}
commits={r["tick"]:r for r in ledger["commits"]}
stats=wns["stats"]

def validate_native(n):
    assert n["overflow"]==0 and 0<n["bytes"]<=65536
    assert len(n["text"].encode("utf-8"))==n["bytes"]
    owners=[p for p in raw["runningProcesses"]["nativeIdentities"] if "--trace-compound-cost" in p["args"]]
    assert len(owners)==1 and n["nativePid"]==owners[0]["pid"]
    assert owners[0]["args"][1:]==["--trace-compound-cost","--trace-compound-after-tick=600"]
    records=[json.loads(line) for line in n["text"].splitlines()]
    assert len(records)==128
    pairs={}
    for r in records:
        assert r["version"]=="native-compound-cost-trace/1" and r["phase"] in ("compound","frame")
        pair=pairs.setdefault(r["tick"],{})
        assert r["phase"] not in pair
        pair[r["phase"]]=r
    assert set(pairs)==set(range(601,665))
    out=[]
    for tick,pair in sorted(pairs.items()):
        assert set(pair)=={"compound","frame"}
        c,f=pair["compound"],pair["frame"]
        assert c["sequence"]==f["sequence"] and isinstance(c["sequence"],int) and c["sequence"]>=0
        if out:assert c["sequence"]==out[-1]["sequence"]+1
        assert c["committed_ticks"]==1 and not c["presentation_failed"] and not c["gameplay_failed"]
        cost=f["cost"];assert cost["response_ok"]
        w=rows_by_tick[tick]
        assert cost["stdout_bytes"]==w["responseBytes"]
        assert abs(c["step_wall_ms"]-w["nativeSimulationMs"])<1e-7
        vals=dict(stepMs=c["step_wall_ms"],advanceAndPoseMs=c["advance_pose_wall_ms"],
                  handlerMs=c["handler_wall_ms"],poseEncodeMs=c["encode_wall_ms"],
                  framePrepareMs=cost["frame_prepare_wall_ms"],pipeFlushMs=cost["pipe_flush_wall_ms"],
                  frameReleaseMs=cost["frame_release_wall_ms"])
        assert all(math.isfinite(v) and v>=0 for v in vals.values())
        vals["advancePoseMinusStepMs"]=vals["advanceAndPoseMs"]-vals["stepMs"]
        vals["otherHandlerMs"]=vals["handlerMs"]-vals["advanceAndPoseMs"]-vals["poseEncodeMs"]
        # The consumer can observe newline before pipe flush returns. Retain signed residual.
        vals["unassignedToFullResponseMs"]=w["nativeWriteToFullResponseMs"]-vals["handlerMs"]-vals["framePrepareMs"]-vals["pipeFlushMs"]
        vals.update(nativeResponseMs=w["nativeWriteToFullResponseMs"],workerGcOverlapMs=w["workerGcOverlapMs"],
                    parseMs=w["phases"]["jsonParse"],bytes=cost["stdout_bytes"])
        out.append(dict(tick=tick,sequence=c["sequence"],**vals))
    return out

native_rows=validate_native(native)
controls=[]
def reject(name,change):
    n=copy.deepcopy(native);change(n)
    try:validate_native(n)
    except (AssertionError,KeyError):controls.append(name)
    else:raise AssertionError(name)
def edit_record(n,change):
    records=[json.loads(s) for s in n["text"].splitlines()]
    change(records)
    n["text"]="".join(json.dumps(r,separators=(",",":"))+"\n" for r in records)
    n["bytes"]=len(n["text"].encode("utf-8"))
reject("foreign-native-pid",lambda n:n.update(nativePid=-1))
reject("overflow",lambda n:n.update(overflow=1))
reject("missing-frame",lambda n:edit_record(n,lambda r:r.pop()))
reject("wrong-sequence",lambda n:edit_record(n,lambda r:r[0].update(sequence=-1)))
reject("wrong-tick",lambda n:edit_record(n,lambda r:r[0].update(tick=999)))
reject("wrong-response-bytes",lambda n:edit_record(n,lambda r:r[1]["cost"].update(stdout_bytes=1)))
reject("wrong-step-duration",lambda n:edit_record(n,lambda r:r[0].update(step_wall_ms=0)))
reject("failed-response",lambda n:edit_record(n,lambda r:r[1]["cost"].update(response_ok=False)))
reject("negative-duration",lambda n:edit_record(n,lambda r:r[0].update(encode_wall_ms=-1)))
summary={k:stats([r[k] for r in native_rows]) for k in native_rows[0] if k not in ("tick","sequence")}
warm=joined["warm"]
warm_summary={k:stats([r[k] for r in warm]) for k in ("totalMs","mainRoundTripMs","nativeWriteToFullResponseMs","nativeSimulationMs","nativeResponseMinusSimulationMs","workerGcOverlapMs","roundTripResidualMs")}
warm_summary["phases"]={k:stats([r["phases"][k] for r in warm]) for k in wns["NAMES"]}
files=[contract,raw_path,folder/"host-wait-phases.json",folder/"ledger.json",folder/"worker-wait-2.json",folder/"worker-native-cost.json",retirement_path,main_source,worker_source,Path(__file__).absolute()]
result=dict(identity="n08-worker-native-cost-analysis/1",status="FAILED_WINDOW_NATIVE64_ANALYZED_NOT_QUALIFIED",
            originalGateStatus="FAIL",drawCallbacks=3642,requiredDrawCallbacks=4200,commits=5418,joinedRequests=5417,
            nativeSamples=64,nativeTickRange=[601,664],nativeSummary=summary,nativeRows=native_rows,warm=warm_summary,
            rows=joined["rows"],mainRows=main_join["rows"],negativeControls=controls,overload=spec["overload"],
            failedCleanup=raw["cleanupExit"],failedObservedRetirement=read(retirement_path),
            productionChanged=False,qualification="NOT_RUN",
            limitations=["64native and3600warm populations are distinct; no mixing means or paired previous-window subtraction.",
                         "Native wall time is not CPU time. Unassigned residual includes native request parse/dispatch, diagnostic stderr, transport, Worker wake/dispatch.",
                         "GC overlaps are not causal attribution. No renderer/browser task trace in this window.",
                         "Both diagnostic full windows failed; neither is a successful performance or flicker qualification.",
                         "13 observed identities retired after failure cleanup; full normal lifecycle gate incomplete."],
            hashes={str(p):sha(p) for p in files})
output=folder/"worker-native-cost-analysis.json"
with output.open("x",encoding="utf-8") as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(output),status=result["status"],native=summary,negativeControls=controls)))
