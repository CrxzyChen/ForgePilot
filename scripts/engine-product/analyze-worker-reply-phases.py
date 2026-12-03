"""Join Worker/main/native by request and Tick; subtract durations, never clock origins."""
from pathlib import Path
import bisect
import copy
import hashlib
import json
import math
import statistics
import sys

read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))


def sha(p):
    with Path(p).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def stats(values):
    values = sorted(values)
    assert values and all(math.isfinite(v) for v in values)
    return dict(samples=len(values), mean=statistics.mean(values), p50=statistics.median(values),
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1], minimum=values[0])


def union(intervals):
    result = []
    for a, b in sorted(intervals):
        assert math.isfinite(a) and math.isfinite(b) and b >= a
        if result and a <= result[-1][1]:
            result[-1][1] = max(result[-1][1], b)
        else:
            result.append([a, b])
    return result


ORDER = [30,31,40,41,42,43,44,45,46,47,48,49,50,51,52,53,32,33,34,35,36,37,38,39]
NAMES = ["requestDispatch","sessionAdmission","requestSerialize","nativeQueue","nativeWrite",
         "nativeResponseWait","utf8Decode","jsonParse","nativeReplyValidation","promiseAndEnvelope",
         "advanceValidation","worldProjection","presentationProjection","controllerAccept",
         "identityUpdate","summaryReturn","beforePresentation","presentationEncode",
         "postReplyFrontier","layoutAndFieldsEncode","beforePost","workerPost","requestFinally"]


def validate(worker, main, ledger, host_analysis):
    assert worker["identity"] == "n08-worker-reply-phases/1"
    assert worker["pid"] == main["pid"] == host_analysis["pid"]
    assert worker["threadId"] > 0 and worker["requestId"] == worker["activeOwner"] == 0
    assert worker["sessionIdentity"] == dict(session=ledger["session"], revision=ledger["revision"])
    assert worker["width"] == 6 and worker["gcWidth"] == 5
    assert worker["capacity"] == 196608 and worker["gcCapacity"] == 2048
    assert len(worker["rows"]) % 6 == len(worker["gc"]) % 5 == 0
    assert len(worker["rows"]) <= worker["capacity"]*6 and len(worker["gc"]) <= worker["gcCapacity"]*5
    assert worker["overflow"] == worker["gcOverflow"] == 0 and not worker["failures"] and not worker["forcedGc"]
    assert worker["clock"] == main["clock"] == "node:perf_hooks.performance.now"
    groups, last = {}, -math.inf
    for index in range(0, len(worker["rows"]), 6):
        t, kind, owner, epoch, request, value = worker["rows"][index:index+6]
        assert all(math.isfinite(v) for v in (t, kind, owner, epoch, request, value)) and t >= last
        assert owner == worker["threadId"] and epoch == 1
        assert all(v == int(v) for v in (kind, owner, epoch, request, value)) and request > 0
        group = groups.setdefault(request, {})
        assert kind in ORDER and kind not in group
        group[kind] = (t, value)
        last = t
    assert len(groups) == ledger["afterTick"]
    native = {row["tick"]:row["simulationMs"] for row in ledger["commits"]}
    assert len(native) == ledger["afterTick"]
    main_groups = {}
    for index in range(0, len(main["rows"]), 6):
        t, kind, owner, epoch, permit, value = main["rows"][index:index+6]
        if owner and epoch and permit and kind in (10,17,18,20):
            main_groups.setdefault((owner,epoch,permit), {})[kind] = (t,value)
    main_requests = {}
    for group in main_groups.values():
        assert set(group) == {10,17,18,20}
        request = group[17][1]
        assert request == group[18][1] == group[20][1] and request not in main_requests
        main_requests[request] = group
    host_ticks = {row["tick"] for row in host_analysis["rows"]}
    gc = []
    for index in range(0, len(worker["gc"]), 5):
        start, duration, kind, flags, observed = worker["gc"][index:index+5]
        assert all(math.isfinite(v) for v in (start,duration,kind,flags,observed))
        assert duration >= 0 and observed >= start+duration-.01
        gc.append([start,start+duration])
    merged = union(gc)
    ends = [b for _,b in merged]

    def overlap(a,b):
        total = 0
        for x,y in merged[bisect.bisect_right(ends,a):]:
            if x >= b:
                break
            total += max(0,min(y,b)-max(x,a))
        return total

    rows, ticks = [], set()
    for request, group in groups.items():
        assert set(group) == set(ORDER)
        assert all(group[b][0] >= group[a][0] for a,b in zip(ORDER,ORDER[1:]))
        tick = group[30][1]+1
        assert tick not in ticks and tick in native
        ticks.add(tick)
        # Initial manual Tick has no scheduler permit; it remains recorded, never warmed into timing.
        if tick == 1:
            continue
        assert request in main_requests and tick in host_ticks
        parent = main_requests[request]
        assert parent[10][1]+1 == tick
        durations = {name:group[b][0]-group[a][0] for name,a,b in zip(NAMES,ORDER,ORDER[1:])}
        full = group[39][0]-group[30][0]
        assert abs(full-sum(durations.values())) < 1e-7
        roundtrip = parent[20][0]-parent[17][0]
        service = group[37][0]-group[30][0]
        residual = roundtrip-service
        # Causal send/receive boundaries enclose service time; small clock quantization allowance only.
        assert residual >= -.05
        native_span = group[44][0]-group[42][0]
        assert native_span >= native[tick]-.01
        rows.append(dict(tick=tick,requestId=request,start=group[30][0],end=group[39][0],
                         totalMs=full,phases=durations,mainRoundTripMs=roundtrip,
                         workerReceiveToPostMs=service,roundTripResidualMs=residual,
                         nativeWriteToFullResponseMs=native_span,nativeSimulationMs=native[tick],
                         nativeResponseMinusSimulationMs=native_span-native[tick],
                         responseBytes=group[44][1],workerGcOverlapMs=overlap(group[30][0],group[39][0]),
                         phaseGcOverlapMs={name:overlap(group[a][0],group[b][0]) for name,a,b in zip(NAMES,ORDER,ORDER[1:])}))
    assert ticks == set(range(1,ledger["afterTick"]+1))
    assert set(main_requests) == {r["requestId"] for r in rows}
    rows.sort(key=lambda r:r["tick"])
    warm = [r for r in rows if 600 < r["tick"] <= 4200]
    assert len(warm) == 3600
    return dict(rows=rows,warm=warm,gcEvents=len(gc),
                warmGcUnionMs=overlap(warm[0]["start"],warm[-1]["end"]))


