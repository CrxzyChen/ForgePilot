"""Bind rectangular card containment to the ordinary candidate and evidence."""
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


baseline_path = ROOT/'artifacts/engine-product/N08/card-clip-before-ianie485/result.json'
baseline = bind(baseline_path)
style, snapshot = Path(baseline['source']).resolve(), Path(baseline['snapshot']).resolve()
assert sha(snapshot) == baseline['hashes'][str(snapshot)]
added_rule = '  /* These unpainted metric cells need rectangular containment, not a rounded\n     clip path rebuilt with each changing value. */\n  border-radius: 0;\n'
current = style.read_text(encoding='utf8')
assert current.count(added_rule) == 1
assert current.replace(added_rule, '') == snapshot.read_text(encoding='utf8')


def verify(rows, old_style=False):
    for p, expected in rows.items():
        target = Path(p).resolve()
        if old_style and target == style and expected == sha(snapshot):
            hashes[str(snapshot)] = expected
            binding = dict(source=str(style), snapshot=str(snapshot), sha256=expected)
            if binding not in historical:
                historical.append(binding)
            continue
        assert sha(target) == expected, str(target)
        hashes[str(target)] = expected


prior_path = ROOT/'artifacts/engine-product/N08/ui-stable-shell-integration-8ugnq0iu/result.json'
prior = bind(prior_path)
assert prior['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
verify(prior['hashes'], True)
candidate_path = Path(sys.argv[1]).resolve()
ordinary_path, parity_path = [Path(p).resolve() for p in sys.argv[2:4]]
candidate, old = bind(candidate_path), bind(prior['candidate'])
for field in ['sources', 'binaries', 'fixture']:
    verify(candidate[field])
changed = sorted(p for p in old['sources'].keys() & candidate['sources'].keys() if old['sources'][p] != candidate['sources'][p])
assert changed == [str(style)], changed
bundles = lambda c: {Path(p).relative_to(c['appRoot']).as_posix(): h for p, h in c['binaries'].items()}
a, b = bundles(old), bundles(candidate)
changed_bundles = sorted(p for p in a.keys() & b.keys() if a[p] != b[p])
added, removed = sorted(b.keys()-a.keys()), sorted(a.keys()-b.keys())
for p in changed_bundles + added + removed:
    assert p.startswith('dist/electron/renderer/') or p.endswith('/engine-product/docs/development/ENGINE-PLAN.json') or p.endswith('/engine-product/docs/development/ENGINE-CHECKLIST.md'), p
checks = {}
paths = {
    'surface': (prior['checks']['surface'], 3),
    'capacity': (prior['checks']['capacity'], 3),
    'resize': (prior['checks']['resize'], 5),
    'observerParity': (parity_path, 1),
    'ordinary': (ordinary_path, 1),
    'clipCommands': (ROOT/'artifacts/engine-functional/N08/studio-card-clip-commands/run-ID223G/result.json', 1),
    'cssExperiment': (ROOT/'artifacts/engine-functional/N08/studio-card-clip/run-oSW0ie/result.json', 1),
}
for name, (path, count) in paths.items():
    path = Path(path).resolve()
    gate = bind(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == count and all(c['status'] == 'PASS' for c in gate['cases'])
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    verify(gate['hashes'], name in ['clipCommands', 'cssExperiment'])
    verify(gate['artifactHashes'], name in ['clipCommands', 'cssExperiment'])
    checks[name] = str(path)
details = read(ordinary_path)['cases'][0]['details']
assert details['cycles'] == 3 and details['frames'] == 360 and details['staticPixelPairs'] == 6 and details['originalAssertions'] == 40 and details['controlledWriteMs'] >= 190
ordinary_raw = Path(details['receipt']).parent
for cycle in range(3):
    observed = bind(ordinary_raw/f'card-clip-{cycle}.json')
    assert observed['dpi'] == [1.5, 2, 1][cycle] and len(observed['cards']) == 4
    assert all(c == dict(radius='0px', contain='layout paint', background='rgba(0, 0, 0, 0)', borderWidth='0px', borderStyle='none') for c in observed['cards'])
pixel_path = ROOT/'artifacts/engine-product/N08/studio-css-experiment-review-uqiui1bo/result.json'
pixels = bind(pixel_path)
assert pixels['status'] == 'PIXEL_PARITY_PASS_TRACE_REVIEW_REQUIRED'
assert len(pixels['comparisons']) == 3 and all(c['rgbaEqual'] and c['geometryEqual'] and c['changedPixels'] == 0 for c in pixels['comparisons'])
verify(pixels['hashes'], True)
mechanism = read(checks['clipCommands'])['cases'][0]['details']['rows']
assert [r['dpi'] for r in mechanism] == [1, 1.5, 2]
for row in mechanism:
    before, after = row['arms']
    assert before['counts']['clipRRect'] == 4 and after['counts'].get('clipRRect', 0) == 0
    assert after['counts']['clipRect'] == before['counts']['clipRect'] + 4
    assert before['counts']['drawTextBlob'] == after['counts']['drawTextBlob'] == 8
failure_path = ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-hbghnpxk/result.json'
failure = bind(failure_path)
assert failure['status'] == 'INCOMPLETE_OR_FAILED' and len(failure['windows']) == 3
assert failure['windows'][2]['numeric']['status'] == 'FAIL_SCOPED_MEMORY_CHECKS' and failure['notRunRepetitions'] == []
contract_path = ROOT/'docs/development/contracts/N08-STUDIO-CARD-CLIP-INTEGRATION.json'
contract = bind(contract_path)
for failure_file in contract['preservedFailures']:
    bind(ROOT/failure_file)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='studio-card-clip-integration-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-card-clip-integration/1', status='INTEGRATED_STUDIO_NUMERIC_PENDING', qualification='NOT_RUN',
    candidate=str(candidate_path), checks=checks, pixelReview=str(pixel_path), sourceChanges=changed,
    changedBundles=changed_bundles, addedRendererChunks=added, removedRendererChunks=removed,
    unchangedBundleCount=sum(a[p] == b[p] for p in a.keys() & b.keys()), historicalSourceBindings=historical,
    priorIntegration=str(prior_path), controlNumeric=prior['controlNumeric'], controlEvidenceReused=True, newControlCapture=False,
    preservedNumericFailure=str(failure_path), hashes=hashes,
    limitations=['The neutral command log proves replacement of rounded clipping, not total OS allocation savings.',
        'Actual current ordinary entry proves all four cards use rectangular paint containment without injected CSS.',
        'Prior control evidence is reused only for unchanged control/runtime executables and fixture scope; the renderer needs fresh numeric qualification.',
        'All prior failed windows, failed preparations and rejected CSS experiments remain failures. Hearing remains deferred.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], sourceChanges=changed, unchangedBundles=result['unchangedBundleCount'])))
