"""Exact owner/permit/tick joins; GC intersections are observations, not causality."""
from pathlib import Path
import bisect
import collections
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
    return dict(samples=len(values), mean=statistics.mean(values),
                p50=statistics.median(values), p95=values[math.ceil(len(values)*.95)-1],
                maximum=values[-1])


def union(intervals):
    result = []
    for start, end in sorted(intervals):
        assert math.isfinite(start) and math.isfinite(end) and end >= start
        if result and start <= result[-1][1]:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result


def validate(host, ledger, main_pid):
    assert host["identity"] == "n08-host-wait-phases/1" and host["pid"] == main_pid
    assert host["clock"] == "node:perf_hooks.performance.now"
    assert host["width"] == 6 and host["gcWidth"] == 5 and not host["forcedGc"]
    assert not host["failures"] and host["overflow"] == host["gcOverflow"] == host["activeOwner"] == 0
    assert len(host["rows"]) % 6 == len(host["gc"]) % 5 == 0
    assert len(host["rows"]) <= host["capacity"]*6 and len(host["gc"]) <= host["gcCapacity"]*5
    assert ledger["status"] == ledger["completionClock"]["status"] == "COMPLETE"
    assert ledger["omitted"] == ledger["completionClock"]["omitted"] == 0
    native = {row["tick"]: row["simulationMs"] for row in ledger["commits"]}
    assert list(native) == list(range(1, ledger["afterTick"]+1))
    assert len(native) == len(ledger["commits"]) == len(ledger["completionClock"]["commits"])
    assert [r["tick"] for r in ledger["completionClock"]["commits"]] == list(native)
    clock = [int(r["completedAtNs"]) for r in ledger["completionClock"]["commits"]]
    assert all(b >= a for a, b in zip(clock, clock[1:]))
    groups, acks, manual, overloads = collections.defaultdict(dict), {}, [], []
    last = -math.inf
    for i in range(0, len(host["rows"]), 6):
        t, kind, owner, epoch, permit, value = host["rows"][i:i+6]
        assert all(math.isfinite(v) for v in (t, kind, owner, epoch, permit, value)) and t >= last
        assert all(v == int(v) for v in (kind, owner, epoch, permit, value))
        last = t
        if kind == 6:
            assert (owner, value) not in acks
            acks[owner, value] = t
        elif kind == 9:
            overloads.append(dict(time=t, owner=owner, debtNs=value))
        elif owner and epoch and permit:
            assert kind not in groups[owner, epoch, permit]
            groups[owner, epoch, permit][kind] = (t, value)
        else:
            assert owner == epoch == permit == 0 and kind in range(10, 17)
            manual.append([t, kind, value])
    assert not overloads
    gc = []
    for i in range(0, len(host["gc"]), 5):
        start, duration, kind, flags, observed = host["gc"][i:i+5]
        assert all(math.isfinite(v) for v in (start, duration, kind, flags, observed))
        assert duration >= 0 and observed >= start+duration-.01
        gc.append([start, start+duration])
    merged = union(gc)
    ends = [b for _, b in merged]

    def overlap(a, b):
        assert b >= a
        total = 0
        for x, y in merged[bisect.bisect_right(ends, a):]:
            if x >= b:
                break
            total += max(0, min(y, b)-max(x, a))
        return total

    rows, skipped, ticks = [], [], set()
    order = [1, 10, 11, 12, 13, 14, 15, 16, 2, 3, 4, 5, 6, 7]
    for (owner, epoch, permit), g in groups.items():
        assert set(g) >= {1, 2, 3, 4, 5, 7}
        assert (owner, g[5][1]) in acks
        g[6] = (acks[owner, g[5][1]], g[5][1])
        if g[2][1] == 0:
            assert not set(g).intersection(range(10, 17))
            skipped.append([owner, epoch, permit])
            continue
        assert g[2][1] == 1 and set(g) == set(order)
        assert all(g[b][0] >= g[a][0] for a, b in zip(order, order[1:]))
        tick = g[10][1]+1
        assert tick in native and tick not in ticks
        ticks.add(tick)
        phase = {
            "dispatchToChunk": (1, 10), "requestPreparation": (10, 11),
            "publicationFlush": (11, 12), "receiptAwait": (12, 13),
            "accountingAndUi": (13, 14), "emit": (14, 15),
            "finally": (15, 16), "advanceUnwind": (16, 2),
            "beforeComplete": (2, 3), "completeCall": (3, 4),
            "completeQueue": (4, 5), "completeAck": (5, 6),
            "completeCallback": (6, 7),
        }
        values = {name: g[b][0]-g[a][0] for name, (a, b) in phase.items()}
        total = g[7][0]-g[1][0]
        assert abs(sum(values.values())-total) < 1e-7
        rpc = g[13][0]-g[11][0]
        assert native[tick] >= 0 and rpc >= native[tick]-.01
        rows.append(dict(tick=tick, owner=owner, epoch=epoch, permit=permit,
                         start=g[1][0], end=g[7][0], totalMs=total, phases=values,
                         rpcSpanMs=rpc, nativeSimulationMs=native[tick],
                         rpcMinusSimulationMs=rpc-native[tick],
                         gcOverlapMs=overlap(g[1][0], g[7][0]),
                         phaseGcOverlapMs={name:overlap(g[a][0], g[b][0]) for name, (a, b) in phase.items()}))
    assert ticks == set(range(2, ledger["afterTick"]+1))
    rows.sort(key=lambda r: r["tick"])
    warm = [r for r in rows if 600 < r["tick"] <= 4200]
    assert len(warm) == 3600
    return dict(rows=rows, warm=warm, manualEvents=len(manual), skipped=skipped,
                gcIntervals=merged, gcEvents=len(gc),
                warmGcUnionMs=overlap(warm[0]["start"], warm[-1]["end"]))


