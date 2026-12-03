"""Isolate the glyph producer and include digits from the ordinary failure."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-ui-text-raster.py'
original=source=base.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='ui-glyph-raster-check-method-',dir=ROOT/'artifacts/engine-product/N08'))
edits=[]


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after)
    edits.append(dict(before=before,after=after))


change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')')
change("prefix='ui-text-raster-check-method-'", "prefix='ui-glyph-raster-inner-method-'")
change('"resolve(\'artifacts/engine-product/N08/ui-text-raster-\')"', '"resolve(\'artifacts/engine-product/N08/ui-glyph-raster-\')"')
change('"\'ui-text-raster\', \'REAL_ELECTRON"', '"\'ui-glyph-raster\', \'REAL_ELECTRON"')
change('N08-UI-TEXT-RASTER.json','N08-UI-GLYPH-RASTER.json')
change("willReadFrequently===true,'Text raster context not selected'", "willReadFrequently===false,'HTML text backend changed'")
anchor="actor_change('    document.fonts.delete(face);', '    imageBitmap?.close();document.fonts.delete(face);')"
before="[128,32,1,'初始',{}]"
after="[128,32,1,'菜单项目 002 Agj09',{}],[128,32,1.5,'菜单项目 002 Agj09',{}],[128,32,2,'菜单项目 002 Agj09',{}],"+before
change(anchor,anchor+'\nactor_change('+repr(before)+','+repr(after)+')')
change('extra_inputs = [Path(__file__).resolve(), base,', 'extra_inputs = ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(), base,')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1,e['before']
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'check.py';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='ui-glyph-raster-check-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry)],cwd=ROOT,capture_output=True,text=True,encoding='utf8')
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout,end='');print(run.stderr,end='',file=sys.stderr);sys.exit(run.returncode)
