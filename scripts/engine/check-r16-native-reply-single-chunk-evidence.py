"""Audit the transport copy change without claiming retained-memory acceptance."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-native-reply-single-chunk'
out = pathlib.Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
baseline = 'artifacts/engine-functional/R16/native-reply-single-chunk-baseline/run-zyzDCJ/result.json'
current = 'artifacts/engine-functional/R16/native-reply-single-chunk/run-MfuDGv/result.json'
host = 'artifacts/engine-functional/R16/ui-host-v2/run-hObviZ/result.json'
reply = 'artifacts/r10-native-reply-frame-v1/run-BVsILq/result.json'
spec = read('docs/testing/R16-NATIVE-REPLY-SINGLE-CHUNK.json')
old, new = read(baseline), read(current)
bindings = {}
cases = []


def check(name, run):
    try:
        detail = run()
        cases.append({'id': name, 'status': 'PASS', 'details': detail})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def bind():
    for receipt in [baseline, current, host, reply]:
        r = read(receipt)
        bindings[receipt] = sha(receipt)
        for path, expected in {**r.get('hashes', {}), **r.get('artifactHashes', {})}.items():
            target = path
            if receipt == baseline and path == spec['source']:
                target = spec['snapshot']
            if receipt == baseline and path == 'scripts/engine/check-r16-native-reply-single-chunk.ts':
                target = 'artifacts/engine-functional/r16-native-reply-single-chunk/initial-check.ts'
            assert sha(target) == expected, target
            bindings[target] = expected
    for path in ['scripts/engine/check-r16-native-reply-single-chunk-evidence.py',
                 'artifacts/engine-functional/r16-native-reply-single-chunk/tool-checks.json',
                 'artifacts/engine-functional/r16-native-reply-single-chunk/isolated-test-checks.json']:
        bindings[path] = sha(path)
    return {'bindings': len(bindings), 'historicalSourcesResolvedExplicitly': True}


def work():
    assert old['status'] == 'FAIL' and len(old['failures']) == 1
    assert '100 !== 0' in old['failures'][0]['error']
    assert new['status'] == 'PASS' and len(new['cases']) == 4
    for r in [old, new]:
        assert not r['skips'] and not r['changedInputs']
    before = read(next(iter(old['artifactHashes'])))
    after = read(next(iter(new['artifactHashes'])))
    assert before['replies'] == after['replies'] == 100
    assert before['calls'] == 100 and after['calls'] == 0
    assert before['copiedBytes'] == before['frameBytes'] * 100
    assert after['copiedBytes'] == 0
    assert before['work'] == after['work']
    assert before['residency'] == after['residency']
    assert all(x == 0 for x in after['residency'].values())
    assert [c['details'] for c in old['cases'][1:]] == [c['details'] for c in new['cases'][1:]]
    return {'before': before, 'after': after, 'scope': 'Synthetic transport copy work, not V8 allocation estimate or RSS.'}


def source_and_integration():
    previous = (root / spec['snapshot']).read_text(encoding='utf8')
    needle = "      rawFrame = Buffer.concat(this.#parts).toString('utf8');"
    replacement = """      // Decode synchronously before releasing transport buffers; fragmented UTF8
      // still needs assembly, but a complete chunk needs no intermediate copy.
      rawFrame = (this.#parts.length === 1
        ? this.#parts[0]!
        : Buffer.concat(this.#parts)).toString('utf8');"""
    assert previous.count(needle) == 1
    assert previous.replace(needle, replacement) == (root / spec['source']).read_text(encoding='utf8')
    h = read(host)
    assert h['status'] == 'PASS' and len(h['cases']) == 5
    assert not h['failures'] and not h['skips'] and not h['changedInputs']
    r = read(reply)
    assert r['status'] == 'PASS' and len(r['checks']) == 13
    checks = read('artifacts/engine-functional/r16-native-reply-single-chunk/isolated-test-checks.json')
    assert len(checks['checks']) == 2 and all(c['exit'] == 0 for c in checks['checks'])
    for path, expected in checks['hashes'].items():
        assert sha(path) == expected
        bindings[path] = expected
    return {'onlyProductEdit': 'single-complete-chunk decode', 'realUiHostCases': 5, 'originalReplyChecks': 13,
            'testFixtureChange': 'Current explicit worker URL and decoder port; removed obsolete source rewrite; original assertions retained.'}


check('all-current-and-historical-source-bindings', bind)
check('original-failure-and-copy-work-parity', work)
check('bounded-product-change-and-real-host-regressions', source_and_integration)
result = {'identity': spec['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN',
          'limits': ['No new full-game lifecycle RSS run. LIsV9K remains a historical pre-change FAIL, not current acceptance.',
                     'Formal32/48 and R16 2/6 unchanged. No total RSS improvement inferred from transport copies.']}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': result['status'], 'cases': cases, 'output': str(out)}, ensure_ascii=False))
raise SystemExit(0 if result['status'] == 'PASS' else 1)
