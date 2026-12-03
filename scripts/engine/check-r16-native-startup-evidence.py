"""Audit the real failed-spawn baseline, exact source change and regressions."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

assert len(sys.argv) == 4, 'baseline, current retirement gate, regression wrapper required'
paths = list(map(Path, sys.argv[1:]))
baseline, current, checks = [json.loads(p.read_text(encoding='utf8')) for p in paths]
contract_path = Path('docs/testing/R16-NATIVE-STARTUP-RETIREMENT.json')
contract = json.loads(contract_path.read_text(encoding='utf8'))
base = Path('artifacts/engine-functional/r16-native-startup-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, cases, cache = {}, [], {}


def sha(path):
    key = str(Path(path).resolve())
    if key not in cache:
        cache[key] = hashlib.sha256(Path(key).read_bytes()).hexdigest()
    return cache[key]


def bind(path):
    bindings[str(path)] = sha(path)


def case(name, action):
    try:
        cases.append(dict(id=name, status='PASS', details=action()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))


def preserved_baseline_and_exact_fix():
    assert baseline['status'] == 'FAIL' and current['status'] == 'PASS'
    assert [c['id'] for c in baseline['cases']] == [c['id'] for c in current['cases']] == contract['cases']
    assert [c['status'] for c in baseline['cases']] == ['FAIL', 'PASS', 'PASS', 'PASS']
    assert 'Error: kill EINVAL' in baseline['cases'][0]['error']
    assert all(c['status'] == 'PASS' for c in current['cases'])
    assert not baseline['skips'] and not current['skips']
    for source, expected in baseline['hashes'].items():
        snapshot = paths[0].parent / baseline['sourceSnapshots'][source]
        assert sha(snapshot) == expected, source
        bind(snapshot)
        if source != contract['source']:
            assert sha(source) == expected, source
    original = (paths[0].parent / baseline['sourceSnapshots'][contract['source']]).read_text(encoding='utf8')
    expected = original.replace('  readonly #child: NativeProcessTransport;\n',
                                '  readonly #child: NativeProcessTransport;\n  readonly #directChild: boolean;\n')
    expected = expected.replace('    this.#child =\n',
                                '    this.#directChild = options.transport === undefined;\n    this.#child =\n')
    expected = expected.replace('    this.#child.kill();\n',
        '    // A failed direct spawn has no OS process to signal. Its error/close events\n'
        '    // still complete retirement; injected transports own their own kill port.\n'
        '    if (!this.#processClosed && (!this.#directChild || this.#child.pid !== undefined))\n'
        '      this.#child.kill();\n')
    assert expected == Path(contract['source']).read_text(encoding='utf8')
    return dict(baselinePassed=3, baselineFailed=1, currentPassed=4,
                sameOriginalAssertions=True, exactDirectSpawnGuardOnly=True)


def current_binding_closure():
    count = 0
    for path, report in zip(paths, [baseline, current, checks]):
        bind(path)
        if report is baseline:
            continue
        assert report['status'] == 'PASS' and not report['failures'] and not report['skips'] and not report['changedInputs']
        for field in ['hashes', 'artifactHashes']:
            for source, expected in report[field].items():
                assert sha(source) == expected, source
                bind(source)
                count += 1
    return dict(currentBindings=count, currentSourceAndTransitiveChecks=True)


def raw_regression_coverage():
    assert len(checks['cases']) == 7
    nested = []
    for c in checks['cases']:
        details = c['details']
        raw = json.loads(Path(details['path']).read_text(encoding='utf8'))
        assert raw['code'] == 0 and not raw.get('error')
        if 'receipt' in details:
            path = Path(details['receipt'])
            gate = json.loads(path.read_text(encoding='utf8'))
            assert gate['status'] == 'PASS' and len(gate['cases']) == details['cases']
            assert all(r['status'] == 'PASS' for r in gate['cases'])
            assert not gate['skips'] and not gate['failures'] and not gate['changedInputs']
            for field in ['hashes', 'artifactHashes']:
                for source, expected in gate[field].items():
                    assert sha(source) == expected, source
                    bind(source)
            bind(path)
            nested.append(dict(id=c['id'], receipt=str(path), cases=details['cases']))
            if c['id'] == 'original-ui-host-and-nested-client-publication':
                children = gate['cases'][-1]['details']['children']
                assert [(v['name'], v['cases']) for v in children] == [('publication', 4), ('v1-client', 6)]
                for v in children:
                    report = json.loads(Path(v['report']).read_text(encoding='utf8'))
                    assert report['status'] == 'PASS' and len(report['cases']) == v['cases']
                    for field in ['hashes', 'artifactHashes', 'before', 'after']:
                        for source, expected in report.get(field, {}).items():
                            assert sha(source) == expected, source
                            bind(source)
                    bind(v['report'])
        elif c['id'] == 'original-native-client-order-failure-and-capacity':
            assert raw['stdout'].startswith('PASS native client:')
    immediate = current['cases'][0]['details']
    assert immediate['pid'] is None and immediate['pendingErrors'] == ['NATIVE_CLIENT_DISPOSED'] * 2
    assert immediate['repeatedDispose']
    assert current['cases'][1]['details']['pendingErrors'] == ['NATIVE_CLIENT_START'] * 2
    assert current['cases'][2]['details']['kills'] == 1
    assert current['cases'][3]['details']['processGone']
    return dict(wrapperChecks=7, nested=nested, originalPublicationCases=4,
                originalUiClientCases=6, noFailedExecutionClaim=True)


case('immutable-failure-baseline-and-exact-source-fix', preserved_baseline_and_exact_fix)
case('current-source-and-transitive-regression-bindings', current_binding_closure)
case('raw-checks-pending-errors-and-real-process-retirement', raw_regression_coverage)
bind(Path(__file__))
bind(contract_path)
result = dict(identity='r16-native-startup-evidence/1', status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              cases=cases, hashes=bindings, qualification='NOT_RUN', formalProgress=32,
              limits=contract['limits'])
(out/'result.json').write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'), status=result['status'], cases=cases)))
sys.exit(0 if result['status'] == 'PASS' else 1)
