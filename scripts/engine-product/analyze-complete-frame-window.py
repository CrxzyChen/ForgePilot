"""Separate same-frame GPU, CPU callback and browser feedback without inferring scanout."""
from pathlib import Path
import collections
import copy
import hashlib
import importlib.util
import json
import math
import statistics
import sys

read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
module_path = Path("scripts/engine-product/analyze-main-frame-gpu.py").resolve()
spec = importlib.util.spec_from_file_location("main_frame_gpu", module_path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values), p50=statistics.median(values),
                p95=values[math.ceil(.95 * len(values)) - 1], maximum=values[-1]) if values else dict(samples=0)


def analyze(raw, probe, seal, trace):
    gpu = module.analyze(raw, probe)
    assert raw["completeFrameStart"]["frames"] >= 600
    assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"]
    assert not raw["rendererHardware"]["attributes"]["desynchronized"]
    assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and 0 < seal["bytes"] <= 33554432
    marks = sorted([e for e in trace["traceEvents"] if e.get("name", "").startswith("n08-complete-frame-")],
                   key=lambda e: e["ts"])
    assert len(marks) == len(probe["marks"]) == 2
    assert [m["name"] for m in marks] == ["n08-complete-frame-start", "n08-complete-frame-end"]
    owner = (marks[0]["pid"], marks[0]["tid"])
    offsets = []
    for event, mark in zip(marks, probe["marks"]):
        assert (event["pid"], event["tid"]) == owner and event["cat"] == "blink.user_timing" and event["ph"] == "I"
        assert event["name"] == mark["name"] and abs(event["args"]["data"]["startTime"] - mark["at"]) < 1e-5
        assert json.loads(event["args"]["data"]["detail"]) == dict(frames=mark["frames"])
        offsets.append(event["ts"] - mark["at"] * 1000)
    assert [m["frames"] for m in probe["marks"]] == [0, 128]
    assert max(offsets) - min(offsets) <= 2
    offset = statistics.mean(offsets)
    lo, hi = marks[0]["ts"], marks[1]["ts"]
    assert lo < hi
    events = [e for e in trace["traceEvents"] if (e.get("pid"), e.get("tid")) == owner]
    assert [e["args"]["name"] for e in events if e.get("name") == "thread_name"] == ["CrRendererMain"]
    spans = {}
    unmatched = []
    for name in ["AnimationFrame", "AnimationFrame::Render"]:
        stack = []
        rows = []
        for event in sorted([e for e in events if e["name"] == name and e["ph"] in ["b", "e"]], key=lambda e: e["ts"]):
            if event["ph"] == "b":
                assert not stack, (name, "overlapping spans")
                stack.append(event)
            elif not stack:
                unmatched.append(dict(name=name, phase="end", ts=event["ts"]))
            else:
                start = stack.pop()
                assert start["id2"] == event["id2"] and start["ts"] <= event["ts"]
                rows.append(dict(begin=start, end=event))
        unmatched.extend(dict(name=name, phase="begin", ts=e["ts"]) for e in stack)
        spans[name] = rows
    ids = [r["begin"]["args"]["id"] for r in spans["AnimationFrame"]]
    assert len(set(ids)) == len(ids)
    feedback = {}
    for event in events:
        if event["name"] == "AnimationFrame::Presentation":
            ident = event["args"]["id"]
            assert ident not in feedback
            feedback[ident] = event
    browser = []
    missing = []
    boundary = []
    for frame in spans["AnimationFrame"]:
        start, end = frame["begin"], frame["end"]
        ident = start["args"]["id"]
        present = feedback.get(ident)
        if present is None:
            missing.append(dict(id=ident, begin=start["ts"], end=end["ts"]))
            continue
        assert start["id2"] == present["id2"]
        first_id = start["args"]["animation_frame_timing_info"]["begin_frame_id"]
        last_id = present["args"]["begin_frame_id"]
        assert first_id["source_id"] == last_id["source_id"]
        assert last_id["sequence_number"] >= first_id["sequence_number"]
        assert start["ts"] <= end["ts"] <= present["ts"]
        render = [r for r in spans["AnimationFrame::Render"]
                  if start["ts"] <= r["begin"]["ts"] <= r["end"]["ts"] <= end["ts"]]
        assert len(render) == 1
        rstart, rend = render[0]["begin"]["ts"], render[0]["end"]["ts"]
        if start["ts"] < lo or present["ts"] > hi:
            boundary.append(dict(id=ident, begin=start["ts"], present=present["ts"]))
            continue
        browser.append(dict(id=ident, begin=start["ts"], end=end["ts"], renderBegin=rstart, renderEnd=rend,
                            present=present["ts"], preRenderMs=(rstart-start["ts"])/1000,
                            renderMs=(rend-rstart)/1000, renderEndToFeedbackMs=(present["ts"]-rend)/1000,
                            beginToFeedbackMs=(present["ts"]-start["ts"])/1000,
                            beginFrameAdvance=last_id["sequence_number"]-first_id["sequence_number"]))
    assert browser
    assert all(a["present"] <= b["present"] for a, b in zip(browser, browser[1:]))
    joined = []
    unassociated = []
    used = set()
    draw_by_id = {row["drawId"]: row for row in raw["draws"]["frames"]}
    for measured, row in zip(gpu["rows"], probe["rows"]):
        start = row["stages"][0]["beginMs"] * 1000 + offset
        end = row["stages"][-1]["endMs"] * 1000 + offset
        matches = [r for r in browser if r["renderBegin"] <= start <= end <= r["renderEnd"]]
        assert len(matches) <= 1
        if not matches:
            unassociated.append(dict(id=row["id"], tick=row["tick"], begin=start, end=end,
                                     reason="No fully contained render with in-window presentation feedback."))
            continue
        frame = matches[0]
        assert frame["id"] not in used, "More than one observed main draw in a browser render"
        used.add(frame["id"])
        draw = draw_by_id[measured["drawId"]]
        joined.append(dict(**measured, browserFrame=frame["id"],
                           callbackMs=draw["drawEndMs"]-draw["drawStartMs"],
                           browserRenderMs=frame["renderMs"], browserPipelineMs=frame["beginToFeedbackMs"],
                           browserAfterRenderMs=frame["renderEndToFeedbackMs"],
                           submissionStartToFeedbackMs=(frame["present"]-start)/1000))
    assert joined
    metrics = {key: stats(r[key] for r in joined) for key in [
        "callbackMs", "totalGpuMs", "cpuSubmissionSpanMs", "observedFenceReadyMs", "browserRenderMs",
        "browserPipelineMs", "browserAfterRenderMs", "submissionStartToFeedbackMs"]}
    return dict(
        gpu=gpu, clock=dict(renderer=dict(pid=owner[0], tid=owner[1]), offsetsUs=offsets, offsetUs=offset),
        windowMs=(hi-lo)/1000, joined=joined, joinedFrames=len(joined), unassociatedGpuFrames=unassociated,
        browserFrames=browser, browserSummary={key: stats(r[key] for r in browser) for key in [
            "preRenderMs", "renderMs", "renderEndToFeedbackMs", "beginToFeedbackMs"]},
        feedbackCadenceMs=stats((b["present"]-a["present"])/1000 for a, b in zip(browser, browser[1:])),
        beginFrameAdvances=dict(collections.Counter(r["beginFrameAdvance"] for r in browser)),
        pairedMetrics=metrics, observedOver16_7ms={key: sum(r[key] > 16.7 for r in joined) for key in metrics},
        missingFeedback=missing, boundaryFrames=boundary, unmatchedSpans=unmatched)


