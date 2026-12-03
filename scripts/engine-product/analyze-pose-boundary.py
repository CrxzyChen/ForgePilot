"""Same-request, same-Tick phase accounting, including partial failed windows."""
from pathlib import Path
import collections
import copy
import hashlib
import json
import math
import statistics
import sys

root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
raw_path=Path(sys.argv[1]).absolute()
folder=raw_path.parent
raw=read(raw_path)
ledger=read(folder/"ledger.json")["report"]
main=read(folder/"host-wait-phases.json")
workers=list(folder.glob("worker-wait-*.json"))
assert len(workers)==1
worker=read(workers[0])
ORDER=[30,31,40,41,42,43,44,45,46,47,48,49,50,51,
       60,61,62,63,64,65,66,67,68,69,70,71,52,53,32,33,34,35,36,37,38,39]
NAMES=["requestDispatch","sessionAdmission","requestSerialize","nativeQueue","nativeWrite",
       "nativeResponseWait","utf8Decode","jsonParse","nativeReplyValidation","promiseAndEnvelope",
       "advanceValidation","worldProjection","presentationProjection","beforePoseRequests",
       "poseRequests","envelopeCheck","layoutEntry","layoutAdmission","base64AndRequestAdmission",
       "inflateAndDetach","numericAdmission","poseIdentityPins","layoutReturn","closeCheck",
       "packetAccept","beforeIdentity","identityUpdate","summaryReturn","beforePresentation",
       "presentationEncode","postReplyFrontier","layoutAndFieldsEncode","beforePost","workerPost","requestFinally"]
MAIN_ORDER=[1,10,17,18,11,12,20,21,22,23,24,25,13,14,15,16,2,3,4,5,6,7]
MAIN_NAMES=["dispatchToChunk","requestPreparation","workerPost","postReturn","publicationFlush",
            "replyDispatchAwait","replyDecode","uiApply","audioApply","renderApply","replyFinalize",
            "replyPromiseResume","accountingAndUi","emit","finally","advanceUnwind",
            "beforeComplete","completeCall","completeQueue","completeAck","completeCallback"]


def validate(w,m,l):
    n=l["afterTick"]
    assert l["status"]==l["completionClock"]["status"]=="COMPLETE"
    assert l["omitted"]==l["completionClock"]["omitted"]==0
    assert [r["tick"] for r in l["commits"]]==list(range(1,n+1))
    assert [r["tick"] for r in l["completionClock"]["commits"]]==list(range(1,n+1))
    assert w["sessionIdentity"]==dict(session=l["session"],revision=l["revision"])
    assert w["pid"]==m["pid"]==raw["startup"]["pid"] and w["threadId"]>0
    for v in (w,m):
        assert v["clock"]=="node:perf_hooks.performance.now"
        assert v["width"]==6 and v["gcWidth"]==5
        assert not v["failures"] and not v["forcedGc"]
        assert v["overflow"]==v["gcOverflow"]==v["activeOwner"]==0
        assert len(v["rows"])%6==len(v["gc"])%5==0
        assert len(v["rows"])<=v["capacity"]*6 and len(v["gc"])<=v["gcCapacity"]*5
        last=-math.inf
        for i in range(0,len(v["rows"]),6):
            t,*ids=v["rows"][i:i+6]
            assert math.isfinite(t) and t>=last
            assert all(math.isfinite(x) and x==int(x) for x in ids)
            last=t
    assert w["requestId"]==0 and w["capacity"]==393216 and w["gcCapacity"]==4096
    groups=collections.defaultdict(dict)
    for i in range(0,len(w["rows"]),6):
        t,k,owner,epoch,request,value=w["rows"][i:i+6]
        assert owner==w["threadId"] and epoch==1 and request>0
        assert k in ORDER and k not in groups[request]
        groups[request][k]=(t,value)
    assert len(groups)==n
    parent=collections.defaultdict(dict)
    acks={}
    overloads=[]
    for i in range(0,len(m["rows"]),6):
        t,k,owner,epoch,permit,value=m["rows"][i:i+6]
        if k==6:
            assert (owner,value) not in acks
            acks[owner,value]=t
        elif k==9:
            overloads.append(value)
        elif owner and epoch and permit:
            assert k not in parent[owner,epoch,permit]
            parent[owner,epoch,permit][k]=(t,value)
    expected=[] if raw["status"]=="PASS" else [raw["failedRuntime"]["hostScheduleOverload"]["initialDebtNs"]]
    assert overloads==expected
    parent_requests={}
    for (owner,epoch,permit),g in parent.items():
        if g[2][1]==0:
            assert not set(g).intersection(range(10,26))
            continue
        assert g[2][1]==1
        g[6]=(acks[owner,g[5][1]],g[5][1])
        assert set(g)==set(MAIN_ORDER)
        assert all(g[b][0]>=g[a][0] for a,b in zip(MAIN_ORDER,MAIN_ORDER[1:]))
        request=g[17][1]
        assert request==g[18][1]==g[20][1] and request not in parent_requests
        parent_requests[request]=g
    rows=[]
    seen=set()
    for request,g in groups.items():
        assert set(g)==set(ORDER)
        assert all(g[b][0]>=g[a][0] for a,b in zip(ORDER,ORDER[1:]))
        tick=g[30][1]+1
        assert tick not in seen
        seen.add(tick)
        if tick==1:
            continue
        h=parent_requests[request]
        assert h[10][1]+1==tick
        phases={name:g[b][0]-g[a][0] for name,a,b in zip(NAMES,ORDER,ORDER[1:])}
        assert abs(sum(phases.values())-(g[39][0]-g[30][0]))<1e-7
        main_phases={name:h[b][0]-h[a][0] for name,a,b in zip(MAIN_NAMES,MAIN_ORDER,MAIN_ORDER[1:])}
        assert abs(sum(main_phases.values())-(h[7][0]-h[1][0]))<1e-7
        rows.append(dict(tick=tick,request=request,phases=phases,mainPhases=main_phases,
                         nativeSimulationMs=l["commits"][tick-1]["simulationMs"],
                         workerMs=g[39][0]-g[30][0],mainMs=h[7][0]-h[1][0]))
    assert seen==set(range(1,n+1)) and len(parent_requests)==n-1
    return sorted(rows,key=lambda r:r["tick"])


