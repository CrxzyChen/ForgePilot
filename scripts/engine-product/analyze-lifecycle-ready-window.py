"""Reuse validated GPU/browser and full-width scheduler identity rules for ready candidate."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
folder = Path(sys.argv[1]).resolve().parent
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gpu_source = root/"scripts/engine-product/analyze-lifecycle-transition-window.py"
prefix = gpu_source.read_text(encoding="utf-8").split("\n\ndef stats")[0]
namespace = {"__file__": str(gpu_source), "__name__": "ready_gpu_browser"}
exec(compile(prefix, str(gpu_source), "exec"), namespace)
source = root/"scripts/engine-product/analyze-lifecycle-transition-v2.py"
code = source.read_text(encoding="utf-8")
edits = [
    ("root = Path(__file__).resolve().parents[2]", "root = Path("+repr(str(root))+")"),
    ("N08-LIFECYCLE-PRESENTATION-TRANSITION.json", "N08-LIFECYCLE-READY-PRESENTATION.json"),
    ('identity="n08-lifecycle-transition-analysis/2"', 'identity="n08-lifecycle-ready-analysis/1"'),
    ('paths = [Path(__file__).resolve(),', 'paths = [Path('+repr(str(Path(__file__).resolve()))+'), Path(__file__).resolve(),'),
]
for a, b in edits:
    assert code.count(a) == 1, a
    code = code.replace(a, b)
out = Path(tempfile.mkdtemp(prefix="lifecycle-ready-analysis-", dir=root/"artifacts/engine-product/N08"))
generated = out/"analyze.py"
generated.write_text(code, encoding="utf-8")
method = dict(source=str(source), sourceSha256=sha(source), generated=str(generated),
              generatedSha256=sha(generated), gpuSource=str(gpu_source),
              gpuSourceSha256=sha(gpu_source), gpuBrowserDerivation=namespace["namespace"]["changes"], edits=edits)
(out/"method.json").write_text(json.dumps(method, indent=2)+"\n", encoding="utf-8")
subprocess.run([sys.executable, str(generated), str(folder/"result.json")], cwd=root, check=True)
(folder/"lifecycle-ready-analysis-method.json").write_text(json.dumps(method, indent=2)+"\n", encoding="utf-8")
