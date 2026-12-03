"""Bind finite empty-canvas reuse and current ordinary evidence before numeric work."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
hashes={}


def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p)
    return json.loads(p.read_text(encoding='utf8'))


contract_path=ROOT/'docs/development/contracts/N08-UI-CANVAS-POOL.json';contract=bind(contract_path)
baseline=bind(contract['baseline']);assert sha(baseline['snapshot'])==baseline['sha256']
prior_path=ROOT/'artifacts/engine-product/N08/studio-metric-flow-integration-_ljhtr8y/result.json';prior=bind(prior_path)
assert prior['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING'
historical=list(prior['historicalSourceBindings'])+[dict(source=baseline['source'],snapshot=baseline['snapshot'],sha256=baseline['sha256'])]


def verify(bindings,previous=False):
    for p,h in bindings.items():
        target=Path(p)
        if previous and sha(target)!=h:
            row=next((r for r in historical if Path(r.get('source',r.get('original'))).resolve()==target.resolve() and r['sha256']==h),None)
            assert row,p
            target=Path(row['snapshot'])
        assert sha(target)==h,p
        hashes[str(target.resolve())]=h


verify(prior['hashes'],True)
candidate_path=ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-IDH3pg/candidate.json'
candidate,old=bind(candidate_path),bind(prior['candidate'])
for key in ['sources','binaries','fixture']:verify(candidate[key])
changed=sorted(p for p in old['sources'].keys()&candidate['sources'].keys() if old['sources'][p]!=candidate['sources'][p])
assert changed==[str(ROOT/'studio/electron/renderer/native-ui-surface-v2.ts')]
added_sources=sorted(p for p in candidate['sources'].keys()-old['sources'].keys() if not Path(p).is_relative_to(ROOT/'artifacts'))
assert added_sources==[str(ROOT/'studio/electron/renderer/native-ui-canvas-pool-v2.ts')]
bundle=lambda c:{Path(p).relative_to(c['appRoot']).as_posix():h for p,h in c['binaries'].items()}
a,b=bundle(old),bundle(candidate)
changed_bundles=sorted(p for p in a.keys()&b.keys() if a[p]!=b[p]);added=sorted(b.keys()-a.keys());removed=sorted(a.keys()-b.keys())
for p in changed_bundles+added+removed:
    assert p.startswith('dist/electron/renderer/') or p.endswith('/engine-product/docs/development/ENGINE-PLAN.json') or p.endswith('/engine-product/docs/development/ENGINE-CHECKLIST.md'),p
paths={
    'surface':('N08/ui-glyph-raster/run-6OjNRa',4),
    'capacity':('R16/paint-storage-capacity/run-3vRw6P',3),
    'resize':('R16/paint-resize/run-NDXQGI',5),
    'pool':('N08/ui-canvas-pool/run-RTkrZN',4),
    'observerParity':('N08/studio-bounded-observer/run-b2lUm0',1),
    'ordinary':('N08/ui-canvas-pool-workbench/run-XYv75S',1),
}
checks={}
for name,(relative,count) in paths.items():
    path=ROOT/'artifacts/engine-functional'/relative/'result.json';gate=bind(path)
    assert gate['status']=='PASS' and len(gate['cases'])==count and all(c['status']=='PASS' for c in gate['cases'])
    assert gate['failures']==gate['skips']==gate['changedInputs']==[]
    verify(gate['hashes']);verify(gate['artifactHashes']);checks[name]=str(path)
detail=bind(checks['ordinary'])['cases'][0]['details']
assert (detail['cycles'],detail['frames'],detail['staticPixelPairs'],detail['originalAssertions'])==(3,360,6,40)
assert detail['controlledWriteMs']>=190 and detail['productCanvasContexts']==44
ordinary=bind(Path(detail['receipt']).parent/'canvas-pool-summary.json')
assert ordinary['status']=='OBSERVED_REUSE' and len(ordinary['poolRows'])==3
for row in ordinary['poolRows']:
    assert row['closed']['contexts']==44 and row['closed']['identityErrors']==0
    assert all(c['collected'] or not c['connected'] and c['width']==c['height']==0 for c in row['closed']['canvases'])
pool_gate=bind(checks['pool']);pool_case=bind(pool_gate['cases'][3]['details']['receipt'])
assert pool_case['lifetimes']==9 and pool_case['comparisons']==27 and pool_case['created']==dict(baseline=144,candidate=16)
failure_path=ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-oqonewji/result.json'
assert bind(failure_path)['status']=='INCOMPLETE_OR_FAILED'
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='ui-canvas-pool-integration-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-canvas-pool-integration/1',status='INTEGRATED_STUDIO_NUMERIC_PENDING',qualification='NOT_RUN',
    candidate=str(candidate_path),checks=checks,sourceChanges=changed,addedSources=added_sources,
    changedBundles=changed_bundles,addedRendererChunks=added,removedRendererChunks=removed,
    unchangedBundleCount=sum(a[p]==b[p] for p in a.keys()&b.keys()),historicalSourceBindings=historical,
    priorIntegration=str(prior_path),controlNumeric=prior['controlNumeric'],controlEvidenceReused=True,newControlCapture=False,
    preservedFailures=[str(failure_path)],ordinaryContexts=[r['closed']['contexts'] for r in ordinary['poolRows']],
    neutralCreated=pool_case['created'],hashes=hashes,
    limitations=[
        'Document-local empty shells retain at most 64 default 2D contexts; zero dimensions bound requested idle pixel storage, not browser/driver allocations.',
        'Three ordinary lifetimes observed the same 44 canvas/context identities with no new product contexts after the first lifetime and all dimensions zero after Stop.',
        'Controlled contextlost signals verify pool retirement only; they are not a physical device-loss qualification.',
        'Original 20-row/24-node ordinary fixture, audio32, 360 frames/six pairs/forty assertions unchanged; separate original surface checks cover 200 nodes.',
        'Original full untraced numeric matrix remains required. Prior memory failure and owner-deferred hearing stay in force. No installation/publication.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],contexts=result['ordinaryContexts'],unchangedBundles=result['unchangedBundleCount'])))
