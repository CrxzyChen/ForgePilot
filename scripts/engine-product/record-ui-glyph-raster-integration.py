"""Bind glyph-only CPU raster, real entry/provider checks and unchanged controls."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hashes, cached, historical = {}, {}, []


def sha(p):
    p = str(Path(p).resolve())
    if p not in cached:
        with Path(p).open('rb') as stream:
            cached[p] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cached[p]


def bind(p):
    p = Path(p).resolve()
    hashes[str(p)] = sha(p)
    return read(p)


baseline_path = ROOT/'artifacts/engine-product/N08/ui-text-raster-before-jn8vmly4/result.json'
baseline = bind(baseline_path)
old_sources = {str(Path(v['source']).resolve()): v for v in baseline['files'].values()}
for item in old_sources.values():
    assert sha(item['snapshot']) == item['sha256']


def verify(rows, previous=False):
    for p, expected in rows.items():
        target = str(Path(p).resolve())
        old = old_sources.get(target)
        if previous and old and expected == old['sha256']:
            hashes[old['snapshot']] = expected
            binding = dict(source=target, snapshot=old['snapshot'], sha256=expected)
            if binding not in historical:
                historical.append(binding)
        else:
            assert sha(target) == expected, target
            hashes[target] = expected


prior_path = ROOT/'artifacts/engine-product/N08/studio-card-clip-integration-88jm0f4x/result.json'
prior = bind(prior_path)
assert prior['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
verify(prior['hashes'], True)
candidate_path, ordinary_path, provider_path = [Path(p).resolve() for p in sys.argv[1:4]]
candidate, old_candidate = bind(candidate_path), bind(prior['candidate'])
for field in ['sources', 'binaries', 'fixture']:
    verify(candidate[field])
changed = sorted(p for p in old_candidate['sources'].keys() & candidate['sources'].keys() if old_candidate['sources'][p] != candidate['sources'][p])
assert changed == [str(ROOT/'studio/electron/renderer/native-ui-glyph-cache-v2.ts')], changed
bundles = lambda c: {Path(p).relative_to(c['appRoot']).as_posix(): h for p, h in c['binaries'].items()}
a, b = bundles(old_candidate), bundles(candidate)
changed_bundles = sorted(p for p in a.keys() & b.keys() if a[p] != b[p])
added, removed = sorted(b.keys()-a.keys()), sorted(a.keys()-b.keys())
for p in changed_bundles + added + removed:
    assert p.startswith('dist/electron/renderer/') or p.endswith('/engine-product/docs/development/ENGINE-PLAN.json') or p.endswith('/engine-product/docs/development/ENGINE-CHECKLIST.md'), p
paths = {
    'surface': (ROOT/'artifacts/engine-functional/N08/ui-glyph-raster/run-mViRLk/result.json', 4),
    'capacity': (ROOT/'artifacts/engine-functional/R16/paint-storage-capacity/run-f8grgU/result.json', 3),
    'resize': (ROOT/'artifacts/engine-functional/R16/paint-resize/run-bD5ASz/result.json', 5),
    'observerParity': (ROOT/'artifacts/engine-functional/N08/studio-bounded-observer/run-eJA1tN/result.json', 1),
    'ordinary': (ordinary_path, 1),
}
checks = {}
for name, (path, count) in paths.items():
    gate = bind(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == count and all(c['status'] == 'PASS' for c in gate['cases'])
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    verify(gate['hashes']); verify(gate['artifactHashes'])
    checks[name] = str(path)
detail = read(ordinary_path)['cases'][0]['details']
assert detail['cycles']==3 and detail['frames']==360 and detail['staticPixelPairs']==6
assert detail['originalAssertions']==40 and detail['controlledWriteMs']>=190
assert detail['providerDumps']==6 and detail['semanticRows']==20
providers = bind(provider_path)
assert providers['identity']=='ui-glyph-raster-provider-analysis/1' and providers['status']=='ANALYZED_DIAGNOSTIC'
assert len(providers['samples'])==6
assert [(s['cycle'],s['phase'],s['dpi']) for s in providers['samples']]==[(c,p,[1.5,2,1][c]) for c in range(3) for p in ['before-close','after-close']]
verify(providers['hashes'])
resources = []
for sample in providers['samples']:
    groups = [g for g in sample['gpuImageGroups'] if any(label.startswith('CanvasResourceRaster') for label in g['childDebugLabels'])]
    resources.append(dict(cycle=sample['cycle'],phase=sample['phase'],dpi=sample['dpi'],canvasRasterImages=sum(g['count'] for g in groups),
        canvasRasterBytes=sum(g['sizeBytes'] for g in groups) if all(g['sizeBytes'] is not None for g in groups) else None,
        gpuPrivateMiB=sample['roles']['GPU']['nativeBoundaryPrivateMiB']))
failures = [
    ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-1lcy3ujx/result.json',
    ROOT/'artifacts/engine-functional/N08/ui-text-raster-workbench/run-VL71nS/result.json',
    ROOT/'artifacts/engine-functional/N08/ui-text-raster-workbench/run-XGbY3b/result.json',
    ROOT/'artifacts/engine-functional/N08/ui-text-raster-workbench/run-Z8qVKE/result.json',
    ROOT/'artifacts/engine-product/N08/ui-text-raster-rejected-xkcnot1w/result.json',
    ROOT/'artifacts/engine-product/N08/studio-observer-async-workbench-cNb4wW/pixel-review.json',
    ROOT/'artifacts/engine-product/N08/ui-text-raster-check-method-oy8myom5/process.json',
]
for path in failures:
    bind(path)
assert read(failures[0])['status']=='INCOMPLETE_OR_FAILED'
assert all(read(p)['status']=='FAIL' for p in failures[1:4])
contract = ROOT/'docs/development/contracts/N08-UI-GLYPH-RASTER.json'
bind(contract)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='ui-glyph-raster-integration-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='ui-glyph-raster-integration/1',status='INTEGRATED_STUDIO_NUMERIC_PENDING',qualification='NOT_RUN',
    candidate=str(candidate_path),checks=checks,providerAnalysis=str(provider_path),providerResources=resources,
    sourceChanges=changed,changedBundles=changed_bundles,addedRendererChunks=added,removedRendererChunks=removed,
    unchangedBundleCount=sum(a[p]==b[p] for p in a.keys()&b.keys()),historicalSourceBindings=historical,
    priorIntegration=str(prior_path),controlNumeric=prior['controlNumeric'],controlEvidenceReused=True,newControlCapture=False,
    preservedFailures=[str(p) for p in failures],hashes=hashes,
    limitations=['Only glyph scratch requests CPU raster; all HTML leaf canvases retain their original context. Shared images/compositor and GPU usage remain. Providers are measured, not inferred from the hint.',
        'The ordinary fixture contains 20 text rows and 24 semantic nodes, despite its inherited UI200 label. Separate surface checks cover 200 nodes. Original forty ordinary assertions remain unchanged.',
        'Provider traces and controlled writer delay are diagnostic only. A separate untraced full numeric matrix is required; CPU/GPU/full-frame timing remains N08-02.',
        'The broader two-module experiment was rejected for actual ordinary pixel differences at all three DPI values. Its observation errors and preparation failure remain failures. Prior numeric failure and owner listening deferral remain.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],sourceChanges=changed,unchangedBundles=result['unchangedBundleCount'],providers=resources)))
