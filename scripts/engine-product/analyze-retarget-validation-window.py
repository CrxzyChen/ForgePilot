"""Analyze the single failed ordinary candidate window; never relabel its gate."""
from pathlib import Path
import copy
import hashlib
import json
import math
import statistics

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
directory = base / "studio-engine-profile-prepared-MEj2Jw/capture-1p0EoK"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
ledger = read(directory / "ledger.json")["report"]
raw = read(directory / "result.json")
retirement = read(base / "retarget-validation-failed-retirement.json")
control_path = base / "studio-engine-profile-prepared-Tjn6YB/capture-R80Xa7/result.json"
control = read(control_path)


def validate(report, capture, retired):
    assert capture["status"] == "FAIL"
    assert capture["progress"] == dict(status="COLLECTING", frames=775,
                                     nativeTick=1080, runtimeStatus="paused")
    runtime = capture["failedRuntime"]
    assert (report["session"], report["revision"]) == (
        runtime["sessionId"], runtime["executionRevision"])
    assert report["status"] == "COMPLETE" and report["omitted"] == 0
    assert report["afterTick"] == 1080
    assert [r["tick"] for r in report["commits"]] == list(range(1, 1081))
    clock = report["completionClock"]
    assert clock["status"] == "COMPLETE" and clock["omitted"] == 0
    assert [r["tick"] for r in clock["commits"]] == list(range(1, 1081))
    times = [int(r["completedAtNs"]) for r in clock["commits"]]
    assert all(a < b for a, b in zip(times, times[1:]))
    assert all(math.isfinite(r["simulationMs"]) and r["simulationMs"] >= 0
               for r in report["commits"])
    assert runtime["hostScheduleOverload"] == dict(
        version="engine-host-schedule/1", initialDebtNs=101018907, tick=1080)
    assert capture["cleanupExit"] == dict(code=0, signal=None)
    assert not capture.get("forcedCleanup")
    assert retired == dict(checked=13, alive=[])


validate(ledger, raw, retirement)
negative = []
for name in ("omitted", "foreign-session", "missing-tick", "clock-backwards",
             "wrong-debt", "cleanup-failed", "owner-alive"):
    l, r, t = copy.deepcopy(ledger), copy.deepcopy(raw), copy.deepcopy(retirement)
    if name == "omitted":
        l["omitted"] = 1
    elif name == "foreign-session":
        l["session"] = "foreign"
    elif name == "missing-tick":
        l["commits"].pop()
    elif name == "clock-backwards":
        l["completionClock"]["commits"][-1]["completedAtNs"] = "0"
    elif name == "wrong-debt":
        r["failedRuntime"]["hostScheduleOverload"]["initialDebtNs"] = 0
    elif name == "cleanup-failed":
        r["cleanupExit"]["code"] = 1
    else:
        t["alive"] = [1]
    try:
        validate(l, r, t)
    except AssertionError:
        negative.append(dict(case=name, status="PASS_REJECTED"))
    else:
        raise AssertionError("negative control accepted: " + name)

times = {r["tick"]: int(r["completedAtNs"])
         for r in ledger["completionClock"]["commits"]}
costs = {r["tick"]: r["simulationMs"] for r in ledger["commits"]}


def stats(values):
    ordered = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values),
                p95=ordered[math.ceil(len(values) * .95) - 1], max=max(values))


def segment(start, end):
    elapsed = times[end] - times[start]
    return dict(ticks=[start, end], intervals=end-start,
                elapsedNs=elapsed, commitsPerSecond=(end-start)*1e9/elapsed,
                relativeTo60HzMs=elapsed/1e6-(end-start)*1000/60,
                nativeSimulationMs=stats([costs[t] for t in range(start+1, end+1)]),
                commitGapMs=stats([(times[t]-times[t-1])/1e6
                                   for t in range(start+1, end+1)]))


assert control["status"] == "PASS" and control["sourcePreserved"]
assert len(control["negativeControls"]) == 12
assert control["exit"] == dict(code=0, signal=None)
assert control["retirement"] == retirement
files = [Path(__file__).absolute(), directory/"ledger.json", directory/"result.json",
         control_path, base/"retarget-validation-failed-retirement.json",
         base/"retarget-validation-window-plan.json"]
hashes = {}
for path in files:
    with path.open("rb") as f:
        hashes[str(path)] = hashlib.file_digest(f, "sha256").hexdigest()
result = dict(
    identity="n08-retarget-validation-failed-window-analysis/1",
    status="ANALYSIS_PASS_ORIGINAL_WINDOW_FAIL", originalGateStatus="FAIL",
    productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
    inputTrials="NOT_RUN_FROZEN_STOP_AFTER_CANDIDATE_FULL_WINDOW_FAILURE",
    commits=1080, drawCallbacks=775, requiredDrawCallbacks=4200,
    overload=raw["failedRuntime"]["hostScheduleOverload"],
    nativeSimulationMs=stats(list(costs.values())),
    segments=[segment(600, 960), segment(960, 1080), segment(600, 1080)],
    failedObservedRetirement=retirement, negativeControls=negative,
    control=dict(originalGateStatus="PASS", measurement=control["measurement"],
                 negativeControlCount=12, normalRetirement=control["retirement"]),
    interpretation=[
        "101.018907ms is host cumulative scheduling debt, not a single native simulation call.",
        "Relative-to-60Hz values use only one native monotonic clock; they are not the host debt clock.",
        "Commit gaps include normal fixed-step idle, pose/response work and scheduling; gap minus simulation is not pure wasted wait.",
        "No phase traces in this ordinary window separate pose work, dispatch, browser, GC or OS waits; no causal attribution to the candidate is established.",
        "Control and candidate are separate sequential windows with unequal lengths; full-window means are not a paired performance estimate.",
        "Draw callback start cadence is not GPU/OS present cadence or physical input latency.",
        "Retirement after failed cleanup is not successful full-window lifecycle acceptance.",
    ], hashes=hashes)
with (base/"retarget-validation-window-analysis.json").open("x", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print(json.dumps({k: result[k] for k in
                  ("status", "nativeSimulationMs", "segments", "negativeControls")}))
