"""Bind the changed renderer and current ordinary-entry checks, preserving failures."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
hashes={};cache={};historical=[]
def sha(p):
    p=str(Path(p).resolve())
    if p not in cache:
        with Path(p).open('rb') as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)
baseline_path=ROOT/'artifacts/engine-product/N08/paint-upstream-baseline-qyun4k1d/result.json'
baseline=bind(baseline_path);snapshot=Path(baseline['snapshot']);surface=Path(baseline['source']).resolve()
assert sha(snapshot)==baseline['hashes'][str(snapshot)]
def verify(rows,allow_old_surface=False):
    for p,h in rows.items():
        target=Path(p).resolve()
        if allow_old_surface and target==surface and h==sha(snapshot):
            hashes[str(snapshot)]=h;historical.append(dict(original=str(target),snapshot=str(snapshot),sha256=h));continue
        assert sha(target)==h,str(target)
        hashes[str(target)]=h
prior_path=ROOT/'artifacts/engine-product/N08/compositor-integration-jqao7ni5/result.json';prior=bind(prior_path)
assert prior['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING' and prior['controlEvidenceReused'] and not prior['newControlCapture']
verify(prior['hashes'],True)
candidate_path=ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-H6KYnY/candidate.json'
candidate=bind(candidate_path);old=bind(ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-sdPmFi/candidate.json')
for field in ['sources','binaries','fixture']:verify(candidate[field])
changed=[p for p in old['sources'].keys()&candidate['sources'].keys() if old['sources'][p]!=candidate['sources'][p]]
assert changed==[str(surface)],changed
def bundles(c):return {Path(p).relative_to(c['appRoot']).as_posix():h for p,h in c['binaries'].items()}
a,b=bundles(old),bundles(candidate)
changed_bundles=sorted(p for p in a.keys()&b.keys() if a[p]!=b[p])
added=sorted(b.keys()-a.keys());removed=sorted(a.keys()-b.keys())
for p in changed_bundles+added+removed:
    assert p.startswith('dist/electron/renderer/') or p.endswith('/engine-product/docs/development/ENGINE-PLAN.json') or p.endswith('/engine-product/docs/development/ENGINE-CHECKLIST.md'),p
checks={}
paths={
    'surface':('artifacts/engine-functional/N08/ui-stable-shell/run-eFJiC9/result.json',3),
    'capacity':('artifacts/engine-functional/R16/paint-storage-capacity/run-CqlnPb/result.json',3),
    'resize':('artifacts/engine-functional/R16/paint-resize/run-iJRo27/result.json',5),
    'observerParity':('artifacts/engine-functional/N08/studio-bounded-observer/run-Htfe7P/result.json',1),
    'ordinary':(sys.argv[1],1),
}
for name,(p,count) in paths.items():
    path=Path(p).resolve();r=bind(path)
    assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases']),name
    assert r['failures']==r['skips']==r['changedInputs']==[],name
    verify(r['hashes']);verify(r['artifactHashes']);checks[name]=str(path)
ordinary=read(checks['ordinary']);detail=ordinary['cases'][0]['details']
assert detail['cycles']==3 and detail['frames']==360 and detail['staticPixelPairs']==6 and detail['originalAssertions']==40
assert detail['controlledWriteMs']>=190
verify(baseline['hashes'],True)
failure_path=ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-y4_96ra3/result.json';failure=bind(failure_path)
assert failure['status']=='INCOMPLETE_OR_FAILED' and len(failure['windows'])==1
assert failure['windows'][0]['numeric']['status']=='FAIL_SCOPED_MEMORY_CHECKS' and failure['notRunRepetitions']==[2,3]
for p in [Path(__file__).resolve(),ROOT/'docs/development/contracts/N08-UI-STABLE-SHELL.json']:hashes[str(p)]=sha(p)
out=Path(tempfile.mkdtemp(prefix='ui-stable-shell-integration-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-stable-shell-integration/1',status='INTEGRATED_STUDIO_NUMERIC_PENDING',qualification='NOT_RUN',candidate=str(candidate_path),checks=checks,
    sourceChanges=changed,changedBundles=changed_bundles,addedRendererChunks=added,removedRendererChunks=removed,
    unchangedBundleCount=sum(a[p]==b[p] for p in a.keys()&b.keys()),historicalSourceBindings=historical,
    controlNumeric=prior['controlNumeric'],controlEvidenceReused=True,newControlCapture=False,priorIntegration=str(prior_path),
    rejectedCssExperiments=str(baseline_path),preservedNumericFailure=str(failure_path),hashes=hashes,
    limitations=['Only addressed UI semantic/fill nodes now remain attached; canvases still swap after successful staging. No full GPU-growth attribution.',
    'Actual original three-lifetime ordinary bootstrap, controlled asynchronous write, audio and pixel assertions pass. Unchanged 39-lifetime numeric matrix remains required.',
    'Native MCP evidence reused only for unchanged executable/control bundles and fixture scope. Renderer and documentation mirrors are explicitly excluded from binary equivalence.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],sourceChanges=changed,unchangedBundles=result['unchangedBundleCount'])))