raw_path = Path(sys.argv[1]).absolute()
folder = raw_path.parent
raw, main = read(raw_path), read(folder/"host-wait-phases.json")
ledger = read(folder/"ledger.json")["report"]
host_analysis_path = folder/"host-receipt-analysis.json"
host_analysis = read(host_analysis_path)
paths = list(folder.glob("worker-wait-*.json"))
assert len(paths) == 1, paths
worker = read(paths[0])
assert raw["status"] == "PASS" and raw["progress"]["frames"] == 4200
assert raw["retirement"] == dict(checked=13,alive=[]) and raw["exit"] == dict(code=0,signal=None)
assert len(raw["negativeControls"]) == 12 and len(host_analysis["negativeControls"]) == 8
joined = validate(worker,main,ledger,host_analysis)
def at(kind):
    return next(i for i in range(0,len(worker["rows"]),6) if worker["rows"][i+1] == kind)
controls = []
for name, change in [
    ("foreign-pid",lambda w:w.__setitem__("pid",w["pid"]+1)),
    ("foreign-session",lambda w:w["sessionIdentity"].__setitem__("session","foreign")),
    ("wrong-worker-request",lambda w:w["rows"].__setitem__(at(30)+4,9999999)),
    ("wrong-tick",lambda w:w["rows"].__setitem__(at(30)+5,9999999)),
    ("missing-json-parse",lambda w:w["rows"].__delitem__(slice(at(46),at(46)+6))),
    ("phase-order",lambda w:w["rows"].__setitem__(at(45),w["rows"][at(44)]-1)),
    ("overflow",lambda w:w.__setitem__("overflow",1)),
    ("negative-gc-duration",lambda w:w["gc"].__setitem__(1,-1)),
]:
    bad = copy.deepcopy(worker)
    change(bad)
    try:
        validate(bad,main,ledger,host_analysis)
    except (AssertionError,KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
assert union([[1,5],[2,3],[4,6]]) == [[1,6]]
controls.append("nested-worker-gc-union")
warm = joined["warm"]
summary = {name:stats([r[name] for r in warm]) for name in
           ("totalMs","mainRoundTripMs","workerReceiveToPostMs","roundTripResidualMs",
            "nativeWriteToFullResponseMs","nativeSimulationMs","nativeResponseMinusSimulationMs",
            "responseBytes","workerGcOverlapMs")}
summary["phases"] = {name:stats([r["phases"][name] for r in warm]) for name in NAMES}
summary["phaseGcOverlap"] = {name:stats([r["phaseGcOverlapMs"][name] for r in warm]) for name in NAMES}
summary["warmGcUnionMs"] = joined["warmGcUnionMs"]
summary["warmWindowMs"] = warm[-1]["end"]-warm[0]["start"]
summary["warmGcWindowPercent"] = summary["warmGcUnionMs"]/summary["warmWindowMs"]*100
files = [raw_path,folder/"host-wait-phases.json",folder/"ledger.json",host_analysis_path,paths[0],
         Path(__file__).absolute(),Path("docs/development/contracts/N08-WORKER-REPLY-PHASES.json").absolute()]
record = dict(identity="n08-worker-reply-analysis/1",status="VALIDATED_DIAGNOSTIC",qualification="NOT_RUN",
              source=str(raw_path),workerThreadId=worker["threadId"],pid=worker["pid"],
              joinedRequests=len(joined["rows"]),warmRequests=len(warm),gcEvents=joined["gcEvents"],
              summary=summary,largest=sorted(warm,key=lambda r:-r["mainRoundTripMs"])[:12],
              rows=joined["rows"],negativeControls=controls,
              limitations=[
                  "Independent main/Worker/native clock origins never subtracted; exact request/Tick duration comparisons only.",
                  "Roundtrip residual includes message queues, serialization/deserialization and delivery; not pure OS wake or V8 deserialization.",
                  "Native response interval includes command processing beyond Tick simulation and transport/worker scheduling; not pure native CPU.",
                  "GC intersections use this Worker clock only; not exact causality or renderer GC.",
                  "Diagnostic current full workload only; no input, temporal-flicker or full N08 qualification.",
              ],hashes={str(p):sha(p) for p in files})
output = folder/"worker-reply-analysis.json"
with output.open("x",encoding="utf-8") as f:
    json.dump(record,f,indent=2)
print(json.dumps(dict(path=str(output),joinedRequests=record["joinedRequests"],gcEvents=record["gcEvents"],
                      summary=summary,negativeControls=controls)))
