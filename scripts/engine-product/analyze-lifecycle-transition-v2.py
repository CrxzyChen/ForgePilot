"""Measure the lifecycle candidate without assuming that the deadline improved."""
from pathlib import Path
import collections
import copy
import hashlib
import json
import math
import statistics
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
folder = Path(sys.argv[1]).resolve().parent
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()

# Reuse completed GPU/browser outputs from the first analysis attempt only after
# checking every transitive binding. The first attempt failed on a new source-ID
# assertion after these original analyzers and their negative controls passed.
browser_reuse = []
for name in ["main-frame-gpu-analysis-drain-v2.json", "complete-frame-analysis-drain-v2.json"]:
    path = folder/name
    record = read(path)
    for p, h in record["hashes"].items():
        assert sha(p) == h, p
    browser_reuse.append(dict(path=str(path), sha256=sha(path), hashes=record["hashes"]))


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values), minimum=values[0],
                p95=values[math.ceil(.95*len(values))-1], maximum=values[-1]) if values else dict(samples=0)


def analyze(browser, trace):
    pid = browser["clock"]["renderer"]["pid"]
    events = trace["traceEvents"]
    marks = [[e for e in events if e["name"] == name] for name in
             ["n08-complete-frame-start", "n08-complete-frame-end"]]
    assert all(len(m) == 1 and m[0]["pid"] == pid for m in marks)
    start, end = [m[0]["ts"] for m in marks]
    assert start < end
    states = [e for e in events if e["pid"] == pid and e["name"] == "SchedulerStateMachine"]
    frame_keys = set()
    for event in events:
        if event["pid"] == pid and event["name"] == "AnimationFrame" and event["ph"] == "b":
            identity = event["args"]["animation_frame_timing_info"]["begin_frame_id"]
            frame_keys.add((identity["source_id"], identity["sequence_number"]))
    assert frame_keys
    frame_sequences = {key[1] for key in frame_keys}

    rows, missing, seen = [], [], set()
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
            missing.append(dict(sequence=seq, timestamp=begin["ts"], reason="No exact terminal state"))
            continue
        assert len(terminal) == 1
        state = terminal[0]["args"]["cc_scheduler_state"]
        args = state["begin_impl_frame_args"]["last_args"]
        key = (args["source_id"], seq)
        assert key not in seen
        seen.add(key)
        if seq not in frame_sequences:
            missing.append(dict(sequence=seq, timestamp=begin["ts"], reason="No full-width source identity in AnimationFrame"))
            continue
        assert key in frame_keys, "Full-width AnimationFrame source identity mismatch"

        assert args["frame_time_us"] == begin["args"]["args"]["frame_time_us"]
        deadlines = [e for e in events if e["pid"] == pid and e["tid"] == begin["tid"]
                     and e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline"
                     and terminal[0]["ts"]+terminal[0]["dur"] <= e["ts"] < begin["ts"]+begin["dur"]]
        assert len(deadlines) == 1
        rows.append(dict(source=key[0], sequence=seq, timestamp=begin["ts"],
                         stateTimestamp=terminal[0]["ts"],
                         major=state["state_machine"]["major_state"],
                         minor=state["state_machine"]["minor_state"],
                         initialDeadline=deadlines[0]["args"]["deadline mode"]))
    assert rows
    return dict(rows=rows, missingStates=missing, frames=len(rows),
                undrawnActiveTree=sum(r["minor"]["active_tree_needs_first_draw"] for r in rows),
                fastMainThread=sum(r["minor"]["critical_begin_main_frame_to_activate_is_fast"] for r in rows),
                initialDeadlineModes=dict(collections.Counter(r["initialDeadline"] for r in rows)),
                windowMs=(end-start)/1000)


raw = read(folder/"result.json")
browser = read(folder/"complete-frame-analysis-drain-v2.json")
trace = read(folder/"complete-frame-trace.json")
result = analyze(browser, trace)
controls = []
for name in ["duplicate-state", "duplicate-deadline", "foreign-source", "frame-time", "reverse-window"]:
    b, t = copy.deepcopy(browser), copy.deepcopy(trace)
    target = result["rows"][0]["stateTimestamp"]
    event = next(e for e in t["traceEvents"] if e["name"] == "SchedulerStateMachine" and e["ts"] == target)
    if name == "duplicate-state":
        t["traceEvents"].append(copy.deepcopy(event))
    elif name == "duplicate-deadline":
        deadline = next(e for e in t["traceEvents"]
                        if e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline" and e["ts"] >= target)
        t["traceEvents"].append(copy.deepcopy(deadline))
    elif name == "foreign-source":
        event["args"]["cc_scheduler_state"]["begin_impl_frame_args"]["last_args"]["source_id"] = -1
    elif name == "frame-time":
        event["args"]["cc_scheduler_state"]["begin_impl_frame_args"]["last_args"]["frame_time_us"] += 1
    else:
        next(e for e in t["traceEvents"] if e["name"] == "n08-complete-frame-end")["ts"] = 0
    try:
        analyze(b, t)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
draws = raw["draws"]["frames"]
gaps = [dict(fromDraw=a["drawId"], toDraw=b["drawId"], ms=b["drawStartMs"]-a["drawStartMs"])
        for a, b in zip(draws, draws[1:])]
before, after = raw["transitionBeforePause"], raw["transitionAfterPause"]
assert before["phase"] == "SETTLED" and not before["pending"]
assert after["phase"] == "IDLE" and not after["pending"]
assert before["holds"] > 0 and before["releases"] > 0
paths = [Path(__file__).resolve(), root/"scripts/engine-product/analyze-lifecycle-transition-window.py", folder/"result.json", folder/"complete-frame-trace.json",
         folder/"main-frame-gpu-analysis-drain-v2.json", folder/"complete-frame-analysis-drain-v2.json",
         root/"docs/development/contracts/N08-LIFECYCLE-PRESENTATION-TRANSITION.json"]
record = dict(identity="n08-lifecycle-transition-analysis/2",
              status="CANDIDATE_WARM_WINDOW_MEASURED",
              sourceIdentityRule="Full-width AnimationFrame (source_id,sequence_number), same renderer PID, compositor TID and exact BeginImplFrame containing terminal state with equal frame_time_us; shortened source_id in BeginImplFrame is not a join key", qualification="NOT_RUN", productionAdopted=False,
              **result, transitionBeforePause=before, transitionAfterPause=after,
              pairedMetrics=browser["pairedMetrics"], joinedFrames=browser["joinedFrames"],
              beginFrameAdvances=browser["beginFrameAdvances"],
              missingFeedback=browser["missingFeedback"], unassociatedGpuFrames=browser["unassociatedGpuFrames"],
              wholeWindow=raw["measurement"], first64DrawGaps=gaps[:64],
              allDrawGapsMs=stats(g["ms"] for g in gaps),
              negativeControls=controls, browserReuse=browser_reuse,
              limitations=["Warm trace is not complete-window input latency or physical scanout.",
                           "Startup transition counters do not directly timestamp the quiet interval.",
                           "All first-picture and subsequent callback gaps remain in the original raw window."],
              hashes={str(p): sha(p) for p in paths})
with (folder/"lifecycle-transition-analysis.json").open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
print(json.dumps({k: record[k] for k in ["status", "frames", "undrawnActiveTree", "initialDeadlineModes",
                                       "pairedMetrics", "beginFrameAdvances", "transitionBeforePause",
                                       "transitionAfterPause", "allDrawGapsMs", "negativeControls"]}))
