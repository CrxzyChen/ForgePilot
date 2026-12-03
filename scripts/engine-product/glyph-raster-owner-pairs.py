"""Current failed candidate, DPI2 phases, unchanged paired-provider algorithm."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/stable-shell-gpu-pairs.py'
original=source=base.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='glyph-raster-owner-pairs-wrapper-',dir=ROOT/'artifacts/engine-product/N08'))
edits=[]


def change(before,after,count=1):
    global source
    assert source.count(before)==count,(before,source.count(before))
    source=source.replace(before,after)
    edits.append(dict(before=before,after=after,count=count))


change('ROOT = Path(__file__).resolve().parents[2]','ROOT = Path('+repr(str(ROOT))+')')
change('[6, 18, 36]','[7, 19, 37]',source.count('[6, 18, 36]'))
change('[6,18,36]','[7,19,37]')
change("boundary(6,'after-close')","boundary(7,'after-close')")
change("boundary(6,'unknown')","boundary(7,'unknown')")
change("boundary(36,'after-close')","boundary(37,'after-close')")
change('"observer.boundary(6, \'before-close\'),"','"observer.boundary(7, \'before-close\'),"')
change('N08-STABLE-SHELL-GPU-PAIRS.json','N08-GLYPH-RASTER-OWNER-PAIRS.json')
change('stable-shell-gpu-pairs','glyph-raster-owner-pairs',source.count('stable-shell-gpu-pairs'))
change("('matrix.windows.length, 2', 'matrix.windows.length, 3')","('matrix.windows.length, 2', 'matrix.windows.length, 2')")
change("('matrix.windows[1].numeric.status', 'matrix.windows[2].numeric.status')","('matrix.windows[1].numeric.status', 'matrix.windows[1].numeric.status')")
change("('matrix.notRunRepetitions, [3]', 'matrix.notRunRepetitions, []')","('matrix.notRunRepetitions, [3]', 'matrix.notRunRepetitions, [3]')")
change("('const failed = matrix.windows[1].collected.directory;', 'const failed = matrix.windows[2].collected.directory;')","('const failed = matrix.windows[1].collected.directory;', 'const failed = matrix.windows[1].collected.directory;')")
change("[Path(__file__).resolve(), out/'method.json']","["+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+",Path(__file__).resolve(), out/'method.json']")
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==e['count'],(e['before'],reverse.count(e['after']))
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'pairs.py';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='glyph-raster-owner-pairs-wrapper/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
