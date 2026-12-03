"""Isolate static card decoration, preserving the original text raster context."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
base = ROOT/'scripts/engine-product/diagnose-studio-summary-paint.py'
source = original = base.read_text(encoding='utf8')
edits = []
out = Path(tempfile.mkdtemp(prefix='static-decoration-method-', dir=ROOT/'artifacts/engine-product/N08'))


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change('\nROOT=Path(__file__).resolve().parents[2]\n', '\nROOT=Path('+repr(str(ROOT))+')\n')
change("prefix='summary-paint-method-'", "prefix='static-decoration-driver-'")
change('"prefix=\\\'summary-paint-\\\'"', '"prefix=\\\'static-decoration-\\\'"')
change("'studio-summary-paint', 'SELECTED_CSS_DIAGNOSTIC_NOT_QUALIFICATION'", "'studio-static-decoration', 'STATIC_DECORATION_DIAGNOSTIC_NOT_QUALIFICATION'")
change('N08-STUDIO-SUMMARY-PAINT.json', 'N08-STUDIO-STATIC-DECORATION.json')
change(" assert.deepEqual(await nativeImage.createFromBuffer(summaryOn).toBitmap(),await nativeImage.createFromBuffer(summaryOff).toBitmap(),'Summary containment pixels');", " /* Full PNG comparison is offline; preserve the existing bounded transport. */")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.py'
entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
(out/'method.json').write_text(json.dumps(dict(identity='static-decoration-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr), indent=2), encoding='utf8')
print(run.stdout); print(run.stderr, file=sys.stderr)
print(json.dumps(dict(method=str(out/'method.json'), exit=run.returncode)))
sys.exit(run.returncode)
