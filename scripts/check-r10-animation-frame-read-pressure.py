"""Exercise real frame dependency byte and entry limits; preserve failed evidence."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parent.parent
parent = root / "artifacts/r10-animation-frame-read-pressure-v1"
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix="run-", dir=parent))
paths = sorted(set([Path(__file__).resolve(), root/"Cargo.toml", root/"Cargo.lock",
    root/"docs/testing/R10-ANIMATION-FRAME-READ-PRESSURE-v1.json",
    *root.glob("crates/*/Cargo.toml"), *root.glob("crates/*/src/**/*.rs"), *root.glob("crates/player/src/*.wgsl")]))
def hashes():
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before = hashes()
command = ["cargo","test","-p","ai-game-player","--bin","ai-game-player",
    "frame_read_pressure_and_inventory_are_fail_closed","--offline","--","--include-ignored","--nocapture","--test-threads=1"]
with (output/"test.txt").open("w",encoding="utf-8") as log:
    result = subprocess.run(command,cwd=root,env=dict(os.environ,AIGAME_FRAME_PRESSURE_OUTPUT=str(output)),stdout=log,stderr=subprocess.STDOUT)
changed = [p for p,digest in hashes().items() if before[p]!=digest]
record = output/"pressure.json"
passed = result.returncode==0 and not changed and record.is_file()
report = {"result":"PASS" if passed else "FAIL", "command":command,"exitCode":result.returncode,
    "hashesVerified":not changed,"changed":changed,"hashes":before,
    "fixtureHashes":{p.relative_to(output).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in (output/"fixture").glob("*") if p.is_file()},
    "checks":json.loads(record.read_text()) if record.is_file() else None,"performanceQualification":"NOT_RUN"}
(output/"result.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
print(json.dumps({"result":report["result"],"output":str(output)}),flush=True)
raise SystemExit(0 if passed else 1)
