"""Review bounded host phases; diagnostic only, never frame qualification."""
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def binding(path):
    path = Path(path).resolve()
    return {"path": str(path), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def distribution(values):
    values = sorted(values)
    assert values and all(math.isfinite(v) and v >= 0 for v in values)
    return {"count": len(values), "mean": statistics.mean(values),
            "p50": statistics.median(values), "p95": values[math.ceil(len(values) * .95) - 1],
            "max": values[-1]}


raw_path, gate_path, output = map(Path, sys.argv[1:])
raw, gate = read(raw_path), read(gate_path)
assert raw["status"] == gate["status"] == "PASS"
assert len(gate["cases"]) == 1 and gate["cases"][0]["status"] == "PASS"
assert not gate["failures"] and not gate["skips"] and not gate["changedInputs"]
assert raw["exit"] == {"code": 0, "signal": None}
assert raw["sourcePreserved"] and not raw["retirement"]["alive"]
assert raw["retirement"]["checked"] >= 1
assert raw["ledger"]["report"]["status"] == "COMPLETE"
assert raw["ledger"]["report"]["omitted"] == 0
phase_path = Path(raw["phaseFile"])
phases = read(phase_path)
assert phases["mainOverflow"] == phases["workerOverflow"] == 0
assert len(phases["main"]) <= 4096 and len(phases["worker"]) <= 4096
start, end = raw["phaseStart"], raw["phaseEnd"]
assert start["sessionId"] == end["sessionId"]
assert start["executionRevision"] == end["executionRevision"]
assert start["status"] == end["status"] == "running"
lo, hi = start["tick"], end["tick"]
ticks = list(range(lo + 1, hi + 1))
assert len(ticks) > 100
assert [r["tick"] for r in raw["ledger"]["report"]["commits"] if lo < r["tick"] <= hi] == ticks
definitions = {
    "advance": ("main", "committed", ["started", "native", "uiStart", "uiEnd", "end"]),
    "worker-advance": ("worker", "committed", ["start", "reply", "validation", "projection", "end"]),
    "host-decode": ("main", "tick", ["start", "end"]),
    "pose-decode": ("worker", "tick", ["start", "end"]),
}
summary = {}
for kind, (stream, tick, fields) in definitions.items():
    rows = [r for r in phases[stream] if r["kind"] == kind and lo < r[tick] <= hi]
    assert [r[tick] for r in rows] == ticks, kind
    for row in rows:
        assert all(math.isfinite(row[k]) for k in fields)
        assert [row[k] for k in fields] == sorted(row[k] for k in fields), row
        if kind == "advance":
            assert row["complete"] and row["count"] == 1 and row["committed"] == row["first"] + 1
            assert row["generation"] == start["generation"] == end["generation"]
        elif stream == "worker":
            assert row["session"] == start["sessionId"]
        elif kind == "host-decode":
            assert row["op"] == "advanceSummary"
    pairs = list(zip(fields[:-1], fields[1:]))
    if len(fields) > 2:
        pairs.append((fields[0], fields[-1]))
    summary[kind] = {f"{a}->{b}": distribution([r[b] - r[a] for r in rows]) for a, b in pairs}
    if kind == "advance":
        span = rows[-1]["end"] - rows[0]["started"]
        throughput = len(rows) * 1000 / span
geometry = raw["draws"]["geometry"]
assert geometry["width"] == 1280 and geometry["height"] == 720 and geometry["devicePixelRatio"] == 1
frames = [f for f in raw["draws"]["frames"] if lo < f["tick"] <= hi]
assert frames
record = {
    "identity": "r18-current-host-path-review/1", "status": "PASS_DIAGNOSTIC_INTEGRITY",
    "raw": binding(raw_path), "gate": binding(gate_path), "phases": binding(phase_path),
    "method": binding(phase_path.parent / "method.json"), "reviewer": binding(__file__),
    "ticks": {"lowerExclusive": lo, "upperInclusive": hi, "count": len(ticks)},
    "phasesMs": summary, "hostCommitRatePerSecond": throughput,
    "drawCallbacksMs": distribution([f["drawEndMs"] - f["drawStartMs"] for f in frames]),
    "retiredOwners": raw["retirement"]["checked"],
    "limits": ["Diagnostic instrumentation cost is unqualified.",
               "Within-function durations only; no cross-clock subtraction.",
               "Commit throughput is not FPS, and draw callbacks are not full frames.",
               "A short sequential before/after window does not establish causal speedup."],
    "qualification": "NOT_RUN", "formalAdmission": False,
}
output.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"output": str(output), "ticks": len(ticks), "hostCommitRatePerSecond": throughput}))
