"""Real ordinary-package Player windows; not loopback/latency qualification."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument("packages", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
output = args.packages.resolve()
cases = json.loads((output / "packages.json").read_text(encoding="utf-8"))
assert [c["preset"] for c in cases] == ["empty-2d", "empty-3d", "empty"]
source_list = root / "artifacts/r10-native-audio-output-v1/run-9qh4q6bp/inputs.json"
paths = [Path(p) for p in json.loads(source_list.read_text(encoding="utf-8"))]
paths += [Path(__file__), root / "scripts/prepare-r10-native-audio-window.ts",
          root / "docs/testing/R10-NATIVE-AUDIO-WINDOW-v1.json"]
for case in cases:
    paths += [Path(case["packagePath"]), Path(case["root"]) / "assets/tone.wav"]
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
hashes = {str(p): digest(p) for p in paths}
(output / "inputs.json").write_text(json.dumps(hashes, indent=2), encoding="utf-8")
flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
report = {"status": "FAIL", "qualification": "NOT_RUN", "cases": [],
          "scope": "real Player windows and error-free lifecycle; no captured signal or clean installer qualification",
          "hashScope": "listed direct sources, package JSON and actual WAV content"}
try:
    build = subprocess.run(["cargo", "build", "--locked", "--offline", "-p", "ai-game-player", "--bin", "ai-game-player"],
                           cwd=root, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=flags, timeout=300)
    (output / "build.log").write_text(build.stdout + build.stderr, encoding="utf-8")
    assert build.returncode == 0, "Production Player build failed"
    executable = root / "target/debug/ai-game-player.exe"
    binary_hash = digest(executable)
    report.update(binary=str(executable), binaryHash=binary_hash)
    for case in cases:
        assert digest(Path(case["packagePath"])) == case["packageHash"]
        assert digest(Path(case["root"]) / "assets/tone.wav") == case["sourceHash"]
        run = subprocess.run([str(executable), "--package", case["packagePath"], "--smoke", "2", "--smoke-tick", "24"],
                             cwd=root, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=flags, timeout=60)
        (output / (case["preset"] + ".log")).write_text(run.stdout + run.stderr, encoding="utf-8")
        receipt = next((json.loads(line) for line in run.stdout.splitlines() if line.startswith('{"') and '"ai-game-player/window-smoke"' in line), None)
        passed = run.returncode == 0 and receipt is not None and receipt["ok"] and receipt["ticksExecuted"] == 24 and receipt["framesPresented"] >= 2 and '"native-audio-output/1"' not in run.stderr
        report["cases"].append({"preset": case["preset"], "exitCode": run.returncode, "status": "PASS" if passed else "FAIL", "receipt": receipt})
    assert len(report["cases"]) == 3 and all(c["status"] == "PASS" for c in report["cases"]), "Window cases failed"
    assert all(digest(p) == hashes[str(p)] for p in paths), "Inputs changed during window verification"
    assert digest(executable) == binary_hash, "Player changed during verification"
    report["status"] = "PASS"
finally:
    (output / "result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"status": report["status"], "output": str(output), "cases": [{"preset": c["preset"], "status": c["status"]} for c in report["cases"]]}))