folder = Path(sys.argv[1]).resolve().parent
raw = read(folder / "result.json")
probe = read(folder / "main-frame-gpu.json")
seal = read(folder / "complete-frame-seal.json")
trace = read(folder / "complete-frame-trace.json")
result = analyze(raw, probe, seal, trace)
controls = []
for name in ["clock-start", "wrong-track", "duplicate-feedback", "reverse-feedback", "frame-regression",
             "missing-all-feedback", "not-warm", "context-flags"]:
    r, p, s, t = map(copy.deepcopy, [raw, probe, seal, trace])
    event = lambda n: next(e for e in t["traceEvents"] if e["name"] == n)
    if name == "clock-start":
        p["marks"][0]["at"] += 1
    elif name == "wrong-track":
        event("AnimationFrame::Presentation")["id2"] = dict(local="foreign")
    elif name == "duplicate-feedback":
        t["traceEvents"].append(copy.deepcopy(event("AnimationFrame::Presentation")))
    elif name == "reverse-feedback":
        event("AnimationFrame::Presentation")["ts"] = 0
    elif name == "frame-regression":
        event("AnimationFrame::Presentation")["args"]["begin_frame_id"]["sequence_number"] = -1
    elif name == "missing-all-feedback":
        t["traceEvents"] = [e for e in t["traceEvents"] if e["name"] != "AnimationFrame::Presentation"]
    elif name == "not-warm":
        r["completeFrameStart"]["frames"] = 599
    elif name == "context-flags":
        r["rendererHardware"]["attributes"]["desynchronized"] = True
    try:
        analyze(r, p, s, t)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
target = result["joined"][0]["browserFrame"]
truncated = copy.deepcopy(trace)
truncated["traceEvents"] = [e for e in truncated["traceEvents"]
                           if not (e["name"] == "AnimationFrame::Presentation" and e["args"]["id"] == target)]
missing = analyze(raw, probe, seal, truncated)
assert missing["joinedFrames"] == result["joinedFrames"] - 1
assert any(r["id"] == target for r in missing["missingFeedback"])
paths = [folder / name for name in ["result.json", "main-frame-gpu.json", "complete-frame-seal.json",
                                    "complete-frame-trace.json"]]
paths += [Path(__file__).resolve(), module_path,
          Path("docs/development/contracts/N08-COMPLETE-FRAME-WINDOW.json").resolve()]
record = dict(
    identity="n08-complete-frame-analysis/1", status="CURRENT_WARM_GPU_CPU_BROWSER_FEEDBACK_SEPARATED",
    qualification="NOT_RUN", **result, negativeControls=controls, missingFeedbackControl=True,
    limitations=[
        "128 warm instrumented GPU frames, not sustained 3600-frame or multi-profile qualification.",
        "Browser feedback is not physical scanout. Render containment does not prove that particular game Tick was visible.",
        "Browser pipeline latency, feedback cadence, GPU intervals, CPU callback and first observed fence readiness have different boundaries.",
        "GPU intervals may include command-stream idle. Do not subtract independent metrics to invent driver waiting.",
        "Missing feedback, unmatched trace boundaries and unassociated GPU frames are retained explicitly.",
    ], hashes={str(p): sha(p) for p in paths})
with (folder / "complete-frame-analysis.json").open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
print(json.dumps({key: record[key] for key in ["status", "joinedFrames", "windowMs", "pairedMetrics",
                                               "feedbackCadenceMs", "beginFrameAdvances", "observedOver16_7ms",
                                               "negativeControls"]}))
