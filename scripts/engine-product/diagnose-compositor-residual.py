"""Reuse the original nine-dump collector against the newly failed candidate."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path = ROOT/'scripts/engine-product/diagnose-studio-gpu-allocations.mjs'
source = original = original_path.read_text(encoding='utf8'); edits = []
out = Path(tempfile.mkdtemp(prefix='compositor-residual-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before, after):
    global source
    assert source.count(before) == 1,before
    source = source.replace(before,after); edits.append(dict(before=before,after=after))

for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", "from "+json.dumps((original_path.parent/module).resolve().as_uri()))
change('N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json', 'N08-COMPOSITOR-RESIDUAL-ATTRIBUTION.json')
change('assert.equal(matrix.windows.length, 2)', 'assert.equal(matrix.windows.length, 1)')
change('matrix.windows[1].numeric.status', 'matrix.windows[0].numeric.status')
change('assert.deepEqual(matrix.notRunRepetitions, [3])', 'assert.deepEqual(matrix.notRunRepetitions, [2, 3])')
change('const failed = matrix.windows[1].collected.directory;', 'const failed = matrix.windows[0].collected.directory;')
change("resolve('artifacts/engine-product/N08/studio-gpu-attribution-')", "resolve('artifacts/engine-product/N08/studio-compositor-residual-')")
change('for (const p of [process.argv[1],', 'for (const p of ['+','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'],edit['before'])
assert reverse == original
entry = out/'driver.mjs'; entry.write_text(source,encoding='utf8',newline='\n')
(out/'method.json').write_text(json.dumps(dict(identity='compositor-residual-specialization/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run = subprocess.Popen(['node',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout: log.write(line); log.flush(); print(line,end='',flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8')
sys.exit(code)
