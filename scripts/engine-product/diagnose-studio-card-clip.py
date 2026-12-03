"""Test rectangular metric containment without adding a compositor layer."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/diagnose-studio-summary-paint.py'
original = source = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='card-clip-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change('\nROOT=Path(__file__).resolve().parents[2]\n', '\nROOT=Path('+repr(str(ROOT))+')\n')
change("prefix='summary-paint-method-'", "prefix='card-clip-driver-'")
change('"prefix=\\\'summary-paint-\\\'"', '"prefix=\\\'card-clip-\\\'"')
change("'studio-summary-paint', 'SELECTED_CSS_DIAGNOSTIC_NOT_QUALIFICATION'", "'studio-card-clip', 'CARD_CLIP_DIAGNOSTIC_NOT_QUALIFICATION'")
change('N08-STUDIO-SUMMARY-PAINT.json', 'N08-STUDIO-CARD-CLIP.json')
change(" assert.deepEqual(await nativeImage.createFromBuffer(summaryOn).toBitmap(),await nativeImage.createFromBuffer(summaryOff).toBitmap(),'Summary containment pixels');", " /* Compare bounded files offline without transporting full-window pixels. */")
computed = "(()=>[...document.querySelectorAll('.runtime-summary-grid article')].map(e=>{const s=getComputedStyle(e);return{background:s.backgroundColor,borderWidth:s.borderWidth,borderStyle:s.borderStyle,borderColor:s.borderColor,radius:s.borderRadius,contain:s.contain,overflow:s.overflow}}))()"
change(' const summaryBefore=await summaryGeometry(),summaryOn=await fullCapture();', ' const summaryBefore=await summaryGeometry(),summaryOn=await fullCapture();\n write("card-clip-"+cycle+"-on-computed",await js('+json.dumps(computed)+'));')
change(' const summaryAfter=await summaryGeometry(),summaryOff=await fullCapture();', ' const summaryAfter=await summaryGeometry(),summaryOff=await fullCapture();\n write("card-clip-"+cycle+"-off-computed",await js('+json.dumps(computed)+'));')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.py'
entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='card-clip-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr), indent=2), encoding='utf8')
print(run.stdout); print(run.stderr, file=sys.stderr)
print(json.dumps(dict(method=str(out/'method.json'), exit=run.returncode)))
sys.exit(run.returncode)
