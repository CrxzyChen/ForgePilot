"""Reuse the ordinary provider observer with the restored HTML canvas path."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-ui-text-raster-workbench.py'
original=source=base.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='ui-glyph-raster-workbench-method-',dir=ROOT/'artifacts/engine-product/N08'))
edits=[]


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after)
    edits.append(dict(before=before,after=after))


change('ROOT = Path(__file__).resolve().parents[2]','ROOT = Path('+repr(str(ROOT))+')')
change("prefix='ui-text-raster-workbench-method-'","prefix='ui-glyph-raster-workbench-inner-'")
change('"\'ui-text-raster-workbench\', \'DELAYED"','"\'ui-glyph-raster-workbench\', \'DELAYED"')
change('N08-UI-TEXT-RASTER.json','N08-UI-GLYPH-RASTER.json')
change('text-only product canvases request CPU raster; image canvases retain default options.','only glyph scratch requests CPU raster; all HTML leaf canvases retain default options.')
change('c.height>0&&c.willReadFrequently===true','c.height>0&&c.willReadFrequently===false')
change('inputs = [Path(__file__).resolve(), base,','inputs = ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(), base,')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1,e['before']
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'check.py';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='ui-glyph-raster-workbench-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
