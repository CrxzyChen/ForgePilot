"""Validate single-resource replacement under ordinary and exact-fit GPU budgets."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parent.parent
source = root / "artifacts/r10-animation-fixture-FGuMvc/materials-4"
if not source.is_dir():
    raise SystemExit("Missing neutral animation fixture: " + str(source))
parent = root / "artifacts/r10-animation-revision-closure-v1"
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix="run-", dir=parent))
fixture = output / "fixture"
shutil.copytree(source, fixture)
frame_fixture = output / "frame-fixture.json"
frame_fixture.write_text(json.dumps({"root": str(fixture),
    "snapshot": json.loads((fixture / "tick-0.json").read_text())}), encoding="utf-8")
paths = sorted(set([
    root / "Cargo.toml", root / "Cargo.lock", Path(__file__).resolve(),
    root / "docs/testing/R10-ANIMATION-REVISION-CLOSURE-v1.json",
    root / "docs/testing/R10-ANIMATION-SOURCE-RESIDENCY-v1.json", frame_fixture,
    *root.glob("crates/*/Cargo.toml"), *root.glob("crates/*/src/**/*.rs"),
    *root.glob("crates/player/src/*.wgsl"),
    *(p for p in fixture.rglob("*") if p.is_file()),
]))
def hashes():
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
environment = dict(os.environ, AIGAME_ANIMATION_SOURCE_FIXTURE=str(fixture),
                   AIGAME_ANIMATION_SOURCE_OUTPUT=str(output), AIGAME_FRAME_BATCH_FIXTURE=str(frame_fixture))
results = []
for name, selector in [
    ("revision-closure", "animation_revision_test"),
]:
    command = ["cargo", "test", "-p", "ai-game-player", "--bin", "ai-game-player",
               selector, "--offline", "--", "--nocapture", "--test-threads=1", "--include-ignored"]
    with (output / f"{name}.txt").open("w", encoding="utf-8") as log:
        result = subprocess.run(command, cwd=root, env=environment, stdout=log, stderr=subprocess.STDOUT)
    results.append({"name": name, "command": command, "exitCode": result.returncode})
after = hashes()
changed = [path for path in before if before[path] != after[path]]
gpu = output / "closure.json"
passed = all(r["exitCode"] == 0 for r in results) and not changed and gpu.is_file()
report = {"fixtureRevision": "animation-revision-closure/1", "result": "PASS" if passed else "FAIL",
          "checks": results, "hashesVerified": not changed, "changed": changed,
          "hashes": before, "gpu": json.loads(gpu.read_text()) if gpu.is_file() else None,
          "performanceQualification": "NOT_RUN"}
(output / "result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps({"result": report["result"], "output": str(output), "checks": results}))
raise SystemExit(0 if passed else 1)
