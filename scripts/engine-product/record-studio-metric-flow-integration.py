"""Bind ordinary metric layout, exact pixels and observed layout work."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
hashes,cached,historical={},{},[]


def sha(p):
    p=str(Path(p).resolve())
    if p not in cached:
        with Path(p).open('rb') as stream:cached[p]=hashlib.file_digest(stream,'sha256').hexdigest()
    return cached[p]


def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)


baseline_path=ROOT/'artifacts/engine-product/N08/metric-flow-before-nplucvtt/result.json'
baseline=bind(baseline_path);old_sources={str(Path(v['source']).resolve()):v for v in baseline['files'].values()}
for old in old_sources.values():assert sha(old['snapshot'])==old['sha256']


def verify(rows,previous=False):
    for p,expected in rows.items():
        target=str(Path(p).resolve());old=old_sources.get(target)
        if previous and old and expected==old['sha256']:
            hashes[old['snapshot']]=expected
            binding=dict(source=target,snapshot=old['snapshot'],sha256=expected)
            if binding not in historical:historical.append(binding)
        else:
            assert sha(target)==expected,target;hashes[target]=expected


prior_path=ROOT/'artifacts/engine-product/N08/ui-glyph-raster-integration-2_wyq860/result.json';prior=bind(prior_path)
assert prior['status']=='INTEGRATED_STUDIO_NUMERIC_PENDING';verify(prior['hashes'],True)
candidate_path,ordinary_path,pixel_path=[Path(p).resolve() for p in sys.argv[1:4]]
candidate,old_candidate=bind(candidate_path),bind(prior['candidate'])
for field in ['sources','binaries','fixture']:verify(candidate[field])
changed=sorted(p for p in old_candidate['sources'].keys()&candidate['sources'].keys() if old_candidate['sources'][p]!=candidate['sources'][p])
assert changed==sorted(old_sources),changed
bundles=lambda c:{Path(p).relative_to(c['appRoot']).as_posix():h for p,h in c['binaries'].items()}
a,b=bundles(old_candidate),bundles(candidate)
changed_bundles=sorted(p for p in a.keys()&b.keys() if a[p]!=b[p]);added,removed=sorted(b.keys()-a.keys()),sorted(a.keys()-b.keys())
for p in changed_bundles+added+removed:
    assert p.startswith('dist/electron/renderer/') or p.endswith('/engine-product/docs/development/ENGINE-PLAN.json') or p.endswith('/engine-product/docs/development/ENGINE-CHECKLIST.md'),p
paths={
    'surface':(prior['checks']['surface'],4),'capacity':(prior['checks']['capacity'],3),'resize':(prior['checks']['resize'],5),
    'observerParity':(ROOT/'artifacts/engine-functional/N08/studio-bounded-observer/run-clDAEc/result.json',1),
    'ordinary':(ordinary_path,1),
    'neutral':(ROOT/'artifacts/engine-functional/N08/studio-metric-flow/run-M2bZeA/result.json',1),
    'layoutWork':(ROOT/'artifacts/engine-functional/N08/studio-metric-flow-work/run-Od1ZZo/result.json',1),
}
checks={}
for name,(path,count) in paths.items():
    path=Path(path).resolve();gate=bind(path)
    assert gate['status']=='PASS' and len(gate['cases'])==count and all(c['status']=='PASS' for c in gate['cases'])
    assert gate['failures']==gate['skips']==gate['changedInputs']==[]
    verify(gate['hashes'],name in ['neutral','layoutWork']);verify(gate['artifactHashes'],name in ['neutral','layoutWork']);checks[name]=str(path)
detail=read(ordinary_path)['cases'][0]['details']
assert (detail['cycles'],detail['frames'],detail['staticPixelPairs'],detail['originalAssertions'],detail['fullWindowReferencePairs'])==(3,360,6,40,3)
assert detail['controlledWriteMs']>=190
for cycle,dpi in enumerate([1.5,2,1]):
    raw=Path(detail['receipt']).parent;cards=bind(raw/f'metric-flow-{cycle}.json');geometry=bind(raw/f'summary-{cycle}-geometry.json')
    assert len(cards)==4 and all(c['display']=='block' and c['contentDisplay']=='flex' and c['direction']=='column' and c['minWidth']=='min-content' and c['gap']=='7px' and c['children']==2 and c['contain']=='layout paint' and c['radius']=='0px' for c in cards)
    assert geometry['dpi']==dpi and len(geometry['before'])==12 and geometry['before']==geometry['after']
pixels=bind(pixel_path)
assert pixels['status']=='PIXEL_PARITY_PASS_TRACE_REVIEW_REQUIRED' and len(pixels['comparisons'])==3
assert all(c['rgbaEqual'] and c['geometryEqual'] and c['changedPixels']==0 for c in pixels['comparisons']);verify(pixels['hashes'])
neutral=bind(read(checks['neutral'])['cases'][0]['details']['receipt'])
assert len(neutral['rows'])==36 and all(r['geometryEqual'] and r['rgbaEqual'] and r['referenceGeometryEqual'] and r['referenceRgbaEqual'] for r in neutral['rows'])
work=read(checks['layoutWork'])['cases'][0]['details']['rows']
assert [r['mode'] for r in work]==['grid','flow','flow','grid'] and all(r['layoutCount']==120 for r in work)
assert [r['grids'] for r in work]==[5,1,1,5]
grid_counts=[r['types']['blink::GridSizingTrackCollection']['count'] for r in work if r['mode']=='grid']
flow_counts=[r['types']['blink::GridSizingTrackCollection']['count'] for r in work if r['mode']=='flow']
assert min(grid_counts)>max(flow_counts)
failures=[ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-f4zl1l1q/result.json',
    ROOT/'artifacts/engine-functional/N08/studio-metric-flex/run-gWQ4wb/result.json',
    ROOT/'artifacts/engine-product/N08/metric-flex-rejected-gxm8qlg3/result.json',
    ROOT/'artifacts/engine-functional/N08/studio-metric-flow-workbench/run-By81Jg/result.json']
for p in failures:bind(p)
assert read(failures[0])['status']=='INCOMPLETE_OR_FAILED' and read(failures[1])['status']==read(failures[3])['status']=='FAIL'
for name in ['N08-STUDIO-METRIC-FLOW.json','N08-STUDIO-METRIC-FLOW-WORK.json']:bind(ROOT/'docs/development/contracts'/name)
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='studio-metric-flow-integration-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='studio-metric-flow-integration/1',status='INTEGRATED_STUDIO_NUMERIC_PENDING',qualification='NOT_RUN',candidate=str(candidate_path),
    checks=checks,pixelReview=str(pixel_path),layoutWork=work,sourceChanges=changed,changedBundles=changed_bundles,addedRendererChunks=added,removedRendererChunks=removed,
    unchangedBundleCount=sum(a[p]==b[p] for p in a.keys()&b.keys()),historicalSourceBindings=historical,priorIntegration=str(prior_path),
    controlNumeric=prior['controlNumeric'],controlEvidenceReused=True,newControlCapture=False,reusedUnchangedChecks=['surface','capacity','resize'],
    preservedFailures=[str(p) for p in failures],hashes=hashes,
    limitations=['The fixed forced-layout diagnostic observes lower grid-track object counts, not total private bytes or ordinary-frame CPU qualification.',
        'All 36 neutral width/DPI/text comparisons and actual ordinary full-window/semantic geometry references match exactly; original forty assertions remain.',
        'Original ordinary fixture is 20 text rows/24 UI nodes, separate from the 200-node surface check.',
        'Only Workbench markup and metric CSS changed; renderer needs new untraced numeric qualification. Listening remains deferred.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],sourceChanges=changed,unchangedBundles=result['unchangedBundleCount'],gridTrackObjects=grid_counts,flowTrackObjects=flow_counts)))
