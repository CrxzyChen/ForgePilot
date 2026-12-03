"""Preserve the decoding failure baseline, verify regressions and sampled costs."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


base = Path('artifacts/engine-functional/r16-reference-utf8-fast-hash')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
contract_path = Path('docs/testing/R16-REFERENCE-UTF8-FAST-HASH.json')
contract = read(contract_path)
paths = {
    'baseline': Path('artifacts/engine-functional/R16/reference-utf8-fast-hash-baseline/run-UYf5Fi/result.json'),
    'current': Path('artifacts/engine-functional/R16/reference-utf8-fast-hash/run-8BFF9W/result.json'),
    'errors': Path('artifacts/engine-functional/R16/reference-stream-hash-errors/run-5ofHkt/result.json'),
    'warm': Path('artifacts/engine-functional/R16/reference-stream-hash/run-IEmQaZ/result.json'),
    'reuse': Path('artifacts/engine-functional/R16/reference-reuse/run-u0NDK5/result.json'),
    'registry': Path('artifacts/engine-functional/R16/reference-query/run-StmNzr/result.json'),
    'allocation': Path('artifacts/engine-functional/R16/reference-utf8-hash-allocation/run-9k7cXe/result.json'),
    'long': Path(sys.argv[1]), 'longAudit': Path(sys.argv[2]), 'electron': Path(sys.argv[3]),
}
reports = {k: read(p) for k, p in paths.items()}
cases = []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as e:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(e)})


def closure():
    bindings = 0
    for key, report in reports.items():
        assert not report.get('changedInputs', []) and not report.get('skips', [])
        for path, digest in (report['hashes'] | report.get('artifactHashes', {})).items():
            p = Path(path)
            if key == 'baseline' and path in report['sourceSnapshots']:
                p = paths[key].parent / report['sourceSnapshots'][path]
            assert sha(p) == digest, str(p)
            bindings += 1
    assert sha(contract['snapshot']) == contract['sha256']
    assert reports['baseline']['status'] == 'FAIL'
    assert [c['status'] for c in reports['baseline']['cases']] == ['FAIL', 'PASS']
    assert 'Valid UTF8 still constructs decoded strings' in reports['baseline']['cases'][0]['error']
    for key, count in [('current', 2), ('errors', 3), ('warm', 1), ('reuse', 6), ('registry', 4), ('allocation', 6), ('longAudit', 5), ('electron', 1)]:
        r = reports[key]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert all(c['status'] == 'PASS' for c in r['cases'])
    return {'bindings': bindings, 'baselineFailurePreserved': True,
            'currentTargetedCases': 2, 'originalErrorsWarmReuseRegistryCases': 14,
            'actualElectronGate': 1, 'originalLongAuditCases': 5}


check('frozen-failure-current-bindings-and-original-regressions', closure)


def encoding():
    baseline_work = next(p for p in reports['baseline']['artifactHashes'] if p.endswith('work.json'))
    prior = read(baseline_work)
    current = reports['current']['cases'][0]['details']
    vectors = reports['current']['cases'][1]['details']
    assert prior['decodedBytes'] > 0 and current['decodedBytes'] == current['calls'] == 0
    assert vectors['comparisons'] == 738 and vectors['bytePairs'] == 65536 and vectors['randomVectors'] == 100
    warm = reports['warm']['cases'][0]['details']
    assert warm['wholeReads'] == 0 and warm['bytes'] == warm['sourceBytes'] * 30
    assert warm['maxBuffer'] == 65536 and warm['distinctBuffers'] == 1
    assert reports['errors']['cases'][0]['details']['comparisons'] == 33
    return {'baselineDecodedBytes': prior['decodedBytes'], 'currentDecodedBytes': 0,
            'newEncodingComparisons': 738, 'originalEncodingComparisons': 33,
            'fullWarmBytesRead': warm['bytes'], 'warmQueries': 30}


check('decoded-byte-work-and-full-content-checks-preserved', encoding)


def allocation():
    rows = []
    pids = set()
    for i, c in enumerate(reports['allocation']['cases']):
        d = c['details']
        assert d['mode'] == ['baseline', 'current', 'current', 'baseline', 'baseline', 'current'][i]
        raw = read(d['receipt'])
        profile = read(d['profile'])['profile']
        assert raw['pid'] not in pids
        pids.add(raw['pid'])
        assert raw['queries'] == 30
        stack = [profile['head']]
        nodes = {}
        while stack:
            node = stack.pop()
            assert node['id'] not in nodes and node['selfSize'] >= 0
            nodes[node['id']] = node
            stack.extend(node['children'])
        total = sum(n['selfSize'] for n in nodes.values())
        assert total == raw['estimatedBytes'] == d['estimatedBytes']
        assert len({s['ordinal'] for s in profile['samples']}) == len(profile['samples'])
        rows.append({'mode': d['mode'], 'estimatedBytes': total, 'elapsedMs': raw['elapsedMs'],
                     'unknownSamples': sum(s['nodeId'] not in nodes for s in profile['samples']),
                     'digest': raw['digest']})
    assert len({r['digest'] for r in rows}) == 1
    b = statistics.median(r['estimatedBytes'] for r in rows if r['mode'] == 'baseline')
    a = statistics.median(r['estimatedBytes'] for r in rows if r['mode'] == 'current')
    return {'rows': rows, 'baselineMedianBytes': b, 'currentMedianBytes': a,
            'reductionPercent': (b - a) * 100 / b, 'independentParents': len(pids),
            'scope': 'Cumulative sampling in isolated file hash calls; not complete Workbench RSS.'}


check('six-raw-profiles-and-identical-decoded-content-digests', allocation)


def verdict():
    long, audit = reports['long'], reports['longAudit']
    assert long['cases'][0]['status'] == 'PASS'
    budget = next(c['details'] for c in audit['cases'] if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    expected = 'PASS' if budget['memoryBudget'] == budget['closeBudget'] == 'PASS' else 'FAIL'
    assert long['status'] == long['cases'][1]['status'] == expected
    return budget | {'originalGateVerdict': expected, 'qualification': 'NOT_RUN'}


check('whole-workload-budget-verdict-preserved', verdict)
report = {'identity': contract['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'scope': 'Bounded UTF8 hash optimization and evidence integrity; no broad R16 acceptance.',
          'cases': cases, 'hashes': {str(p): sha(p) for p in [Path(__file__), contract_path, *paths.values()]}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
