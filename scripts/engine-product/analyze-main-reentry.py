"""Exact scheduler/main-frame joins and disjoint wall occupancy, not CPU causality."""
import collections
import ast
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys


def union(points):
    out = []
    for lo, hi in sorted(points, key=lambda p: (p[0], p[1])):
        if hi <= lo:
            continue
        if out and lo <= out[-1][1]:
            out[-1][1] = max(hi, out[-1][1])
        else:
            out.append([lo, hi])
    return out


def length(points):
    return sum(hi-lo for lo, hi in union(points))


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values),
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1]) if values else dict(samples=0)


def partition(lo, hi, events):
    assert hi >= lo
    groups = collections.defaultdict(list)
    for e in events:
        a, b = max(lo, e["ts"]), min(hi, e["ts"]+e["dur"])
        if a >= b:
            continue
        name = e["name"]
        if name in ("MinorGC", "MajorGC") or name.startswith("V8.GC"):
            group = "gc"
        elif name == "SerializedScriptValueFactory::deserialize":
            group = "deserialize"
        elif name in ("Layout", "Paint", "PrePaint", "UpdateLayoutTree", "Layerize"):
            group = "layoutPaint"
        elif name in ("FunctionCall", "RunMicrotasks", "EvaluateScript"):
            group = "scriptEnclosure"
        elif name in ("ThreadControllerImpl::RunTask", "Receive mojo message", "Receive mojo reply"):
            group = "taskEnclosure"
        else:
            group = "otherObserved"
        groups[group].append((a, b))
    result, covered = {}, []
    for group in ["gc", "deserialize", "layoutPaint", "scriptEnclosure", "otherObserved", "taskEnclosure"]:
        merged = union(covered+groups[group])
        result[group] = (length(merged)-length(covered))/1000
        covered = merged
    result["unobserved"] = (hi-lo-length(covered))/1000
    assert all(v >= -1e-9 for v in result.values())
    assert abs(sum(result.values())-(hi-lo)/1000) < 1e-6
    return result


