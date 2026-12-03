"""Reuse original dump ownership and alias checks for three ordinary lifetimes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/analyze-studio-gpu-allocations.py'
original = source = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='ui-text-raster-provider-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change("assert receipt['identity'] == 'studio-gpu-allocation-attribution/1'\nassert receipt['status'] == 'COLLECTED_DIAGNOSTIC' and receipt['workloadStatus'] == 'PASS'\nassert receipt['completedCycles'] == 39 and receipt['changedInputs'] == []", """assert receipt['identity']=='engine-product-development/1' and receipt['task'] in ['ui-text-raster-workbench','ui-glyph-raster-workbench']
assert receipt['status']=='PASS' and len(receipt['cases'])==1 and receipt['cases'][0]['status']=='PASS'
assert receipt['failures']==receipt['skips']==receipt['changedInputs']==[]
details=receipt['cases'][0]['details']
assert details['cycles']==3 and details['frames']==360 and details['staticPixelPairs']==6
assert details['originalAssertions']==40 and details['providerDumps']==6 and details['semanticRows']==20""")
change('root = receipt_path.parent', "root = Path(details['receipt']).parent")
change("attribution = read(receipt['attribution'])", "attribution = read(root/'native-memory-attribution.json')")
change("assert attribution['selected'] == [6, 7, 8, 18, 19, 20, 36, 37, 38]", "assert attribution['selected']==[dict(cycle=c,phase=p) for c in [0,1,2] for p in ['before-close','after-close']]")
change("assert [r['cycle'] for r in attribution['rows']] == attribution['selected']", "assert [dict(cycle=r['cycle'],phase=r['phase']) for r in attribution['rows']]==attribution['selected']")
change("assert len(cycles) == 39 and sum(c['completedFrames'] for c in cycles) == 4680", "assert len(cycles)==3 and sum(c['completedFrames'] for c in cycles)==360")
change("str(row['cycle']) + '-trace.json'", "str(row['cycle']) + '-' + row['phase'] + '-trace.json'")
change("cycle['afterCloseTree']['processes']", "cycle['beforeCloseTree' if row['phase']=='before-close' else 'afterCloseTree']['processes']")
change("samples.append(dict(cycle=row['cycle'], dpi=", "samples.append(dict(cycle=row['cycle'], phase=row['phase'], dpi=")
change('comparisons = []\nfor dpi in [1, 1.5, 2]:', """for sample in samples:
    groups={}
    for image in sample['gpuImages']:
        labels=tuple(sorted({n['strings']['debug label'] for n in sample['roles']['GPU']['allocators']
            if n['name'].startswith(image['name']+'/') and 'debug label' in n['strings']}))
        key=(image['strings'].get('usage'),image['strings'].get('type'),labels)
        groups.setdefault(key,[]).append(image)
    sample['gpuImageGroups']=[dict(usage=k[0],backingType=k[1],childDebugLabels=list(k[2]),count=len(images),
        sizeBytes=sum(i['bytes']['size'] for i in images) if all('size' in i['bytes'] for i in images) else None,
        members=[i['name'] for i in images]) for k,images in groups.items()]
comparisons = []
for dpi in [1, 1.5, 2]:""")
change('assert len(selected) == 3', "assert len(selected)==2 and [s['phase'] for s in selected]==['before-close','after-close']")
change("identity='studio-gpu-allocation-analysis/1'", "identity=receipt['task'].removesuffix('-workbench')+'-provider-analysis/1'")
change("'Native close samples precede diagnostic dumps; this is adjacent owner evidence, not an atomic allocator decomposition.'", "'Before/after native samples precede their phase dump. This is adjacent ownership evidence, not an atomic decomposition or long-term memory trend.'")
change("root / 'gpu-allocation-analysis.json'", "root / (receipt['task'].removesuffix('-workbench')+'-provider-analysis.json')")
change('for p in [Path(__file__).resolve(), receipt_path, cycles_path]:', 'for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(), receipt_path, cycles_path]:')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1, edit['before']
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'analyze.py'
entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='ui-text-raster-provider-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8')
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout,end='');print(run.stderr,end='',file=sys.stderr)
sys.exit(run.returncode)
