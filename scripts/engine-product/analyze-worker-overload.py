"""Analyze the preserved failed window without changing its full-gate failure."""
from pathlib import Path
import copy
import hashlib
import json

root = Path.cwd()
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))


def sha(p):
    with Path(p).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


contract = root / "docs/development/contracts/N08-WORKER-OVERLOAD-ANALYSIS.json"
spec = read(contract)
for p,h in spec["hashes"].items():
    assert sha(p) == h,p
raw_path = Path(spec["raw"])
folder = raw_path.parent
raw, main = read(raw_path), read(folder/"host-wait-phases.json")
worker_path = folder/"worker-wait-2.json"
worker, ledger = read(worker_path), read(folder/"ledger.json")["report"]
assert raw["status"] == "FAIL" and raw["progress"] == dict(status="COLLECTING",frames=3476,nativeTick=4294,runtimeStatus="paused")
assert raw["cleanupExit"] == dict(code=0,signal=None) and not raw.get("forcedCleanup")
assert ledger["afterTick"] == 4294 and ledger["status"] == "COMPLETE"
assert raw["failedRuntime"]["hostScheduleOverload"] == spec["overload"]
retirement_path = root/"artifacts/engine-product/N08/worker-reply-failed-retirement.json"
retirement = read(retirement_path)
assert retirement == dict(checked=13,alive=[])
main_source = Path(spec["hostAnalyzer"])
main_prefix = main_source.read_text(encoding="utf-8").split("raw_path = Path(sys.argv[1]).absolute()")[0]
before = "    assert not overloads"
after = "    assert len(overloads)==1 and overloads[0]['debtNs']==100074869 and overloads[0]['owner']==1"
assert main_prefix.count(before) == 1
main_prefix = main_prefix.replace(before,after)
main_ns = {}
exec(compile(main_prefix,str(main_source),"exec"),main_ns)
main_join = main_ns["validate"](main,ledger,raw["startup"]["pid"])
assert len(main_join["rows"]) == 4293 and len(main_join["warm"]) == 3600
host_analysis = dict(pid=main["pid"],rows=main_join["rows"])
worker_source = root/"scripts/engine-product/analyze-worker-reply-phases.py"
worker_prefix = worker_source.read_text(encoding="utf-8").split("raw_path = Path(sys.argv[1]).absolute()")[0]
worker_ns = {}
exec(compile(worker_prefix,str(worker_source),"exec"),worker_ns)
joined = worker_ns["validate"](worker,main,ledger,host_analysis)
assert len(joined["rows"]) == 4293 and len(joined["warm"]) == 3600


def event_at(kind):
    return next(i for i in range(0,len(worker["rows"]),6) if worker["rows"][i+1] == kind)