rows=validate(worker,main,ledger)
controls=[]
for name in ("foreign-session","missing-phase","wrong-request","phase-time","overflow","ledger-tick"):
    w,m,l=copy.deepcopy(worker),copy.deepcopy(main),copy.deepcopy(ledger)
    if name=="foreign-session":w["sessionIdentity"]["session"]="foreign"
    elif name=="missing-phase":del w["rows"][0:6]
    elif name=="wrong-request":w["rows"][4]=-1
    elif name=="phase-time":w["rows"][6]=-1
    elif name=="overflow":w["overflow"]=1
    else:l["commits"][0]["tick"]=2
    try:validate(w,m,l)
    except (AssertionError,KeyError):controls.append(name)
    else:raise AssertionError(name)


def stats(v):
    ordered=sorted(v)
    return dict(samples=len(v),mean=statistics.mean(v),p95=ordered[math.ceil(len(v)*.95)-1],maximum=max(v))


def summarize(selected):
    assert selected
    return dict(ticks=[selected[0]["tick"],selected[-1]["tick"]],
                workerMs=stats([r["workerMs"] for r in selected]),mainMs=stats([r["mainMs"] for r in selected]),
                nativeSimulationMs=stats([r["nativeSimulationMs"] for r in selected]),
                phases={k:stats([r["phases"][k] for r in selected]) for k in NAMES},
                mainPhases={k:stats([r["mainPhases"][k] for r in selected]) for k in MAIN_NAMES})


warm=[r for r in rows if 600<r["tick"]<=4200]
assert warm
files=[Path(__file__).absolute(),raw_path,folder/"ledger.json",folder/"host-wait-phases.json",workers[0],
       root/"docs/development/contracts/N08-POSE-WAIT-BOUNDARY.json",folder.parent/"prepared.json"]
def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
result=dict(identity="n08-pose-wait-boundary-analysis/1",status="VALIDATED_PHASES_NOT_QUALIFICATION",
            originalGateStatus=raw["status"],commits=ledger["afterTick"],drawCallbacks=raw["progress"]["frames"],
            warm=summarize(warm),tail=summarize(rows[-120:]),rows=rows,negativeControls=controls,
            productionChanged=False,qualification="NOT_RUN",
            limitations=["All main and Worker durations remain on their own clocks; native simulation is joined by Tick, not absolute timestamp.",
                         "Instrumentation changes execution cost; this does not replace an uninstrumented qualification window.",
                         "A failed full window stays failed even when its partial trace is valid.",
                         "Fine stages include validation and allocation together where named; no assumption they can be skipped or deferred."],
            hashes={str(p):sha(p) for p in files})
out=folder/"pose-boundary-analysis.json"
with out.open("x",encoding="utf-8") as f:json.dump(result,f,indent=2)
print(json.dumps(dict(path=str(out),originalStatus=raw["status"],commits=ledger["afterTick"],
                     warm=result["warm"],tail=result["tail"],negativeControls=controls)))
