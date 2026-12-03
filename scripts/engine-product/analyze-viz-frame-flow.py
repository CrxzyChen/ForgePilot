"""Join Chromium frame identities, retaining forked reports and trace boundaries."""
from pathlib import Path
import collections
import copy
import hashlib
import json
import math
import statistics
import sys

read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values), minimum=values[0],
                p95=values[math.ceil(.95 * len(values)) - 1], maximum=values[-1]) if values else dict(samples=0)


def union_ms(events, start, end):
    intervals = sorted((max(start, e["ts"]), min(end, e["ts"] + e["dur"]))
                       for e in events if e["ts"] < end and start < e["ts"] + e["dur"])
    total, previous = 0, start
    for lo, hi in intervals:
        total += max(0, hi - max(lo, previous))
        previous = max(previous, hi)
    return total / 1000


def analyze(browser, trace):
    pid = browser["clock"]["renderer"]["pid"]
    tid = browser["clock"]["renderer"]["tid"]
    events = trace["traceEvents"]
    # Async track IDs are reused. Pair in stream order inside each reporter;
    # grouping all spans by id2 alone would mix many unrelated frames.
    active, reports, unmatched = {}, [], []
    for event in events:
        if event["pid"] != pid or event["ph"] not in ["b", "e"]:
            continue
        key = (event["tid"], tuple(event.get("id2", {}).items()))
        if event["name"] == "PipelineReporter" and event["ph"] == "b":
            assert key not in active
            active[key] = dict(begin=event, children=[])
        elif key in active:
            if event["name"] == "PipelineReporter":
                report = active.pop(key)
                report["end"] = event
                assert report["begin"]["ts"] <= event["ts"]
                reports.append(report)
            else:
                active[key]["children"].append(event)
        elif event["name"] == "PipelineReporter":
            unmatched.append(dict(phase=event["ph"], ts=event["ts"]))
    unmatched.extend(dict(phase="begin", ts=r["begin"]["ts"]) for r in active.values())
    normal, forks = {}, {}
    for report in reports:
        meta = report["begin"]["args"]["frame_reporter"]
        key = (meta["frame_source"], meta["frame_sequence"])
        target = forks if meta.get("frame_type") == "FORKED" else normal
        assert key not in target
        target[key] = report
    main = [e for e in events if (e["pid"], e["tid"]) == (pid, tid)]
    beginnings = {e["args"]["id"]: e for e in main if e["name"] == "AnimationFrame" and e["ph"] == "b"}
    feedback = {e["args"]["id"]: e for e in main if e["name"] == "AnimationFrame::Presentation"}
    frames = {r["id"]: r for r in browser["browserFrames"]}
    steps = [e for e in events if e["ph"] == "X" and "chrome_graphics_pipeline" in e.get("args", {})]
    displays, surfaces = {}, {}
    for event in steps:
        data = event["args"]["chrome_graphics_pipeline"]
        if "display_trace_id" in data:
            key, target = data["display_trace_id"], displays
        else:
            key, target = data["surface_frame_trace_id"], surfaces
        assert isinstance(key, int) and key > 2**53, "IDs must retain integer precision"
        stage = data["step"]
        assert stage not in target.setdefault(key, {})
        target[key][stage] = event
    report_names = [
        "SendBeginMainFrameToCommit", "Commit", "EndCommitToActivation", "Activation",
        "EndActivateToSubmitCompositorFrame", "SubmitToReceiveCompositorFrame",
        "ReceiveCompositorFrameToStartDraw", "StartDrawToSwapStart", "Swap",
        "SwapEndToPresentationCompositorFrame",
    ]
    display_names = [
        "STEP_DRAW_AND_SWAP", "STEP_SURFACE_AGGREGATION", "STEP_SEND_BUFFER_SWAP",
        "STEP_BUFFER_SWAP_POST_SUBMIT", "STEP_FINISH_BUFFER_SWAP", "STEP_SWAP_BUFFERS_ACK",
    ]
    surface_names = [
        "STEP_ISSUE_BEGIN_FRAME", "STEP_RECEIVE_BEGIN_FRAME", "STEP_GENERATE_COMPOSITOR_FRAME",
        "STEP_SUBMIT_COMPOSITOR_FRAME", "STEP_RECEIVE_COMPOSITOR_FRAME",
    ]
    joined, missing = [], []
    for gpu in browser["joined"]:
        frame = frames[gpu["browserFrame"]]
        first = beginnings[frame["id"]]["args"]["animation_frame_timing_info"]["begin_frame_id"]
        last = feedback[frame["id"]]["args"]["begin_frame_id"]
        key = (first["source_id"], first["sequence_number"])
        if key not in normal:
            missing.append(dict(gpu=gpu["id"], browserFrame=frame["id"], reason="Missing exact main reporter"))
            continue
        report = normal[key]
        meta = report["begin"]["args"]["frame_reporter"]
        assert meta["state"] == "STATE_PRESENTED_ALL"
        assert report["end"]["ts"] == frame["present"]
        spans, pending = {}, {}
        for event in report["children"]:
            name = event["name"]
            if event["ph"] == "b":
                assert name not in pending
                pending[name] = event
            else:
                assert name in pending and name not in spans
                begin = pending.pop(name)
                assert begin["ts"] <= event["ts"]
                spans[name] = (begin["ts"], event["ts"])
        assert not pending and all(n in spans for n in report_names)
        chain = [spans[n] for n in report_names]
        assert all(a[1] == b[0] for a, b in zip(chain, chain[1:]))
        assert spans["Commit"][0] >= frame["renderEnd"] and chain[-1][1] == frame["present"]
        parts = dict(renderEndToCommitMs=(spans["Commit"][0]-frame["renderEnd"])/1000)
        parts.update({name + "Ms": (spans[name][1]-spans[name][0])/1000 for name in report_names[1:]})
        total = (frame["present"]-frame["renderEnd"])/1000
        assert abs(sum(parts.values()) - total) < 1e-9
        display = displays.get(meta["display_trace_id"])
        if display is None or not all(n in display for n in display_names):
            missing.append(dict(gpu=gpu["id"], browserFrame=frame["id"], reason="Missing display steps"))
            continue
        aggregation = display["STEP_SURFACE_AGGREGATION"]["args"]["chrome_graphics_pipeline"]
        # The main report's initial surface trace ID names its originating
        # BeginFrame. Its eventual display can aggregate a later surface.
        candidates = [ident for ident in aggregation["aggregated_surface_frame_trace_ids"]
                      if ident in surfaces and "STEP_RECEIVE_BEGIN_FRAME" in surfaces[ident]
                      and surfaces[ident]["STEP_RECEIVE_BEGIN_FRAME"]["pid"] == pid]
        assert len(candidates) == 1
        actual_surface = candidates[0]
        surface = surfaces[actual_surface]
        assert all(n in surface for n in surface_names)
        assert surface["STEP_RECEIVE_BEGIN_FRAME"]["args"]["chrome_graphics_pipeline"]["frame_sequence"] == last["sequence_number"]
        origin = surfaces.get(meta["surface_frame_trace_id"])
        assert origin is not None and origin["STEP_RECEIVE_BEGIN_FRAME"]["pid"] == pid
        assert origin["STEP_RECEIVE_BEGIN_FRAME"]["args"]["chrome_graphics_pipeline"]["frame_sequence"] == first["sequence_number"]
        assert all(a["ts"] <= b["ts"] for a, b in zip(
            [surface[n] for n in surface_names], [surface[n] for n in surface_names][1:]))
        assert all(a["ts"] <= b["ts"] for a, b in zip(
            [display[n] for n in display_names], [display[n] for n in display_names][1:]))
        assert surface["STEP_RECEIVE_COMPOSITOR_FRAME"]["ts"] <= display["STEP_SURFACE_AGGREGATION"]["ts"]
        assert display["STEP_SWAP_BUFFERS_ACK"]["ts"] <= frame["present"]
        compositor_tid = origin["STEP_RECEIVE_BEGIN_FRAME"]["tid"]
        schedulers = [e for e in events if e["pid"] == pid and e["tid"] == compositor_tid
                      and e["name"] == "Scheduler::BeginImplFrame"
                      and e["args"]["args"]["sequence_number"] == first["sequence_number"]]
        assert len(schedulers) == 1
        scheduler = schedulers[0]
        assert scheduler["args"]["args"]["frame_time_us"] == report["begin"]["ts"]
        # Deadline events are associated by nesting inside this exact
        # BeginImplFrame span, never by selecting a nearest timestamp.
        deadlines = [e for e in events if e["pid"] == pid and e["tid"] == compositor_tid
                     and e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline"
                     and scheduler["ts"] <= e["ts"] < scheduler["ts"]+scheduler["dur"]]
        assert len(deadlines) == 1
        gc = [e for e in main if e["ph"] == "X" and e["name"] in ["MinorGC", "MajorGC"]]
        tasks = [e for e in main if e["ph"] == "X"]
        wait_lo, wait_hi = spans["EndActivateToSubmitCompositorFrame"]
        fork = forks.get(key)
        assert fork and fork["begin"]["args"]["frame_reporter"]["state"] == "STATE_PRESENTED_PARTIAL"
        joined.append(dict(
            gpu=gpu["id"], tick=gpu["tick"], browserFrame=frame["id"],
            beginFrame=first, feedbackFrame=last, layerTreeHostId=meta["layer_tree_host_id"],
            originatingSurfaceId=str(meta["surface_frame_trace_id"]),
            aggregatedSurfaceId=str(actual_surface), displayId=str(meta["display_trace_id"]),
            fullReporter=dict(begin=report["begin"]["ts"], end=report["end"]["ts"], stages=spans),
            forkedReporter=dict(begin=fork["begin"]["ts"], end=fork["end"]["ts"],
                                metadata=fork["begin"]["args"]["frame_reporter"]),
            displayStages={n: dict(start=display[n]["ts"], duration=display[n]["dur"]) for n in display_names},
            surfaceStages={n: dict(start=surface[n]["ts"], duration=surface[n]["dur"]) for n in surface_names},
            renderEndToFeedbackMs=total, parts=parts,
            mainThreadGcOverlapDuringActivationWaitMs=union_ms(gc, wait_lo, wait_hi),
            tracedMainThreadOverlapDuringActivationWaitMs=union_ms(tasks, wait_lo, wait_hi),
            mainThreadMissedLastDeadline=scheduler["args"]["main_thread_missed_last_deadline"],
            deadlineMode=deadlines[0]["args"]["deadline mode"],
        ))
    assert joined
    parts_summary = {name: stats(r["parts"][name] for r in joined) for name in joined[0]["parts"]}
    total = sum(r["renderEndToFeedbackMs"] for r in joined)
    return dict(
        joined=joined, joinedFrames=len(joined), missing=missing, unmatchedReports=unmatched,
        mainReports=len(normal), forkedReports=len(forks),
        parts=parts_summary, partsShare={name: sum(r["parts"][name] for r in joined)/total for name in parts_summary},
        renderEndToFeedbackMs=stats(r["renderEndToFeedbackMs"] for r in joined),
        deadlineModes=dict(collections.Counter(r["deadlineMode"] for r in joined)),
        missedLastDeadline=sum(r["mainThreadMissedLastDeadline"] for r in joined),
        originatingVsAggregatedSurfaceDiffer=sum(r["originatingSurfaceId"] != r["aggregatedSurfaceId"] for r in joined),
        gcOverlapDuringActivationWaitMs=stats(r["mainThreadGcOverlapDuringActivationWaitMs"] for r in joined),
        tracedMainOverlapDuringActivationWaitMs=stats(r["tracedMainThreadOverlapDuringActivationWaitMs"] for r in joined),
    )


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve().parent
    browser = read(folder / "complete-frame-analysis.json")
    trace = read(folder / "complete-frame-trace.json")
    result = analyze(browser, trace)
    controls = []
    first = result["joined"][0]
    for name in ["rounded-id", "wrong-aggregation", "wrong-begin-sequence", "reversed-swap",
                 "duplicate-step", "wrong-presentation", "wrong-reporter-source"]:
        modified = copy.deepcopy(trace)
        events = modified["traceEvents"]
        display = int(first["displayId"])
        seq = first["beginFrame"]["sequence_number"]
        main_report = next(e for e in events if e["name"] == "PipelineReporter" and e["ph"] == "b"
                           and e["args"]["frame_reporter"]["frame_sequence"] == seq
                           and not e["args"]["frame_reporter"].get("frame_type"))
        aggregation = next(e for e in events if e["name"] == "Graphics.Pipeline" and e["ph"] == "X"
                           and e["args"]["chrome_graphics_pipeline"].get("display_trace_id") == display
                           and e["args"]["chrome_graphics_pipeline"]["step"] == "STEP_SURFACE_AGGREGATION")
        if name == "rounded-id":
            main_report["args"]["frame_reporter"]["display_trace_id"] = float(display)
        elif name == "wrong-aggregation":
            aggregation["args"]["chrome_graphics_pipeline"]["aggregated_surface_frame_trace_ids"] = [-1]
        elif name == "wrong-begin-sequence":
            next(e for e in events if e["name"] == "AnimationFrame" and e["ph"] == "b"
                 and e["args"]["id"] == first["browserFrame"])["args"]["animation_frame_timing_info"]["begin_frame_id"]["sequence_number"] = -1
        elif name == "reversed-swap":
            next(e for e in events if e["name"] == "Graphics.Pipeline" and e["ph"] == "X"
                 and e["args"]["chrome_graphics_pipeline"].get("display_trace_id") == display
                 and e["args"]["chrome_graphics_pipeline"]["step"] == "STEP_FINISH_BUFFER_SWAP")["ts"] = 0
        elif name == "duplicate-step":
            events.append(copy.deepcopy(aggregation))
        elif name == "wrong-presentation":
            next(e for e in events if e["name"] == "AnimationFrame::Presentation"
                 and e["args"]["id"] == first["browserFrame"])["args"]["begin_frame_id"]["sequence_number"] = -1
        elif name == "wrong-reporter-source":
            main_report["args"]["frame_reporter"]["frame_source"] = -1
        try:
            altered = analyze(browser, modified)
        except AssertionError:
            controls.append(dict(name=name, outcome="REJECTED"))
        else:
            assert altered["joinedFrames"] == result["joinedFrames"]-1 and len(altered["missing"]) == 1, name
            controls.append(dict(name=name, outcome="RETAINED_AS_MISSING"))
    record = dict(
        identity="n08-viz-frame-flow/1", status="IDENTITY_JOINED_COMPOSITOR_WAIT_SEPARATED",
        qualification="NOT_RUN", **result, negativeControls=controls,
        limitations=[
            "32 diagnostic GPU frames; first is a boundary. Not sustained or ordinary input qualification.",
            "Originating BeginFrame surface ID is not silently equated with the later aggregated surface ID.",
            "Forked partial reports are retained; complete main reports are joined by exact source and sequence.",
            "Main-thread overlap during compositor waiting is descriptive, not proof that the main thread caused the wait.",
            "The missed-deadline state does not prove slow CPU/GC. Multiple scheduler conditions select IMMEDIATE.",
            "Browser feedback is not physical scanout or proof that a particular game Tick was visible.",
        ],
        hashes={str(p): sha(p) for p in [Path(__file__).resolve(), folder/"complete-frame-analysis.json",
                                       folder/"complete-frame-trace.json",
                                       Path("docs/development/contracts/N08-VIZ-FRAME-WINDOW.json").resolve()]},
    )
    with (folder / "viz-frame-flow.json").open("x", encoding="utf-8") as stream:
        json.dump(record, stream, indent=2)
        stream.write("\n")
    print(json.dumps({k: v for k, v in record.items() if k not in ["joined", "hashes"]}))
