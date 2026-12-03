"""Analyze the explicitly frozen 32-frame cohort, retaining the original negative controls."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / "artifacts/engine-product/N08"
folder = Path(sys.argv[1]).resolve().parent
derived = Path(tempfile.mkdtemp(prefix="viz-frame-analysis-adapter-", dir=base))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
changes = []


def adapt(name, substitutions):
    source = root / "scripts/engine-product" / name
    content = source.read_text(encoding="utf-8")
    for before, after in substitutions:
        assert content.count(before) == 1, (name, before)
        content = content.replace(before, after)
    output = derived / name
    output.write_text(content, encoding="utf-8")
    changes.append(dict(source=str(source), sourceSha256=sha(source), derived=str(output),
                        derivedSha256=sha(output), substitutions=substitutions))
    return output


gpu = adapt("analyze-main-frame-gpu.py", [
    ("==128 and probe['created']==probe['deleted']==512", "==32 and probe['created']==probe['deleted']==128"),
    ("ALL128_MAIN_FRAMES", "ALL32_MAIN_FRAMES"),
    ("frames=128,intervals=512", "frames=32,intervals=128"),
])
browser = adapt("analyze-complete-frame-window.py", [
    ('Path("scripts/engine-product/analyze-main-frame-gpu.py").resolve()', repr(str(gpu))),
    ('== [0, 128]', '== [0, 32]'),
    ('128 warm instrumented GPU frames', '32 warm instrumented GPU frames'),
])
for analyzer in [gpu, browser]:
    subprocess.run([sys.executable, str(analyzer), str(folder / "result.json")], cwd=root, check=True)
record = dict(identity="n08-viz-frame-cohort-adapter/1", expectedFrames=32, expectedQueries=128,
              changes=changes, hashes={str(p): sha(p) for p in [
                  Path(__file__), root / "docs/development/contracts/N08-VIZ-FRAME-WINDOW.json"]})
with (folder / "viz-frame-cohort-adapter.json").open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
