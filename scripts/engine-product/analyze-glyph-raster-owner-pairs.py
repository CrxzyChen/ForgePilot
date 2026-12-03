"""Preserve all paired-dump checks for current DPI2 boundaries."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/analyze-stable-shell-gpu-pairs.py'
original=source=base.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='glyph-raster-owner-analysis-wrapper-',dir=ROOT/'artifacts/engine-product/N08'))
edits=[]


def change(before,after,count=1):
    global source
    assert source.count(before)==count,(before,source.count(before))
    source=source.replace(before,after);edits.append(dict(before=before,after=after,count=count))


change('ROOT = Path(__file__).resolve().parents[2]','ROOT = Path('+repr(str(ROOT))+')')
change('[6, 18, 36]','[7, 19, 37]',source.count('[6, 18, 36]'))
change("s['dpi'] == 1.5","s['dpi'] == 2")
change('dict(dpi=1.5, phaseComparison','dict(dpi=2, phaseComparison')
change('stable-shell-gpu-pairs','glyph-raster-owner-pairs',source.count('stable-shell-gpu-pairs'))
# Bind this specialization as well as the inherited analyzer and generated file.
anchor="change(\"root / 'gpu-allocation-analysis.json'\", \"root / 'gpu-pairs-analysis.json'\")"
before='for p in [Path(__file__).resolve(), receipt_path, cycles_path]:'
after='for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(), receipt_path, cycles_path]:'
change(anchor,anchor+'\nchange('+repr(before)+','+repr(after)+')')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==e['count'],e['before']
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'analyze.py';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='glyph-raster-owner-analysis-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8')
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout,end='');print(run.stderr,end='',file=sys.stderr);sys.exit(run.returncode)
