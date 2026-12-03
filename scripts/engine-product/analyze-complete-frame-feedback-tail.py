"""Conserve same-frame time up to browser feedback; do not infer physical visibility."""
from pathlib import Path
import copy
import hashlib
import json
import math
import statistics
import sys

read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), mean=statistics.mean(values), p50=statistics.median(values),
                p95=values[math.ceil(.95*len(values))-1], maximum=values[-1], minimum=values[0])


def analyze(joined, probe):
    assert joined["status"] == "CURRENT_WARM_GPU_CPU_BROWSER_FEEDBACK_SEPARATED"
    assert len(joined["negativeControls"]) == 8 and joined["missingFeedbackControl"]
    gpu = {r["id"]: r for r in probe["rows"]}
    browser = {r["id"]: r for r in joined["browserFrames"]}
    assert len(gpu) == 128 and len(browser) == len(joined["browserFrames"])
    offset = joined["clock"]["offsetUs"]
    rows = []
    for pair in joined["joined"]:
        g, b = gpu[pair["id"]], browser[pair["browserFrame"]]
        assert g["tick"] == pair["tick"]
        begin, submitted, ready = [v*1000+offset for v in [
            g["stages"][0]["beginMs"], g["fenceAtMs"], g["readyAtMs"]]]
        assert b["renderBegin"] <= begin <= submitted and submitted <= ready
        assert g["stages"][-1]["endMs"]*1000+offset <= b["renderEnd"]
        parts = dict(browserBeginToGpuSubmissionStartMs=(begin-b["begin"])/1000,
                     submissionStartToFenceMs=(submitted-begin)/1000,
                     fenceToObservedReadyMs=(ready-submitted)/1000,
                     observedReadyToFeedbackMs=(b["present"]-ready)/1000)
        assert all(math.isfinite(v) for v in parts.values())
        assert abs(sum(parts.values())-b["beginToFeedbackMs"]) < 1e-7
        rows.append(dict(id=g["id"], tick=g["tick"], browserFrame=b["id"], present=b["present"],
                         readyBeforeFeedback=ready <= b["present"], parts=parts))
    assert rows and all(a["present"] <= b["present"] for a, b in zip(rows, rows[1:]))
    return dict(rows=rows, pairedFrames=len(rows),
                readyBeforeFeedback=sum(r["readyBeforeFeedback"] for r in rows),
                parts={k: stats(r["parts"][k] for r in rows) for k in rows[0]["parts"]},
                gameSubmissionFeedbackCadenceMs=stats((b["present"]-a["present"])/1000
                                                     for a, b in zip(rows, rows[1:])))


folder = Path(sys.argv[1]).resolve().parent
ap = folder / "complete-frame-analysis.json"
analysis = read(ap)
for path, digest in analysis["hashes"].items():
    assert sha(path) == digest, path
probe = read(folder / "main-frame-gpu.json")
result = analyze(analysis, probe)
controls = []
for name in ["wrong-tick", "missing-gpu-owner", "reverse-ready", "wrong-feedback-span"]:
    a, p = copy.deepcopy(analysis), copy.deepcopy(probe)
    target = a["joined"][0]
    g = next(r for r in p["rows"] if r["id"] == target["id"])
    if name == "wrong-tick":
        g["tick"] += 1
    elif name == "missing-gpu-owner":
        p["rows"].remove(g)
    elif name == "reverse-ready":
        g["readyAtMs"] = g["fenceAtMs"]-1
    elif name == "wrong-feedback-span":
        next(r for r in a["browserFrames"] if r["id"] == target["browserFrame"])["beginToFeedbackMs"] += 1
    try:
        analyze(a, p)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
paths = [ap, folder / "main-frame-gpu.json", Path(__file__).resolve()]
record = dict(
    identity="n08-complete-frame-feedback-tail/1", status="SAME_FRAME_FENCE_TO_BROWSER_FEEDBACK_CONSERVED",
    qualification="NOT_RUN", **result, negativeControls=controls,
    limitations=[
        "Readiness is the first existing poll that observed the same frame's fence complete, not its true GPU completion timestamp.",
        "A positive ready-to-feedback interval occurs after GPU completion was observed; it does not identify compositor, driver, OS or scanout subcauses.",
        "Browser Render containment does not prove that exact game Tick reached visible pixels. Cadence is for browser feedback frames containing observed game submissions.",
        "Negative tails would be retained, not clamped. No independent quantiles are subtracted or added.",
    ], hashes={str(p): sha(p) for p in paths})
with (folder / "complete-frame-feedback-tail.json").open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
print(json.dumps({k: v for k, v in record.items() if k not in ["rows", "hashes", "limitations"]}))
