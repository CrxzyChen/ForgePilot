"""Apply the frozen ordinary gate after validating every pixel/publication oracle."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

root = Path.cwd()
out = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
method = read(out / "method.json")
captures = read(out / "captures.json")
captured = read(out / "result.json")
assert [r["variant"] for r in captures] == ["control", "candidate", "candidate", "control"]
hashes = {str(out / name): sha(out / name) for name in ["method.json", "captures.json", "result.json"]}
for path, digest in method["sourceHashes"].items():
    assert sha(path) == digest, path
    hashes[path] = digest
rows = []
for capture in captures:
    path = Path(capture["raw"])
    assert sha(path) == capture["rawSha256"]
    for command, name in [
        (["python", "scripts/engine-product/analyze-input-latency.py", str(path)], "pixels"),
        (["node", "scripts/engine-product/analyze-input-publication-gate.mjs", str(path)], "publication"),
    ]:
        log = out / f"analysis-{capture['index']}-{name}.log"
        with log.open("x", encoding="utf-8") as stream:
            proc = subprocess.run(command, stdout=stream, stderr=subprocess.STDOUT,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
        assert proc.returncode == 0, str(log)
        hashes[str(log)] = sha(log)
    pixel = read(path.parent / "input-latency-analysis.json")
    publication = read(path.parent / "input-publication-gate-analysis.json")
    raw = read(path)
    assert len(pixel["negativeControls"]) == 5 and len(publication["negativeControls"]) == 8
    assert raw["webglContext"]["preserveDrawingBuffer"] and not raw["webglContext"]["desynchronized"]
    assert raw["retirement"] == dict(checked=13, alive=[])
    assert raw["exit"] == dict(code=0, signal=None) and not raw.get("forcedCleanup")
    assert pixel["upperBoundMs"]["p95"] == capture["input"]["p95UpperBoundMs"]
    rows.append(dict(**capture, pixel=str(path.parent / "input-latency-analysis.json"),
                     publication=str(path.parent / "input-publication-gate-analysis.json"), retired=13))
    for item in [path, path.parent / "input-latency-analysis.json",
                 path.parent / "input-publication-gate-analysis.json", Path(capture["log"])]:
        hashes[str(item)] = sha(item)
control = sum(captures[i]["input"]["p95UpperBoundMs"] for i in [0, 3]) / 2
candidate = sum(captures[i]["input"]["p95UpperBoundMs"] for i in [1, 2]) / 2
limit = min(100, control + 5)
eligible = candidate <= control and all(captures[i]["input"]["p95UpperBoundMs"] <= limit for i in [1, 2])
decision = "ELIGIBLE_FOR_LIFECYCLE_AND_PROMOTION" if eligible else "REJECT_ORDINARY_INPUT_GATE"
assert decision == captured["decision"]
result = dict(
    identity="n08-dispatch-palette-comparison/1", status="FOUR_ORDINARY_WINDOWS_VERIFIED",
    productionChanged=False, qualification="NOT_RUN", decision=decision,
    meanP95Ms=dict(control=control, candidate=candidate), perCandidateLimitMs=limit,
    windows=rows, budgets=[r["input"]["budget"] for r in captures], retiredProcesses=52,
    limitation="Each run is 120 mixed-fixture inputs at DPI1. PNG receipt upper bound includes all observation; "
               "not physical keyboard/scanout. Rejected by the frozen per-candidate comparative bound despite "
               "all four absolute 100ms budget passes; no favorable timing reruns or performance qualification.",
    hashes={**hashes, str(Path(__file__).resolve()): sha(__file__)},
)
with (out / "comparison.json").open("x", encoding="utf-8") as stream:
    json.dump(result, stream, indent=2)
    stream.write("\n")
print(json.dumps({k: v for k, v in result.items() if k not in ["hashes", "windows"]}))