def analyze(trace, analysis, pid, tid):
    all_events = trace["traceEvents"]
    main = [e for e in all_events if (e["pid"], e["tid"]) == (pid, tid)
            and e["ph"] == "X" and e.get("dur", 0) > 0]
    keys = {tuple(e["args"]["animation_frame_timing_info"]["begin_frame_id"][k]
                  for k in ("source_id", "sequence_number"))
            for e in all_events if e["pid"] == pid and e["name"] == "AnimationFrame" and e["ph"] == "b"}
    rows = []
    for state in analysis["rows"]:
        seq = state["sequence"]
        assert (state["source"], seq) in keys
        sends = [e for e in all_events if e["pid"] == pid and e["ph"] == "X"
                 and e["name"] == "ProxyImpl::ScheduledActionSendBeginMainFrame"
                 and e.get("args", {}).get("begin_frame_id") == seq]
        begins = [e for e in all_events if e["pid"] == pid and e["ph"] == "X"
                  and e["name"] == "Scheduler::BeginImplFrame" and e["ts"] == state["timestamp"]]
        assert len(begins) == 1
        begin = begins[0]
        assert begin["args"]["args"]["sequence_number"] == seq
        assert len(sends) <= 1
        frames = [e for e in main if e["name"] == "ProxyMain::BeginMainFrame"
                  and e.get("args", {}).get("begin_frame_id") == seq]
        assert len(frames) <= 1
        row = dict(sequence=seq, source=state["source"], begin=begin["ts"],
                   undrawn=state["minor"]["active_tree_needs_first_draw"],
                   initialDeadlineMode=state["initialDeadline"],
                   deadline=begin["args"]["args"]["deadline_us"])
        if not sends or not frames:
            row["association"] = "MISSING_SEND_OR_MAIN"
            rows.append(row)
            continue
        send, frame = sends[0], frames[0]
        assert send["tid"] == begin["tid"] and send["ts"] <= frame["ts"]
        frame_id = frame["args"]["main_frame_pipeline"]["main_frame_id"]
        commits = [e for e in main if e["name"] == "ProxyMain::BeginMainFrame::commit"
                   and e.get("args", {}).get("main_frame_pipeline", {}).get("main_frame_id") == frame_id]
        assert len(commits) <= 1
        if commits:
            assert frame["ts"] <= commits[0]["ts"] <= frame["ts"]+frame["dur"]
        row.update(association="EXACT_PID_SOURCE_SEQUENCE_PIPELINE", send=send["ts"],
                   mainStart=frame["ts"], mainEnd=frame["ts"]+frame["dur"],
                   mainFrameId=frame_id, commit=commits[0]["ts"] if commits else None,
                   queueMs=(frame["ts"]-send["ts"])/1000, executeMs=frame["dur"]/1000,
                   commitRelativeDeadlineMs=(commits[0]["ts"]-row["deadline"])/1000 if commits else None,
                   queuePartitionMs=partition(send["ts"], frame["ts"], main),
                   executePartitionMs=partition(frame["ts"], frame["ts"]+frame["dur"], main))
        row["queuedEnclosures"] = [dict(name=e["name"], start=e["ts"], duration=e["dur"],
                                       overlapMs=(min(frame["ts"], e["ts"]+e["dur"])-max(send["ts"], e["ts"]))/1000,
                                       location=e.get("args", {}).get("data"))
                                  for e in main if e["name"] in ("TimerFire", "FunctionCall", "MinorGC", "MajorGC")
                                  and e["ts"] < frame["ts"] and e["ts"]+e["dur"] > send["ts"]]
        rows.append(row)
    transitions = []
    for i in range(1, len(rows)):
        if rows[i]["undrawn"] != rows[i-1]["undrawn"]:
            transitions.append(dict(sequence=rows[i]["sequence"], toUndrawn=rows[i]["undrawn"],
                                    context=rows[max(0, i-3):min(len(rows), i+2)]))
    return dict(rows=rows, transitions=transitions,
                summary={k:stats(r[k] for r in rows if k in r) for k in ("queueMs", "executeMs")},
                deserializeEvents=sum(e["name"] == "SerializedScriptValueFactory::deserialize" for e in main))


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    read = lambda p: json.loads(p.read_text(encoding="utf-8-sig"))
    trace_path, analysis_path = folder/"complete-frame-trace.json", folder/"lifecycle-transition-analysis.json"
    browser_path = folder/"complete-frame-analysis-drain-v2.json"
    trace = read(trace_path)
    derived_paths = []
    if browser_path.exists() and analysis_path.exists():
        browser = read(browser_path)
        renderer = browser["clock"]["renderer"]
        analysis = read(analysis_path)
        derived_paths += [analysis_path, browser_path]
    else:
        # Reuse only the pure, source-bound scheduler analyzer, not its old
        # candidate-specific capture/GPU/lifecycle acceptance wrapper.
        helper = Path("scripts/engine-product/analyze-lifecycle-transition-v2.py").resolve()
        tree = ast.parse(helper.read_text(encoding="utf-8"))
        function = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "analyze")
        namespace = dict(collections=collections)
        exec(compile(ast.Module(body=[function], type_ignores=[]), str(helper), "exec"), namespace)
        marks = [e for e in trace["traceEvents"] if e["name"] == "n08-complete-frame-start"]
        assert len(marks) == 1
        renderer = dict(pid=marks[0]["pid"], tid=marks[0]["tid"])
        analysis = namespace["analyze"](dict(clock=dict(renderer=renderer)), trace)
        derived_paths += [helper]
    # Validate identity guards and interval union with actual negative controls.
    result = analyze(trace, analysis, renderer["pid"], renderer["tid"])
    controls = []
    bad = json.loads(json.dumps(analysis))
    bad["rows"][0]["source"] += 1
    try:
        analyze(trace, bad, renderer["pid"], renderer["tid"])
    except AssertionError:
        controls.append("foreign-full-width-source-rejected")
    else:
        raise AssertionError("Foreign source accepted")
    test = partition(0, 1000, [dict(name="MinorGC", ts=100, dur=400),
                               dict(name="V8.GC_SCAVENGER", ts=150, dur=200),
                               dict(name="FunctionCall", ts=0, dur=1000)])
    assert test["gc"] == .4 and test["scriptEnclosure"] == .6
    controls.append("nested-gc-not-double-counted")
    assert partition(0, 10, [])["unobserved"] == .01
    controls.append("absent-events-remain-unobserved")
    marks = [[e for e in trace["traceEvents"] if e["name"] == name] for name in
             ["n08-complete-frame-start", "n08-complete-frame-end"]]
    assert all(len(m) == 1 and (m[0]["pid"], m[0]["tid"]) == (renderer["pid"], renderer["tid"]) for m in marks)
    lo, hi = [m[0]["ts"] for m in marks]
    main = [e for e in trace["traceEvents"] if (e["pid"], e["tid"]) == (renderer["pid"], renderer["tid"])
            and e["ph"] == "X" and e.get("dur", 0) > 0]
    result["window"] = dict(milliseconds=(hi-lo)/1000, exclusiveMs=partition(lo, hi, main),
                            schedulerFrames=analysis["frames"], missingStates=analysis["missingStates"],
                            initialDeadlineModes=analysis["initialDeadlineModes"])
    result["categoryEnclosures"] = {}
    for name in ["TimerFire", "FireAnimationFrame", "MessagePort::Accept", "ProxyMain::BeginMainFrame"]:
        intervals = union((max(lo, e["ts"]), min(hi, e["ts"]+e["dur"])) for e in main if e["name"] == name)
        parts = collections.Counter()
        for a, b in intervals:
            parts.update(partition(a, b, main))
        result["categoryEnclosures"][name] = dict(milliseconds=length(intervals)/1000, exclusiveMs=dict(parts))
    paths = [trace_path, *derived_paths, Path(__file__).resolve()]
    result.update(identity="n08-main-reentry/1", status="DIAGNOSTIC_NOT_QUALIFIED",
                  negativeControls=controls, renderer=renderer, productionChanged=False,
                  limitations=["Task/script enclosures are not self CPU time.",
                               "Missing deserialize event is not measured zero deserialization.",
                               "Deadline crossing and GC overlap do not establish a counterfactual without GC.",
                               "Instrumented trace explains transitions, not ordinary performance qualification."],
                  hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
    output = folder/"main-reentry-analysis-v2.json"
    with output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2)
    print(json.dumps(dict(path=str(output), transitions=[(r["sequence"], r["toUndrawn"]) for r in result["transitions"]],
                          summary=result["summary"], negativeControls=controls)))