controls = []
for name, change in [
    ("foreign-worker-pid",lambda w:w.__setitem__("pid",w["pid"]+1)),
    ("foreign-session",lambda w:w["sessionIdentity"].__setitem__("session","foreign")),
    ("wrong-request",lambda w:w["rows"].__setitem__(event_at(30)+4,9999999)),
    ("wrong-tick",lambda w:w["rows"].__setitem__(event_at(30)+5,9999999)),
    ("missing-json-parse",lambda w:w["rows"].__delitem__(slice(event_at(46),event_at(46)+6))),
    ("phase-order",lambda w:w["rows"].__setitem__(event_at(45),w["rows"][event_at(44)]-1)),
    ("overflow",lambda w:w.__setitem__("overflow",1)),
    ("negative-gc-duration",lambda w:w["gc"].__setitem__(1,-1)),
]:
    bad = copy.deepcopy(worker)
    change(bad)
    try:
        worker_ns["validate"](bad,main,ledger,host_analysis)
    except (AssertionError,KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
overload_index = next(i for i in range(0,len(main["rows"]),6) if main["rows"][i+1] == 9)
for name, change in [
    ("wrong-overload-debt",lambda h:h["rows"].__setitem__(overload_index+5,100)),
    ("main-clock-owner",lambda h:h.__setitem__("pid",h["pid"]+1)),
]:
    bad = copy.deepcopy(main)
    change(bad)
    try:
        main_ns["validate"](bad,ledger,raw["startup"]["pid"])
    except (AssertionError,KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
assert worker_ns["union"]([[1,5],[2,3],[4,6]]) == [[1,6]]
controls.append("nested-gc-union")
stats = worker_ns["stats"]


def summarize(rows):
    result = {name:stats([r[name] for r in rows]) for name in
              ("totalMs","mainRoundTripMs","workerReceiveToPostMs","roundTripResidualMs",
               "nativeWriteToFullResponseMs","nativeSimulationMs","nativeResponseMinusSimulationMs",
               "responseBytes","workerGcOverlapMs")}
    result["phases"] = {name:stats([r["phases"][name] for r in rows]) for name in worker_ns["NAMES"]}
    result["phaseGcOverlap"] = {name:stats([r["phaseGcOverlapMs"][name] for r in rows]) for name in worker_ns["NAMES"]}
    return result


warm, tail = joined["warm"], [r for r in joined["rows"] if r["tick"] > 4200]
assert len(tail) == 94
warm_summary, tail_summary = summarize(warm),summarize(tail)
warm_summary["workerGcUnionMs"] = joined["warmGcUnionMs"]
warm_summary["workerWindowMs"] = warm[-1]["end"]-warm[0]["start"]
warm_summary["workerGcWindowPercent"] = joined["warmGcUnionMs"]/warm_summary["workerWindowMs"]*100
warm_summary["mainGcUnionMs"] = main_join["warmGcUnionMs"]
warm_summary["mainWindowMs"] = main_join["warm"][-1]["end"]-main_join["warm"][0]["start"]
warm_summary["mainGcWindowPercent"] = warm_summary["mainGcUnionMs"]/warm_summary["mainWindowMs"]*100
trigger_time = main["rows"][overload_index]
last_main = main_join["rows"][-1]
assert last_main["tick"] == 4294
trigger = dict(timeMainMs=trigger_time,debtNs=100074869,tick=4294,
               lastMainStartMs=last_main["start"],lastMainEndMs=last_main["end"],
               finalMainSuffixAfterNotificationMs=max(0,last_main["end"]-trigger_time),
               note="Final main completion callback may include handling after overload notification; that suffix is not evidence of what caused overload.")
files = [contract,raw_path,folder/"host-wait-phases.json",folder/"ledger.json",worker_path,
         main_source,worker_source,Path(__file__).absolute(),retirement_path,folder/"failed-observed-owners.json"]
record = dict(identity="n08-worker-overload-analysis/1",status="FAILED_WINDOW_ANALYZED_NOT_QUALIFIED",
              source=str(raw_path),originalGateStatus="FAIL",drawCallbacks=3476,requiredDrawCallbacks=4200,
              commits=4294,joinedMainPermits=4293,joinedWorkerRequests=4293,
              warmRequests=3600,tailRequests=94,workerGcEvents=joined["gcEvents"],
              mainGcEvents=main_join["gcEvents"],trigger=trigger,warm=warm_summary,tail=tail_summary,
              largest=sorted(joined["rows"],key=lambda r:-r["mainRoundTripMs"])[:12],
              tailRows=tail,rows=joined["rows"],mainRows=main_join["rows"],negativeControls=controls,
              mainValidatorDerivation=dict(source=str(main_source),before=before,after=after),
              failedCleanup=raw["cleanupExit"],failedObservedRetirement=retirement,
              productionChanged=False,qualification="NOT_RUN",
              limitations=[
                  "Original full4200 callback gate failed. Available3600Tick warm subsection and final94Ticks do not make that gate pass.",
                  "Diagnostics could affect scheduling; this capture alone does not establish an uninstrumented overload root cause.",
                  "Native response minus Tick duration includes non-Tick native work, transport and Worker wakeup, not pure native CPU.",
                  "Roundtrip residual includes queues/serialization/delivery. Cross-clock origins never subtracted.",
                  "GC overlap is temporal evidence, not exact causality. Main and Worker GC are analyzed on their respective clocks.",
                  "Normal-gate lifecycle was not completed;13 observed processes were separately verified retired after failure cleanup.",
              ],hashes={str(p):sha(p) for p in files})
output = folder/"worker-overload-analysis.json"
with output.open("x",encoding="utf-8") as f:
    json.dump(record,f,indent=2)
print(json.dumps(dict(path=str(output),status=record["status"],warm=warm_summary,
                      tail=tail_summary,trigger=trigger,negativeControls=controls)))
