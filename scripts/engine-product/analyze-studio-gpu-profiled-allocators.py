"""Keep ordinary allocator accounting separate from the sampled-heap export."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
base=ROOT/'scripts/engine-product/analyze-studio-gpu-allocations.py'
source=original=base.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='gpu-profiled-allocator-analysis-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))

change("receipt = read(receipt_path)","receipt = read(receipt_path)\nassert receipt.get('heapOptions') == dict(mode='gpu', samplingRate=262144, stackMode='native-with-thread-names')\nassert len(receipt['heapCoverage']) == 9 and not receipt.get('heapFailure')")
change("events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]", "events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {}) and 'heaps_v2' not in e['args']['dumps']]")
change('for p in [Path(__file__).resolve(), receipt_path, cycles_path]:','for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(), receipt_path, cycles_path]:')
change("association='One explicit dump in each separately sealed trace.","association='Sampled-heap events are excluded from this ordinary allocator view and separately validated by requested GUID. One explicit dump in each separately sealed trace.")
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'analyze.py';entry.write_text(source,encoding='utf8',newline='\n');compile(source,str(entry),'exec')
(out/'method.json').write_text(json.dumps(dict(identity='gpu-profiled-allocator-analysis/1',original=str(base),originalSha256=sha(base),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);sys.exit(run.returncode)