raw_path = Path(sys.argv[1]).absolute()
folder = raw_path.parent
raw, host, ledger = read(raw_path), read(folder/"host-wait-phases.json"), read(folder/"ledger.json")["report"]
assert raw["status"] == "PASS" and raw["progress"]["frames"] == 4200
assert raw["exit"] == dict(code=0, signal=None) and raw["retirement"] == dict(checked=13, alive=[])
assert len(raw["negativeControls"]) == 12
joined = validate(host, ledger, raw["startup"]["pid"])
controls = []
for name, change in [
    ("wrong-main-pid", lambda h: h.__setitem__("pid", h["pid"]+1)),
    ("overflow", lambda h: h.__setitem__("overflow", 1)),
    ("duplicate-phase", lambda h: h["rows"].__setitem__(slice(48, 54), h["rows"][54:60])),
    ("wrong-phase-order", lambda h: h["rows"].__setitem__(54, h["rows"][48]-1)),
    ("wrong-tick", lambda h: h["rows"].__setitem__(59, 999999)),
    ("negative-gc-duration", lambda h: h["gc"].__setitem__(1, -1)),
]:
    bad = copy.deepcopy(host)
    change(bad)
    try:
        validate(bad, ledger, raw["startup"]["pid"])
    except (AssertionError, KeyError):
        controls.append(name)
    else:
        raise AssertionError(name)
assert union([[1, 4], [2, 3], [3, 5], [7, 8]]) == [[1, 5], [7, 8]]
controls.append("nested-gc-union-no-double-count")
warm = joined["warm"]
summary = {name:stats([r[name] for r in warm]) for name in
           ("totalMs", "rpcSpanMs", "nativeSimulationMs", "rpcMinusSimulationMs", "gcOverlapMs")}
summary["phases"] = {name:stats([r["phases"][name] for r in warm]) for name in warm[0]["phases"]}
summary["phaseGcOverlap"] = {name:stats([r["phaseGcOverlapMs"][name] for r in warm]) for name in warm[0]["phases"]}
summary["warmGcUnionMs"] = joined["warmGcUnionMs"]
summary["warmWindowMs"] = warm[-1]["end"]-warm[0]["start"]
summary["warmGcWindowPercent"] = joined["warmGcUnionMs"]/summary["warmWindowMs"]*100
summary["receiptAwaitFractionOfSummedPermitMs"] = sum(r["phases"]["receiptAwait"] for r in warm)/sum(r["totalMs"] for r in warm)
files = [raw_path, folder/"host-wait-phases.json", folder/"ledger.json", Path(__file__).absolute(),
         Path("docs/development/contracts/N08-HOST-WAIT-PHASES.json").absolute()]
record = dict(identity="n08-host-wait-phase-analysis/1", status="VALIDATED_DIAGNOSTIC",
              qualification="NOT_RUN", source=str(raw_path), pid=host["pid"],
              joinedPermits=len(joined["rows"]), warmPermits=len(warm), manualEvents=joined["manualEvents"],
              skippedPermits=joined["skipped"], gcEvents=joined["gcEvents"], summary=summary,
              largest=sorted(warm, key=lambda r:-r["totalMs"])[:12], rows=joined["rows"],
              negativeControls=controls,
              limitations=[
                  "Node main-process GC only; not renderer GC or browser compositor tasks.",
                  "Receipt wait includes Native Tick, native compound response work, worker and transport processing, main message delivery and promise scheduling.",
                  "GC overlap is same-process temporal intersection, not proof of causality; permit spans can overlap around acknowledgment delivery.",
                  "Native elapsed durations are joined by exact Tick; absolute native and Node timestamps are never subtracted.",
                  "No recurring overload occurred in this capture; it cannot identify the cause of the prior failed candidate warmup.",
                  "Production, canvas/presenter, scheduler and debt policies unchanged; no ordinary input or full performance qualification.",
              ], hashes={str(p):sha(p) for p in files})
output = folder/"host-wait-analysis.json"
with output.open("x", encoding="utf-8") as f:
    json.dump(record, f, indent=2)
print(json.dumps(dict(path=str(output), joinedPermits=record["joinedPermits"], gcEvents=record["gcEvents"],
                      summary=summary, negativeControls=controls)))
