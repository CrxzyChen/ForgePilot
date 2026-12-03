"""Freeze a pre-change render, or check residency against that exact render."""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

args = argparse.ArgumentParser()
args.add_argument("--baseline", type=Path)
args.add_argument("--dependency-closure", action="store_true")
args = args.parse_args()
root = Path(__file__).resolve().parent.parent
contract = root / ("docs/testing/R10-ANIMATION-DEPENDENCY-CLOSURE-v1.json" if args.dependency_closure else "docs/testing/R10-ANIMATION-NODE-RESIDENCY-v1.json")
definition = json.loads(contract.read_text())
parent = root / ("artifacts/r10-animation-dependency-closure-v1" if args.dependency_closure else "artifacts/r10-animation-node-residency-v1")
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix="run-", dir=parent))
cases = []
for index, name in enumerate(definition["fixtures"]):
    source = json.loads((root / "artifacts" / name / "runtime.json").read_text())
    project = output / f"project-{index}"
    shutil.copytree(source["root"], project, ignore=shutil.ignore_patterns(".aigame"))
    snapshot = source["expectedSnapshot"]
    first = snapshot["payload"]["drawables"][0]
    first["transform3d"]["position"][0] = -0.8
    second = copy.deepcopy(first)
    second["objectId"] = "object:second"
    second["id"] = "component:second"
    second["transform3d"]["position"][0] = 0.8
    second["morph"]["weights"] = {key: 0.25 for key in first["morph"]["weights"]}
    snapshot["payload"]["drawables"] = [first, second]
    cases.append({"root": str(project), "snapshot": snapshot})
(output / "cases.json").write_text(json.dumps(cases), encoding="utf-8")
paths = sorted(set([contract, Path(__file__).resolve(), root/"Cargo.toml", root/"Cargo.lock",
    *root.glob("crates/*/Cargo.toml"), *root.glob("crates/*/src/**/*.rs"),
    *root.glob("crates/player/src/*.wgsl"), *(p for p in output.rglob("*") if p.is_file())]))
def hashes():
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
env = dict(os.environ, AIGAME_NODE_RESIDENCY_OUTPUT=str(output))
if args.baseline:
    baseline = args.baseline.resolve()
    report = json.loads((baseline / "result.json").read_text())
    assert report["result"] == "BASELINE_CAPTURED" and report["hashesVerified"]
    for path, digest in report["outputs"].items():
        assert hashlib.sha256((baseline/path).read_bytes()).hexdigest() == digest
    old_cases = json.loads((baseline / "cases.json").read_text())
    assert [case["snapshot"] for case in cases] == [case["snapshot"] for case in old_cases]
    for index in range(len(cases)):
        current = output / f"project-{index}"
        old = baseline / f"project-{index}"
        expected = {Path(p).relative_to(old.relative_to(root)).as_posix(): digest
                    for p, digest in report["hashes"].items()
                    if Path(p).is_relative_to(old.relative_to(root))}
        actual = {p.relative_to(current).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                  for p in current.rglob("*") if p.is_file()}
        assert actual == expected, "Baseline fixture revision changed"
    env["AIGAME_NODE_RESIDENCY_BASELINE"] = str(baseline)
else:
    env.pop("AIGAME_NODE_RESIDENCY_BASELINE", None)
selector = "node_dependency_revision_verified_before_submit" if args.dependency_closure else "node_residency_pixels_work_and_validation"
command = ["cargo","test","-p","ai-game-player","--bin","ai-game-player",selector,
           "--offline","--","--include-ignored","--nocapture","--test-threads=1"]
with (output/"test.txt").open("w", encoding="utf-8") as log:
    result = subprocess.run(command,cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT)
after = hashes()
changed = [p for p in before if before[p] != after[p]]
record = output / ("dependencies.json" if args.dependency_closure else "node.json")
passed = result.returncode == 0 and not changed and record.is_file()
status = ("PASS" if args.baseline or args.dependency_closure else "BASELINE_CAPTURED") if passed else "FAIL"
outputs = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in [record,*output.glob("case-*.png")] if p.is_file()}
report = {"result":status,"command":command,"exitCode":result.returncode,"hashesVerified":not changed,
    "changed":changed,"hashes":before,"outputs":outputs,"baseline":str(args.baseline) if args.baseline else None,
    "performanceQualification":"NOT_RUN"}
(output/"result.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
print(json.dumps({"result":status,"output":str(output)}),flush=True)
raise SystemExit(0 if passed else 1)
