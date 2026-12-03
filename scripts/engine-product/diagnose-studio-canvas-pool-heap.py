"""Bind the existing sparse collector to the pool candidate's first failed window."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/diagnose-studio-metric-flow-heap.py'
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='canvas-pool-gpu-heap-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change('ROOT=Path(__file__).resolve().parents[2]', 'ROOT=Path('+repr(str(ROOT))+')')
change("prefix='metric-flow-gpu-heap-method-'", "prefix='canvas-pool-gpu-heap-inner-'")
change('N08-METRIC-FLOW-GPU-HEAP.json', 'N08-CANVAS-POOL-GPU-HEAP.json')
change("resolve('artifacts/engine-product/N08/studio-metric-flow-gpu-heap-')", "resolve('artifacts/engine-product/N08/studio-canvas-pool-gpu-heap-')")
adjustments = [
    ('assert.equal(matrix.windows.length, 2);', 'assert.equal(matrix.windows.length, 1);'),
    ("assert.equal(matrix.windows[1].numeric.status, 'FAIL_SCOPED_MEMORY_CHECKS');", "assert.equal(matrix.windows[0].numeric.status, 'FAIL_SCOPED_MEMORY_CHECKS');"),
    ('assert.deepEqual(matrix.notRunRepetitions, [3]);', 'assert.deepEqual(matrix.notRunRepetitions, [2, 3]);'),
    ('const failed = matrix.windows[1].collected.directory;', 'const failed = matrix.windows[0].collected.directory;')
]
extra = ''.join('change('+repr(a)+','+repr(b)+')\n' for a, b in adjustments)
change('reverse=source', extra+'reverse=source')
change("[Path(__file__).resolve(),original_path,out/'method.json']", '['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(), base, out/'method.json'])+",Path(__file__).resolve(),original_path,out/'method.json']")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.py'
entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='canvas-pool-gpu-heap-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line)
        log.flush()
        print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN')), encoding='utf8')
sys.exit(code)
