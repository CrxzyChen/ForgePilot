"""Join completed draws with private same-frame cadence counters."""
import hashlib
import json
from pathlib import Path
import sys


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def bound(path):
    return {"path": str(Path(path).resolve()), "sha256": hashlib.sha256(Path(path).read_bytes()).hexdigest()}


raw_path, gate_path, output = map(Path, sys.argv[1:])
raw, gate = read(raw_path), read(gate_path)
assert raw["status"] == gate["status"] == "PASS"
assert len(gate["cases"]) == 1 and gate["cases"][0]["status"] == "PASS"
assert not gate["failures"] and not gate["skips"] and not gate["changedInputs"]
assert raw["exit"] == {"code": 0, "signal": None} and not raw["retirement"]["alive"]
assert raw["sourcePreserved"] and raw["ledger"]["report"]["status"] == "COMPLETE"
assert raw["draws"]["status"] == "COLLECTING" and not raw["draws"]["failedDraws"]
assert raw["repeatDraw"]["overflow"] == 0
assert len(raw["repeatDraw"]["rows"]) <= 4200
all_rows = raw["repeatDraw"]["rows"]
by_id = {r["drawId"]: r for r in all_rows}
assert len(by_id) == len(all_rows)
# The actor reads draw and cadence reports in two sequential CDP calls.
# Bind the entire earlier draw cut exactly; later cadence rows are unmeasured.
assert len(all_rows) >= len(raw["draws"]["frames"])
assert [r["drawId"] for r in all_rows[:len(raw["draws"]["frames"])]] == [r["drawId"] for r in raw["draws"]["frames"]]
lo, hi = raw["phaseStart"]["tick"], raw["phaseEnd"]["tick"]
rows, previous = [], None
for frame in raw["draws"]["frames"]:
    row = by_id[frame["drawId"]]
    assert row["tick"] == frame["tick"] and row["cadence"]
    cadence = row["cadence"]
    assert cadence["lastFrameActors"] == len(row["actors"])
    assert 0 <= cadence["lastFrameRefreshes"] <= cadence["lastFrameActors"]
    if previous:
        assert cadence["presentedFrames"] == previous["cadence"]["presentedFrames"] + 1
    same_tick = previous is not None and row["tick"] == previous["tick"]
    same_payload = same_tick and row["payload"] == previous["payload"]
    no_refresh = cadence["lastFrameRefreshes"] == 0
    if same_payload and no_refresh:
        assert row["actors"] == previous["actors"]
    if lo < row["tick"] <= hi:
        rows.append({"drawId": frame["drawId"], "tick": row["tick"], "payload": row["payload"],
                     "sameTick": same_tick, "samePayload": same_payload, "noRefresh": no_refresh,
                     "refreshes": cadence["lastFrameRefreshes"],
                     "callbackMs": frame["drawEndMs"] - frame["drawStartMs"]})
    previous = row
assert len(rows) > 100
eligible = [r for r in rows if r["samePayload"] and r["noRefresh"]]
total_ms = sum(r["callbackMs"] for r in rows)
eligible_ms = sum(r["callbackMs"] for r in eligible)
record = {
    "identity": "r18-repeat-draw-work-review/1", "status": "PASS_DIAGNOSTIC_INTEGRITY",
    "raw": bound(raw_path), "gate": bound(gate_path), "reviewer": bound(__file__),
    "method": bound(raw_path.parent.parent / "method.json"),
    "laterCadenceCutUnmeasured": [r["drawId"] for r in all_rows[len(raw["draws"]["frames"]):]],
    "summary": {"measuredDraws": len(rows), "uniqueTicks": len({r["tick"] for r in rows}),
                "repeatedTickDraws": sum(r["sameTick"] for r in rows),
                "samePayloadDraws": sum(r["samePayload"] for r in rows),
                "samePayloadZeroRefreshDraws": len(eligible),
                "allDrawCallbackMs": total_ms, "candidateDrawCallbackMs": eligible_ms,
                "candidateFractionOfCallbackTime": eligible_ms / total_ms,
                "retiredOwners": raw["retirement"]["checked"]},
    "rows": rows,
    "limits": ["Candidate fraction is an upper bound, not predicted speedup.",
               "This proves exact immutable payload identity and unchanged sampled actor states; resource/geometry/context ownership still needs a reuse guard.",
               "Pending actor cadence must still progress and refresh at its existing1/2/4frame boundaries.",
               "No GPU/OS present/physical input or observer-overhead qualification."],
    "qualification": "NOT_RUN", "formalAdmission": False,
}
output.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"output": str(output), "summary": record["summary"]}))
