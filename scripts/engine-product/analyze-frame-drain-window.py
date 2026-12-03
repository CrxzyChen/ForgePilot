"""Retain every intervention interval and associate scheduler decisions by frame identity."""
from pathlib import Path
import collections
import hashlib
import json
import math
import statistics
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values), minimum=values[0],
                p95=values[math.ceil(.95*len(values))-1], maximum=values[-1]) if values else dict(samples=0)


def analyze(raw, browser, trace, drain):
    assert drain["phase"] == "RESTORED" and drain["pending"] == 0 and drain["functionsRestored"]
    assert drain["afterFrames"] == 8 and drain["holdMs"] == 50
    assert drain["enabled"] == (drain["mode"] == "hold")
    assert [m["name"] for m in drain["marks"]] == ["installed", "activated", "released", "restored"]
    assert drain["marks"][1]["frames"] >= 8
    assert drain["activatedAt"] <= drain["releaseAt"] <= drain["restoredAt"]
    if drain["enabled"]:
        assert drain["releaseAt"]-drain["activatedAt"] >= 50 and drain["deferrals"] > 0
    else:
        assert drain["releaseAt"] == drain["activatedAt"] and drain["deferrals"] == 0
    pid = browser["clock"]["renderer"]["pid"]
    tid = browser["clock"]["renderer"]["tid"]
    offset = browser["clock"]["offsetUs"]
    events = trace["traceEvents"]
    marks = [e for e in events if e["name"].startswith("n08-frame-drain-")]
    assert len(marks) == 4
    for event, mark in zip(marks, drain["marks"]):
        assert (event["pid"], event["tid"]) == (pid, tid)
        assert event["name"] == "n08-frame-drain-"+mark["name"] and event["ph"] == "I"
        assert abs(event["ts"]-(mark["at"]*1000+offset)) <= 2
        assert json.loads(event["args"]["data"]["detail"]) == {
            k: mark[k] for k in ["phase", "frames", "tick"]}
    start, end = [e["ts"] for e in events if e["name"] in ["n08-complete-frame-start", "n08-complete-frame-end"]]
    activation, release = drain["activatedAt"]*1000+offset, drain["releaseAt"]*1000+offset
    assert start <= activation <= release < end
    states = [e for e in events if e["pid"] == pid and e["name"] == "SchedulerStateMachine"]
    rows, missing = [], []
    seen = set()
    for begin in events:
        if begin["pid"] != pid or begin["name"] != "Scheduler::BeginImplFrame" or not start <= begin["ts"] <= end:
            continue
        seq = begin["args"]["args"]["sequence_number"]
        terminal = []
        for event in states:
            state = event["args"]["cc_scheduler_state"]
            args = state["begin_impl_frame_args"].get("last_args")
            major = state["state_machine"]["major_state"]
            if (event["tid"] == begin["tid"] and args and args["sequence_number"] == seq
                and begin["ts"] <= event["ts"] <= event["ts"]+event["dur"] <= begin["ts"]+begin["dur"]
                and major["begin_impl_frame_state"] == "BEGIN_IMPL_FRAME_INSIDE_BEGIN_FRAME"
                and major["next_action"] == "CC_SCHEDULER_ACTION_V2_NONE"):
                terminal.append(event)
        if not terminal:
            missing.append(dict(sequence=seq, ts=begin["ts"], reason="No terminal state inside exact BeginImplFrame"))
            continue
        assert len(terminal) == 1
        state = terminal[0]["args"]["cc_scheduler_state"]
        args = state["begin_impl_frame_args"]["last_args"]
        key = (args["source_id"], seq)
        assert key not in seen
        seen.add(key)
        assert args["frame_time_us"] == begin["args"]["args"]["frame_time_us"]
        deadlines = [e for e in events if e["pid"] == pid and e["tid"] == begin["tid"]
                     and e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline"
                     and terminal[0]["ts"]+terminal[0]["dur"] <= e["ts"] < begin["ts"]+begin["dur"]]
        assert len(deadlines) == 1
        major, minor = state["state_machine"]["major_state"], state["state_machine"]["minor_state"]
        group = "before" if begin["ts"] < activation else ("held" if begin["ts"] < release else "after")
        rows.append(dict(source=key[0], sequence=seq, timestamp=begin["ts"], group=group,
                         stateTimestamp=terminal[0]["ts"], major=major, minor=minor,
                         initialDeadline=deadlines[0]["args"]["deadline mode"],
                         sinceReleaseMs=(begin["ts"]-release)/1000))
    assert rows and any(r["group"] == "before" for r in rows) and any(r["group"] == "after" for r in rows)
    groups = {}
    for name in ["before", "held", "after"]:
        selected = [r for r in rows if r["group"] == name]
        groups[name] = dict(
            frames=len(selected),
            undrawnActiveTree=sum(r["minor"]["active_tree_needs_first_draw"] for r in selected),
            fastMainThread=sum(r["minor"]["critical_begin_main_frame_to_activate_is_fast"] for r in selected),
            initialDeadlineModes=dict(collections.Counter(r["initialDeadline"] for r in selected)),
            pendingMainStates=dict(collections.Counter(r["major"]["begin_main_frame_state"] for r in selected)),
        )
    # Include the intervened gap in actual draw callback cadence. The full
    # ordinary window's existing measurement is preserved independently.
    draws = [r for r in raw["draws"]["frames"] if start <= r["drawStartMs"]*1000+offset <= end]
    gaps = [dict(fromDraw=a["drawId"], toDraw=b["drawId"],
                 ms=b["drawStartMs"]-a["drawStartMs"],
                 crossesIntervention=a["drawStartMs"]*1000+offset < release and b["drawStartMs"]*1000+offset >= activation)
            for a, b in zip(draws, draws[1:])]
    frames = browser["browserFrames"]
    by_frame = {r["id"]: r for r in frames}
    gpu_groups = {}
    for name in ["before", "held", "after"]:
        selected = [r for r in browser["joined"]
                    if ("before" if by_frame[r["browserFrame"]]["renderBegin"] < activation else
                        "held" if by_frame[r["browserFrame"]]["renderBegin"] < release else "after") == name]
        gpu_groups[name] = dict(
            frames=len(selected),
            submissionStartToFeedbackMs=stats(r["submissionStartToFeedbackMs"] for r in selected),
            browserAfterRenderMs=stats(r["browserAfterRenderMs"] for r in selected),
            frameAdvances=dict(collections.Counter(by_frame[r["browserFrame"]]["beginFrameAdvance"] for r in selected)))
    after = [r for r in rows if r["group"] == "after"]
    return dict(
        rows=rows, groups=groups, gpuGroups=gpu_groups, missingStates=missing,
        holdActualMs=drain["releaseAt"]-drain["activatedAt"], traceWindowMs=(end-start)/1000,
        nativeTicksDuringHold=drain["marks"][2]["tick"]-drain["marks"][1]["tick"],
        callbacks=draws and len(draws), callbackCadenceMs=stats(g["ms"] for g in gaps),
        interventionGaps=[g for g in gaps if g["crossesIntervention"]],
        afterWithoutUndrawnActiveTree=[dict(sequence=r["sequence"], sinceReleaseMs=r["sinceReleaseMs"],
                                          initialDeadline=r["initialDeadline"]) for r in after if not r["minor"]["active_tree_needs_first_draw"]],
        wholeWindow=raw["measurement"],
    )


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve().parent
    # Reuse unchanged GPU/browser validation, including its original negative
    # controls. It records the exact 32-frame derivation beside the capture.
    subprocess.run([sys.executable, str(root/"scripts/engine-product/analyze-viz-frame-window.py"),
                    str(folder/"result.json")], cwd=root, check=True, stdout=subprocess.DEVNULL)
    raw = read(folder/"result.json")
    browser = read(folder/"complete-frame-analysis.json")
    trace = read(folder/"complete-frame-trace.json")
    drain = read(folder/"frame-drain.json")
    result = analyze(raw, browser, trace, drain)
    # Reject incorrect intervention ownership, clock, retirement and ordering.
    import copy
    controls = []
    for name in ["clock", "unrestored", "pending", "reverse-release", "wrong-mark-owner", "duplicate-state"]:
        r, b, t, d = map(copy.deepcopy, [raw, browser, trace, drain])
        if name == "clock":
            d["marks"][0]["at"] += 1
        elif name == "unrestored":
            d["functionsRestored"] = False
        elif name == "pending":
            d["pending"] = 1
        elif name == "reverse-release":
            d["releaseAt"] = d["activatedAt"]-1
        elif name == "wrong-mark-owner":
            next(e for e in t["traceEvents"] if e["name"] == "n08-frame-drain-released")["pid"] = -1
        else:
            target = result["rows"][0]["stateTimestamp"]
            t["traceEvents"].append(copy.deepcopy(next(e for e in t["traceEvents"]
                if e["name"] == "SchedulerStateMachine" and e["ts"] == target)))
        try:
            analyze(r, b, t, d)
        except AssertionError:
            controls.append(name)
        else:
            raise AssertionError(name)
    paths = [Path(__file__).resolve(), folder/"result.json", folder/"complete-frame-analysis.json",
             folder/"complete-frame-trace.json", folder/"frame-drain.json",
             root/"docs/development/contracts/N08-FRAME-DRAIN-WINDOW.json"]
    record = dict(identity="n08-frame-drain-analysis/1", status="ONE_SHOT_INTERVENTION_AND_ALL_COSTS_RETAINED",
                  mode=drain["mode"], qualification="NOT_RUN", **result, negativeControls=controls,
                  limitations=["One-off diagnostic intervention; a deferred application callback is a visible-update cost.",
                      "Initial deadline selection can change later in that compositor frame; states are retained explicitly.",
                      "No input-latency improvement or physical presentation claim; native ticks and reused pictures are separate.",
                      "No periodic hold, renderer flag or production optimization is adopted."],
                  hashes={str(p): sha(p) for p in paths})
    with (folder/"frame-drain-analysis.json").open("x", encoding="utf-8") as stream:
        json.dump(record, stream, indent=2)
        stream.write("\n")
    print(json.dumps({k: v for k, v in record.items() if k not in ["rows", "hashes", "wholeWindow"]}))
