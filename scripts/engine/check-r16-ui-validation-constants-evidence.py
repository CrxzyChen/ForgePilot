"""Independently fold the candidate profiles; a rejected candidate is not adopted."""
import hashlib
import json
from pathlib import Path
import statistics
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


contract_path = Path('docs/testing/R16-UI-VALIDATION-CONSTANTS.json')
gate_path = Path('artifacts/engine-functional/R16/ui-validation-constants/run-Y1XjBU/result.json')
contract, gate = read(contract_path), read(gate_path)
base = Path('artifacts/engine-functional/r16-ui-validation-constants')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
cases = []
profiles = []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == 7
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert not gate['changedInputs'] and not gate['skips']
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        assert sha(p) == h, p
    assert sha(contract['source']) == sha(contract['snapshot']) == contract['sha256']
    manifest_path = next(p for p in gate['artifactHashes'] if p.endswith('specialization.json'))
    manifest = read(manifest_path)
    root = Path(manifest_path).parent
    original = (root / 'original.ts').read_text(encoding='utf8')
    candidate = (root / 'candidate.ts').read_text(encoding='utf8')
    assert original == Path(contract['snapshot']).read_text(encoding='utf8')
    header = '\n'.join(e['definition'] for e in manifest['edits']) + '\n'
    assert candidate.startswith(header)
    restored = candidate[len(header):]
    for edit in manifest['edits']:
        assert restored.count(edit['after']) == 1
        restored = restored.replace(edit['after'], edit['before'])
    assert restored == original
    correctness = gate['cases'][0]['details']
    assert correctness['values'] == 600 and correctness['identicalErrors'] == 13
    assert correctness['getters'] == 0 and correctness['exactReverse']
    return {'bindings': len(gate['hashes'] | gate['artifactHashes']),
            'edits': len(manifest['edits']), 'productBytesUnchanged': True, **correctness}


check('source-reversal-bound-records-and-original-product-unchanged', closure)


def allocation():
    pids = set()
    for i, case in enumerate(gate['cases'][1:]):
        d = case['details']
        expected = ['baseline', 'candidate', 'candidate', 'baseline', 'baseline', 'candidate'][i]
        assert d['mode'] == expected
        raw, profile = read(d['receipt']), read(d['profile'])['profile']
        assert raw['status'] == 'PASS' and raw['publications'] == 18000
        assert raw['total'] == 30 * 600 * 601 // 2
        assert raw['sampling'] == {'samplingInterval': 4096, 'stackDepth': 32,
                                  'includeObjectsCollectedByMajorGC': True,
                                  'includeObjectsCollectedByMinorGC': True}
        assert raw['pid'] not in pids
        pids.add(raw['pid'])
        nodes = {}
        stack = [profile['head']]
        while stack:
            node = stack.pop()
            assert node['id'] not in nodes and node['selfSize'] >= 0
            nodes[node['id']] = node
            stack.extend(node['children'])
        ordinals = set()
        unknown = 0
        for sample in profile['samples']:
            assert sample['ordinal'] not in ordinals and sample['size'] > 0
            ordinals.add(sample['ordinal'])
            unknown += sample['nodeId'] not in nodes
        profiles.append({'mode': d['mode'], 'pid': raw['pid'], 'publications': raw['publications'],
                         'estimatedBytes': sum(n['selfSize'] for n in nodes.values()),
                         'sampleWeightBytes': sum(s['size'] for s in profile['samples']),
                         'samples': len(profile['samples']), 'unknownSampleNodes': unknown,
                         'elapsedMs': raw['elapsedMs'], 'versions': raw['versions']})
    assert all(p['versions'] == profiles[0]['versions'] for p in profiles)
    baseline = statistics.median(p['estimatedBytes'] for p in profiles if p['mode'] == 'baseline')
    candidate = statistics.median(p['estimatedBytes'] for p in profiles if p['mode'] == 'candidate')
    reduction = (baseline - candidate) * 100 / baseline
    assert reduction < 10, 'Decision must be reviewed if the frozen materiality threshold passes'
    return {'independentParents': len(pids), 'publications': 108000,
            'baselineMedianBytes': baseline, 'candidateMedianBytes': candidate,
            'reductionPercent': reduction, 'thresholdPercent': 10,
            'baselineMedianElapsedMs': statistics.median(p['elapsedMs'] for p in profiles if p['mode'] == 'baseline'),
            'candidateMedianElapsedMs': statistics.median(p['elapsedMs'] for p in profiles if p['mode'] == 'candidate'),
            'unknownSampleNodes': sum(p['unknownSampleNodes'] for p in profiles),
            'decision': 'REJECTED_NOT_ADOPTED_NO_LONG_RUN'}


check('six-raw-profile-costs-and-frozen-materiality-decision', allocation)
report = {'identity': contract['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'productAdopted': False,
          'scope': 'Isolated candidate comparison only; allocation estimates are not retained RSS or an Electron lifecycle result.',
          'cases': cases, 'profiles': profiles,
          'hashes': {str(p): sha(p) for p in [Path(__file__), contract_path, gate_path]}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
