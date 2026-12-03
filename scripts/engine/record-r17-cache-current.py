"""Record current cache construction and unchanged original latency regression."""
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))
def verify(data):
    for mapping in ('hashes', 'artifactHashes'):
        for path, expected in data.get(mapping, {}).items():
            assert sha(path) == expected, path
def gate(path, count):
    data = read(path)
    assert data['status'] == 'PASS' and len(data['cases']) == count
    assert all(case['status'] == 'PASS' for case in data['cases'])
    assert data['failures'] == data['skips'] == data['changedInputs'] == []
    verify(data)
    return dict(**ref(path), cases=count, scope=data['scope'])

assert len(sys.argv) == 4, 'Pass source measurement, current type/lint and architecture receipts'
source_measurement, types_path, architecture = sys.argv[1:]
source = read(source_measurement)
assert source['status'] == 'RECORDED_AND_SOURCE_VERIFIED'
assert source['warmSamples'] == 48 and source['measuredSamples'] == 144 and source['semanticJourneys'] == 72
verify(source)
types = read(types_path)
assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0
assert 'scripts/engine/check-r17-cache-ownership.ts' in types['roots']
verify(types)
paths = {
    'ownership': ('artifacts/engine-functional/R17/P88-01-cache-ownership/run-wiDb0U/result.json', 9),
    'lifecycle': ('artifacts/engine-functional/R17/P88-01-managed-cache-lifecycle/run-XP0udr/result.json', 11),
    'composition': ('artifacts/engine-functional/R17/P88-01-cache-composition/run-sOFG2x/result.json', 2),
    'workingCancellation': ('artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-bwvijc/result.json', 2),
    'sourceParity': (source['functionalParity']['receipt'], 4),
    'bundledParity': ('artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-7HkMz6/result.json', 4),
    'architecture': (architecture, 4),
}
support = {name: gate(path, count) for name, (path, count) in paths.items()}
support['typeLint'] = ref(types_path)
bundled = read(paths['bundledParity'][0])
bundle_raw = next(p for p in bundled['artifactHashes'] if p.endswith('raw-samples.json'))
metrics = []
for entry, path in [('source', source['raw']['receipt']), ('bundled', bundle_raw)]:
    samples = read(path)['samples']
    assert len(samples) == 192 and all(s['status'] == 'PASS' for s in samples)
    for preset in ['2d', '3d', 'mixed']:
        for mode in ['human', 'ai']:
            selected = [s for s in samples if s['preset'] == preset and s['path'] == mode]
            assert sum(s['phase'] == 'warm' for s in selected) == 8
            measured = [s for s in selected if s['phase'] == 'measured']
            assert len(measured) == 24
            values = sorted(s['ms'] for s in measured)
            assert all(math.isfinite(v) and v >= 0 for v in values)
            p95 = values[math.ceil(.95 * len(values)) - 1]
            metrics.append(dict(entry=entry, preset=preset, mode=mode, samples=24,
                                p50Ms=values[11], p95Ms=p95, maxMs=values[-1],
                                exceedances=sum(v > 1000 for v in values), budgetMs=1000,
                                status='PASS' if p95 <= 1000 else 'FAIL'))

baseline_path = 'artifacts/engine-functional/R17/P88-01-cache-ownership/run-PElDsC/result.json'
baseline = read(baseline_path)
assert len(baseline['cases']) == 9 and len(baseline['failures']) == 4 and not baseline['changedInputs']
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(Path(baseline_path).parent / snapshot) == baseline['hashes'][original]
for p, expected in baseline['artifactHashes'].items(): assert sha(p) == expected
assert set(c['id'] for c in baseline['cases']) == set(c['id'] for c in read(paths['ownership'][0])['cases'])
launch_path = 'artifacts/engine-functional/r17-bundled-authoring-control/prepared-FoftP4/launch.json'
launch = read(launch_path)
for p, h in {**launch['hashes'], **launch['sources']}.items(): assert sha(p) == h

base = ROOT / 'artifacts/engine-functional/r17-cache-current-record'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
cache_snapshots = []
for entry, directory in [('source', Path(source_measurement).parent / 'owned-service'), ('bundled', Path(launch['env']['AIGAME_COMPUTE_SERVICE_DIRECTORY']))]:
    markers = list((ROOT / directory).glob('fp-node-code-*/.status.json'))
    assert len(markers) == 1
    marker = markers[0]
    receipt = read(marker)
    assert receipt['available'] and receipt['retention'] == 'WITHIN_BUDGET'
    assert receipt['activeProducers'] == 0 and not receipt['maintenance']
    files = [p for p in (marker.parent / 'data').rglob('*') if p.is_file()]
    assert all(not p.is_symlink() and p.stat().st_nlink == 1 for p in files)
    assert len(files) == receipt['retainedFiles'] <= 1024
    assert 0 < sum(p.stat().st_size for p in files) == receipt['retainedBytes'] <= 8388608
    copied = out / f'{entry}-cache-status.json'; copied.write_bytes(marker.read_bytes())
    cache_snapshots.append(dict(entry=entry, receipt=ref(copied), files=len(files), bytes=receipt['retainedBytes'], hits='NOT_INSTRUMENTED', transientWrites='NOT_ENFORCED'))

protected = {p: sha(p) for p in ['docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/design/R17-MANAGED-NATIVE-COMPILE-CACHE-v1.json']}
record = dict(identity='r17-managed-cache-current/1', status='SCOPED_FUNCTIONAL_AND_ORIGINAL_REGRESSION_RECORDED',
              productChange='Reject multiply linked ownership, pending/status metadata and native cache files before reuse, writes or pruning. Source bytes and ordinary preview approval semantics are unchanged.',
              verification=support, preservedFailureBaseline=ref(baseline_path), sourceMeasurement=ref(source_measurement), bundledLaunch=ref(launch_path),
              raw=[ref(source['raw']['receipt']), ref(bundle_raw)], metrics=metrics,
              originalLatencyRegression='FAIL' if any(m['status'] == 'FAIL' for m in metrics) else 'PASS',
              caches=cache_snapshots, protected=protected,
              limits=['Original 8 warm/24 measured regression only, not policy-v2 three independent runs of 100 samples per semantic class.', 'Parent RSS samples are not complete coherent process-tree peaks; actual child RSS qualification remains NOT_RUN.', 'No cache-hit measurement, transient disk hard quota, UI window/GPU or R18 integrated qualification.', 'Link checks cover existing hardlinks and junctions and marker changes; this is not a claim of immunity to arbitrary concurrent filesystem replacement.'],
              next=['Freeze and implement current v2 latency and process-tree measurement profiles before full performance qualification.', 'Continue R16 current host/SDK, complete GPU timing and bounded memory evidence, retaining deferred second audio output.', 'Complete remaining R17 descriptor/schema and build/replay/test admission, then R18 under formal dependencies.'],
              qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48))
(out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
record['previousCurrentRecord'] = status['currentManagedNativeCache']
(out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status['currentManagedNativeCache'] = ref(out / 'record.json')
status['next'][0] = 'Managed cache source composition, ownership/link rejection, lifecycle and ordinary bundled 72-change parity are recorded in currentManagedNativeCache. Preserve original raw latency outcomes; implement independent policy-v2 latency profiles and actual coherent control/child RSS qualification. Earlier probe-only claims and failures remain historical.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
assert all(sha(p) == h for p, h in protected.items())
print(json.dumps(dict(record=str(out / 'record.json'), originalLatencyRegression=record['originalLatencyRegression'], metrics=metrics, qualification='NOT_RUN', formalProgress='33/48')))
