"""Verify explicit test-owned ImageData disposal without qualifying the RSS failure."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()

base = Path('artifacts/engine-functional/r16-studio-readback-release-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-studio-readback-release-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}
try:
    prior_path, current_path, audit_path = map(Path, sys.argv[1:4])
    prior, current, audit = map(read, [prior_path, current_path, audit_path])
    assert prior['status'] == 'FAIL' and len(prior['failures']) == 1
    assert current['cases'][0]['status'] == 'PASS'
    assert audit['status'] == 'PASS' and len(audit['cases']) == 7
    for gate in [prior, current]:
        assert not gate['changedInputs'] and not gate['skips']
        for p, h in (gate['hashes'] | gate['artifactHashes']).items():
            assert sha(p) == h, p
            report['hashes'][p] = h
    for p, h in audit['hashes'].items():
        assert sha(p) == h, p
        report['hashes'][p] = h
    assert str(current_path) in audit['hashes']
    old_root = next(Path(p).parent for p in prior['artifactHashes'] if p.endswith('workbench-result.json'))
    root = Path(current['cases'][0]['details']['receipt']).parent
    expected = (old_root / 'probe.mjs').read_text(encoding='utf8')
    expected = expected.replace(json.dumps(str(old_root))[1:-1], json.dumps(str(root))[1:-1])
    original = 'for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;'
    released = "for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;const measuredBytes=bytes.byteLength;bytes.buffer.transfer(0);if(bytes.byteLength!==0)throw Error('UI_OBSERVER_READBACK_NOT_RELEASED');const accounting=window.ui2ReadbackAccounting??={reads:0,releasedBytes:0};accounting.reads++;accounting.releasedBytes+=measuredBytes;"
    assert expected.count(original) == 1
    expected = expected.replace(original, released)
    original_sample = 'const sample={liveHeap,closedHeap,'
    recorded_sample = "const observerReadbackAccounting=await js('window.ui2ReadbackAccounting');assert(observerReadbackAccounting.reads>=(cycle+1)*121&&observerReadbackAccounting.releasedBytes>0);const sample={observerReadbackAccounting,liveHeap,closedHeap,"
    assert expected.count(original_sample) == 1
    expected = expected.replace(original_sample, recorded_sample).replace(
        'Six-cycle fixed Electron-before-CDP static capture-order control with compact-publication telemetry and precise unforced heap counters.',
        'Six-cycle explicit disposal of measurement-owned ImageData backing buffers, fixed Electron-before-CDP static pairs and compact telemetry. Product canvas storage and readback options unchanged.')
    assert expected == (root / 'probe.mjs').read_text(encoding='utf8'), 'UNDECLARED_PROBE_DIFFERENCE'
    before, after = read(old_root / 'build-reuse.json'), read(root / 'build-reuse.json')
    assert before == after, 'BUILD_REUSE_CHANGED'
    report['cases'].append({'id': 'identical-build-and-only-readback-disposal-plus-numeric-accounting', 'status': 'PASS'})
    budget = next(c['details'] for c in audit['cases'] if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    report['cases'].append({'id': 'complete-six-cycle-independent-audit-and-original-budget-verdict',
                            'status': 'PASS', 'budgets': budget})
    cycles = read(root / 'cycles.json')
    document = read(root / 'project/ui/main.ui.json')
    listing = next(n for n in document['nodes'] if n['id'] == 'list')
    width = listing['offsets'][2] - listing['offsets'][0]
    height = listing['fixed_list']['row_height']
    assert width == 608 and height == 24
    released_bytes = 0
    for i, cycle in enumerate(cycles):
        first, second = [1,1.5,2][i % 3], [1,1.5,2][(i+1) % 3]
        released_bytes += int(width * height * 4 * (61 * first**2 + 60 * second**2))
        assert cycle['observerReadbackAccounting'] == {'reads': (i+1)*121, 'releasedBytes': released_bytes}
    report['cases'].append({'id': 'every-full-readback-buffer-explicitly-detached-after-identical-ink-count',
                            'status': 'PASS', 'reads': 726, 'releasedBytes': released_bytes})
    report['scope'] = ('Measurement resource disposal only. Identical complete720 distinct dynamic captures, all static pairs '
                       'and original budgets remain. No forced GC/product canvas/cache change. A detached observer buffer '
                       'is not proof of product leak repair. Six cycles and a single comparator do not qualify memory improvement '
                       'or original30-cycle/three-repetition acceptance. Preserve both failed budgets.')
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
for p in [Path(__file__), *map(Path, sys.argv[1:4])]:
    report['hashes'][str(p)] = sha(p)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'],
                  'cases': report['cases'], 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
