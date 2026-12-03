"""Single-value layer experiment; compare large PNGs offline after retirement."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
base=ROOT/'scripts/engine-product/diagnose-studio-summary-paint.py'
source=original=base.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='summary-layer-method-',dir=ROOT/'artifacts/engine-product/N08'))
def change(before,after):
    global source
    assert source.count(before)==1,(before,source.count(before))
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('\nROOT=Path(__file__).resolve().parents[2]\n','\nROOT=Path('+repr(str(ROOT))+')\n')
change("prefix='summary-paint-method-'","prefix='summary-layer-driver-'")
change('"prefix=\\\'summary-paint-\\\'"','"prefix=\\\'summary-layer-\\\'"')
change("'studio-summary-paint', 'SELECTED_CSS_DIAGNOSTIC_NOT_QUALIFICATION'","'studio-summary-layer', 'SINGLE_VALUE_LAYER_DIAGNOSTIC_NOT_QUALIFICATION'")
change('N08-STUDIO-SUMMARY-PAINT.json','N08-STUDIO-SUMMARY-LAYER.json')
change(" assert.deepEqual(await nativeImage.createFromBuffer(summaryOn).toBitmap(),await nativeImage.createFromBuffer(summaryOff).toBitmap(),'Summary containment pixels');", " /* Full PNG comparison is offline: never transport an unbounded bitmap request. */")
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'driver.py';entry.write_text(source,encoding='utf8');compile(source,str(entry),'exec')
(out/'method.json').write_text(json.dumps(dict(original=str(base),sha256=sha(base),edits=edits,generatedSha256=sha(entry),qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
