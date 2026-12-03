"""Resolve the failed diagnostic's first three heaps, without growth comparisons."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path=ROOT/'scripts/engine-product/analyze-studio-gpu-native-heap.py'
source=original=original_path.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='gpu-native-heap-partial-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))

change('ROOT=Path(__file__).resolve().parents[2]','ROOT=Path('+repr(str(ROOT))+')')
change("assert receipt['status']=='COLLECTED_DIAGNOSTIC' and receipt['workloadStatus']=='PASS' and receipt['completedCycles']==39", "assert receipt['status']=='INCOMPLETE' and receipt['workloadStatus']=='FAIL' and receipt['completedCycles']==14")
change("assert receipt['changedInputs']==[] and not receipt.get('heapFailure')", "assert receipt['changedInputs']==[] and receipt.get('heapFailure')")
change("assert len(receipt['heapCoverage'])==9", "assert receipt['heapCoverage']==[]")
change("assert len(cycles)==39 and sum(c['completedFrames'] for c in cycles)==4680", "assert len(cycles)==14 and sum(c['completedFrames'] for c in cycles)==1680")
change("assert attribution['status']=='COLLECTED_DIAGNOSTIC' and not attribution['forcedGc']", "assert attribution['status']=='INCOMPLETE' and not attribution['forcedGc'];assert [r['cycle'] for r in attribution['rows']]==[6,7,8]")
change('assert len(events)==9','assert len(events)==3')
change("selected=[s for s in samples if s['dpi']==dpi];assert len(selected)==3", "selected=[s for s in samples if s['dpi']==dpi];assert len(selected)==1")
change('for a,b in [(0,1),(1,2),(0,2)]:','for a,b in []: # No same-DPI temporal pair exists in the failed capture.')
change("status='ANALYZED_DIAGNOSTIC'", "status='PARTIAL_STACK_INVENTORY_FAILED_WORKLOAD',workloadStatus='FAIL',growthComparisons='NOT_AVAILABLE'")
change("target=root/'native-heap-analysis.json'", "target=root/'native-heap-partial-analysis.json'")
change('for p in [Path(__file__).resolve(),receipt_path,cycles_path,archive]:', 'for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',Path(__file__).resolve(),receipt_path,cycles_path,archive]:')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'analyze.py';entry.write_text(source,encoding='utf8',newline='\n')
(out/'method.json').write_text(json.dumps(dict(identity='gpu-native-heap-partial-specialization/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,workloadStatus='FAIL',qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);sys.exit(run.returncode)
