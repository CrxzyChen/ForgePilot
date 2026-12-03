"""Bind ordinary direct visual delivery to actual lifecycle and interaction evidence."""
import hashlib
import json
import math
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
base, mixed_path, ui_path, guard_path = map(lambda p: Path(p).resolve(), sys.argv[1:])
assert base.is_relative_to(root / "artifacts/engine-product/N08")
read = lambda p: json.loads(Path(p).read_text(encoding="utf8"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence = []


def bound(path):
    path = Path(path)
    evidence.append(dict(path=str(path), sha256=sha(path)))
    return read(path)


binding = bound(base / "after/build-binding.json")
for path, expected in binding["sourceHashes"].items():
    assert sha(path) == expected, path
assert sha(binding["executable"]) == binding["executableSha256"]
assert sha(root / "target/release/ai-game-player.exe") == binding["executableSha256"]
direct = bound(base / "direct-visual-delivery-acceptance.json")
assert direct["status"] == "PASS_ORDINARY_DIRECT_VISUAL_DELIVERY_NOT_FULL_QUALIFICATION"
assert direct["totalInputSamples"] == 1440
assert sum(len(c["cases"]) for c in direct["lifecycleCoverage"]) == 32
owner = bound(base / "render-owner-acceptance.json")
ordinary = bound(base / "tick-preparation-review.json")
collection = bound(ordinary["collection"]["path"])
assert sha(ordinary["collection"]["path"]) == ordinary["collection"]["sha256"]
studio_join = read(next(s["stdout"] for s in collection["steps"] if s["name"] == "studio-frame-join"))
studio = bound(studio_join["path"])
assert sha(studio_join["path"]) == studio_join["sha256"]
player_trace = [json.loads(line) for line in (base / "after/window/stderr.txt").read_text(encoding="utf8").splitlines() if line.startswith("{")]
presentations = {"player": [r["atMicros"] for r in player_trace if r.get("stage") == "present-submitted"],
                 "studio": [r[1] for r in studio["observation"]["presentationRows"]]}
for host, times in presentations.items():
    assert len(times) == 4200
    gaps = sorted((b - a) / 1000 for a, b in zip(times[599:-1], times[600:]))
    assert len(gaps) == 3600 and gaps[0] > 0
    direct["frames"][host]["presentationGaps"] = dict(p95Ms=gaps[math.ceil(.95 * len(gaps)) - 1], maxMs=gaps[-1],
        samples=len(gaps), scope="Host post-present intervals, not physical scanout")
audio = bound(base / "independent-audio/result.json")
assert audio["status"] == "PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING"
assert len(audio["cases"]) == 2 and not audio["failures"] and not audio["skips"]
guard = bound(guard_path)
assert guard["status"] == "PASS" and len(guard["cases"]) == 4
assert all(c["status"] == "PASS" for c in guard["cases"])
assert not guard["failures"] and not guard["skips"] and not guard["changedInputs"]

loops = {}
for mode, path in [("mixed", mixed_path), ("ui", ui_path)]:
    result = bound(path)
    assert result["status"] == "MEASURED_NOT_QUALIFIED" and result["mode"] == mode
    assert Path(result["build"]).resolve() == base / "after/build-binding.json"
    for source, expected in result["hashes"].items():
        assert sha(source) == expected, source
    assert sha(result["trace"]["path"]) == result["trace"]["sha256"]
    assert result["callbacks"]["count"] > 100 and result["dispatchLatency"]["count"] > 100
    loops[mode] = {key: result[key] for key in ["callbacks", "dispatchLatency", "longCallbacks", "probeAccounting"]}
    if mode == "ui":
        journey = result["uiJourney"]
        assert journey["status"] == "PASS" and not journey["failures"] and len(journey["actions"]) == 20
        loops[mode]["uiActions"] = 20
        loops[mode]["pixelUpperBoundP95Ms"] = journey["p95UpperBoundMs"]

failures = []
for candidate in ["wrtfafpx", "w_gp4w0d", "v0948dkf", "naq6940l"]:
    path = root / f"artifacts/engine-product/N08/host-services-verification-{candidate}/service-ordinary-results.json"
    result = bound(path)
    assert result["status"] == "FAIL"
    failures.append(dict(path=str(path), failedStep=result["error"]))
ui_failure = root / "artifacts/engine-product/N08/host-loop-ui-jucbgq2t/result.json"
assert bound(ui_failure)["status"] == "FAIL"
bound(root / "artifacts/engine-product/N08/host-services-verification-2eki9ea0/retained-ui-failure.json")
failures.append(dict(path=str(ui_failure), failedStep="static UI disappears between context updates"))

report = dict(
    identity="direct-visual-complete-acceptance/1",
    status="PASS_ORDINARY_DIRECT_VISUAL_DELIVERY_NOT_FULL_QUALIFICATION",
    build=str(base / "after/build-binding.json"), executableSha256=binding["executableSha256"],
    sourceHashesChecked=len(binding["sourceHashes"]),
    direct=direct["direct"], frames=direct["frames"], renderOwner=owner["render"], inputs=direct["inputs"],
    totalInputSamples=direct["totalInputSamples"], lifecycleCoverage=direct["lifecycleCoverage"],
    rust=owner["rust"], architectureCases=4, audio=audio["cases"], eventLoop=loops,
    preservedCandidateFailures=failures, qualification=direct["qualification"], listening="OWNER_DEFERRED",
    negativeControls=direct["negativeControls"], limitations=direct["limitations"],
    evidence=evidence + [dict(path=str(Path(__file__).resolve()), sha256=sha(__file__))],
)
path = base / "direct-visual-complete-acceptance.json"
assert not path.exists()
path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
print(json.dumps(dict(path=str(path), status=report["status"], sourceHashesChecked=report["sourceHashesChecked"],
    inputP95Ms={k: [r["inputP95Ms"] for r in rows] for k, rows in report["inputs"].items()},
    eventLoop={mode: {k: row[k] for k in ["callbacks", "dispatchLatency"]} for mode, row in loops.items()},
    qualification=report["qualification"])))
