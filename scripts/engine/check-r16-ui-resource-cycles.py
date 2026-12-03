"""Audit original workloads, bounded UI counters and immutable measurement inputs."""
import argparse
import ast
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import traceback
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('resource_producer', ROOT / 'scripts/engine/run-r16-p85-ui-resource-cycles.py')
producer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(producer)
read, sha, write = producer.read, producer.sha, producer.write
CONTROL = ROOT / 'artifacts/engine-functional/r16-p85-ui-resource-cycles/control-s0tbv550'
CASE_IDS = ['isolated-current-development-build-and-real-Workbench-UI2',
    'amended-memory-resource-checks-and-report-not-qualification']


def replay(path, patches):
    source = path.read_text(encoding='utf8')
    for edit in patches:
        assert source.count(edit['original']) == edit['occurrences'], edit['original'][:100]
        source = source.replace(edit['original'], edit['replacement'])
    return source


def control_source_scope(out):
    """Only assessor corrections and added manifest bindings changed since control."""
    old_path = out / 'generator-at-failure.py'
    old = ast.parse(old_path.read_text(encoding='utf8'))
    new = ast.parse((ROOT / 'scripts/engine/run-r16-p85-ui-resource-cycles.py').read_text(encoding='utf8'))
    old_functions = {n.name: n for n in old.body if isinstance(n, ast.FunctionDef)}
    new_functions = {n.name: n for n in new.body if isinstance(n, ast.FunctionDef)}
    assert old_functions.keys() == new_functions.keys()
    for name in old_functions:
        if name == 'assess':
            continue
        function = copy.deepcopy(new_functions[name])
        if name == 'prepare':
            added = []
            for node in function.body:
                if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'inputs' for t in node.targets):
                    assert isinstance(node.value, ast.List)
                    added = [n for n in node.value.elts if ast.unparse(n) == "ROOT / 'scripts/engine/check-r16-ui-resource-observer.mjs'"]
                    assert len(added) == 1
                    node.value.elts = [n for n in node.value.elts if n not in added]
            assert added
            extensions = [n for n in function.body if isinstance(n, ast.Expr) and
                ast.unparse(n) == "inputs.extend((ROOT / path for path in contract['methods'].values()))"]
            assert len(extensions) == 1
            function.body.remove(extensions[0])
        assert ast.dump(function, include_attributes=False) == ast.dump(old_functions[name], include_attributes=False), name
    return old_path


def counter_coverage(raw, control):
    counts = []
    for n in range(3 if control else 39):
        record = producer.read(raw / f'ui-resource-cycle-{n}.json')
        publications = record['nativePublications']
        applications = [e for e in record['events'] if e['operation'] == 'before-apply']
        fields = ['sequence', 'reset', 'updates', 'removed', 'order']
        assert [[e[k] for k in fields] for e in applications] == [[p[k] for k in fields] for p in publications], 'Missing or substituted application/publication'
        assert len({p['token'] for p in publications}) == 1
        assert len({p['sequence'] for p in publications}) == len(publications)
        counts.append(len(publications))
    return dict(status='PASS', exactPublicationApplicationCoverage=True, perCycle=counts)


def audit_collection(out, control, bindings):
    method = read(out / 'method.json')
    assert method['resourceIdentity'] == 'r16-p85-ui-resource-cycles/1' and method['controlOnly'] is control
    assert method['resourceContractSha256'] == sha(producer.CONTRACT)
    generated = out / 'collector.ts'
    assert sha(generated) == method['generatedSha256']
    assert sha(producer.adapter.ORIGINAL) == method['originalSha256']
    assert replay(producer.adapter.ORIGINAL, method['basePatches'] + method['patches']) == generated.read_text(encoding='utf8')
    build = read(out / 'build-method.json')
    assert build['productChange'] is False and build['qualification'] == 'NOT_RUN'
    assert sha(build['original']) == build['originalSha256']
    assert sha(build['generated']) == build['generatedSha256']
    assert replay(Path(build['original']), build['patches']) == Path(build['generated']).read_text(encoding='utf8')
    original_generator = ROOT / 'scripts/engine/run-r16-p85-ui-resource-cycles.py'
    archived = control_source_scope(out) if control else None
    snapshots = []
    def bind(path, expected):
        p = Path(path)
        if control and p.resolve() == original_generator.resolve():
            assert sha(archived) == expected
            snapshots.append(dict(original=str(p), expected=expected, snapshot=str(archived),
                scope='Historical control producer; exact AST collector/build equivalence. Only assessor and extra source bindings changed.'))
            bindings[str(archived)] = expected
        else:
            assert sha(p) == expected, str(p)
            assert str(p) not in bindings or bindings[str(p)] == expected
            bindings[str(p)] = expected
    for p, expected in method['hashes'].items():
        bind(p, expected)
    task = 'p85-ui-resource-' + ('control-' if control else 'full-') + '1'
    gates = []
    for path in (ROOT / 'artifacts/engine-functional/R16' / task).glob('run-*/result.json'):
        data = read(path)
        if data.get('hashes', {}).get(str(generated)) == sha(generated):
            gates.append((path, data))
    assert len(gates) == 1, len(gates)
    gate_path, gate = gates[0]
    assert gate['task'] == task and gate['qualification'] == 'NOT_RUN'
    assert gate['scope'] == 'CURRENT_UI_RESOURCE_OBSERVATION_NOT_MEMORY_QUALIFICATION'
    assert [c['id'] for c in gate['cases']] == CASE_IDS and not gate['skips'] and not gate['changedInputs']
    assert gate['cases'][0]['status'] == 'PASS'
    if control:
        assert gate['status'] == 'FAIL' and gate['cases'][1]['status'] == 'FAIL'
        assert [f['id'] for f in gate['failures']] == CASE_IDS[1:]
        assert read(out / 'result.json')['status'] == 'FAIL'  # Never overwrite either retained failure.
    else:
        assert gate['status'] == 'PASS' and all(c['status'] == 'PASS' for c in gate['cases']) and not gate['failures']
        assert read(out / 'result.json')['status'] == 'PASS'
    for role in ['hashes', 'artifactHashes']:
        for p, expected in gate[role].items():
            bind(p, expected)
    raw = Path(read(out / 'location.json')['out'])
    assert Path(gate['cases'][0]['details']['receipt']).parent == raw
    count = 3 if control else 39
    workload, process, reconstruction = (read(raw / (name + '.json')) for name in ['workbench-result', 'process', 'reconstruction'])
    assert process['exit'] == 0 and reconstruction['childExit'] == 0 and reconstruction['afterChildExit'] is True
    assert reconstruction['cycles'] == count and reconstruction['observations'] == 1 + count * 2
    assert workload['status'] == 'PASS' and workload['fullWorkbench'] is True and workload['physicalOsInput'] is False
    assert workload['cycles'] == count and not workload.get('failure') and not workload['errors'] and not workload['consoleErrors']
    assert len(workload['cases']) == 1 and workload['cases'][0]['status'] == 'PASS'
    assert workload['cases'][0]['cycles'] == count and workload['cases'][0]['frames'] == count * 120
    memory = read(raw / 'memory-assessment.json')
    assert memory['qualification'] == 'NOT_RUN' and memory['cycles'] == count
    if control:
        assert memory['status'] == 'FAIL' and memory['measuredCycles'] == 0
        assert set(memory['failures']) == {'incomplete 39-cycle collection',
            'DPI 1: ten measured points required', 'DPI 1.5: ten measured points required', 'DPI 2: ten measured points required'}
    else:
        # The unchanged owner-approved evaluator never grants memory qualification.
        assert memory['status'] == 'REVIEW_REQUIRED' and memory['observedResourceAndWorkChecks'] == 'PASS'
        assert not memory['failures'] and memory['warmupCycles'] == 9 and memory['measuredCycles'] == 30
        assert memory['trendVerdict'] == 'REVIEW_REQUIRED' and memory['trendCalibration'] == 'NOT_RUN'
    observation = producer.assess(raw, control)
    coverage = counter_coverage(raw, control)
    # Assessment is recomputed from raw, never accepted from a label alone.
    assert read(raw / 'ui-resource-assessment.json') == observation
    for file in [gate_path, out / 'result.json', out / 'method.json', out / 'location.json',
                 out / 'build-method.json', generated, raw / 'ui-resource-assessment.json']:
        bindings[str(file)] = sha(file)
    for path, expected in read(out / 'result.json')['artifactHashes'].items():
        bind(path, expected)
    return dict(status='PASS', controlOnly=control, gate=str(gate_path), raw=str(raw),
        observation=observation, coverage=coverage, sourceSnapshots=snapshots,
        originalCaseIDs=CASE_IDS, originalCaseStatuses=[c['status'] for c in gate['cases']],
        controlLimit='Original case/detail names retain9+30 identity, actual3-cycle result remains control-only; unchanged39-cycle evaluator and original top-level report remainFAIL.' if control else None,
        memory=memory)


def rejection_controls(raw):
    sources = {raw / 'cycles.json': read(raw / 'cycles.json')}
    for n in range(3):
        path = raw / f'ui-resource-cycle-{n}.json'
        sources[path] = read(path)
    first = raw / 'ui-resource-cycle-0.json'
    def event(data, operation):
        return next(e for e in data[first]['events'] if e['kind'] == 'surface' and e['operation'] == operation)
    def first_incremental(data):
        sequence = next(e['sequence'] for e in data[first]['events'] if
            e['operation'] == 'before-apply' and not e['reset'] and e['updates'] == 1)
        return next(e for e in data[first]['events'] if e['operation'] == 'after-apply' and e['sequence'] == sequence)
    controls = {
        'missing-native-work': lambda d: d[first]['nativePublications'][0].update(work=None),
        'whole-interface-build-for-one-leaf': lambda d: first_incremental(d)['work'].update(built=48),
        'glyph-entry-overflow': lambda d: event(d, 'after-apply')['work']['glyphs'].update(entries=2049),
        'glyph-byte-overflow': lambda d: event(d, 'after-apply')['work']['glyphs'].update(bytes=33554433),
        'metric-pair-overflow': lambda d: event(d, 'after-apply')['work']['glyphs'].update(metricPairs=513),
        'retired-glyph-lease': lambda d: event(d, 'after-dispose')['work']['glyphs'].update(leases=1),
        'missing-retired-owner': lambda d: d[first].update(events=[e for e in d[first]['events'] if e['operation'] != 'after-dispose']),
        'observer-overflow': lambda d: d[first].update(overflow=1),
        'native-overflow': lambda d: d[first].update(nativeOverflow=1),
        'observer-error': lambda d: d[first].update(errors=['failed counter read']),
        'reversed-event-time': lambda d: d[first]['events'][1].update(at=-1),
        'invalid-delta-base': lambda d: d[first]['nativePublications'][1].update(baseSequence=None),
        'recurring-full-layout': lambda d: d[first]['nativePublications'][1]['work'].update(layoutNodes=864),
        'missing-cycle': lambda d: d[raw / 'cycles.json'].pop(),
        'reduced-composed-workload': lambda d: d[raw / 'cycles.json'][0].update(completedFrames=119),
        'truncated-native-publications': lambda d: d[first].update(nativePublications=d[first]['nativePublications'][:120]),
        'truncated-publications-above-minimum': lambda d: d[first].update(nativePublications=d[first]['nativePublications'][:121]),
        'substituted-publication-metadata': lambda d: d[first]['nativePublications'][1].update(updates=0),
    }
    passed = []
    for name, mutate in controls.items():
        data = copy.deepcopy(sources)
        mutate(data)
        def substituted(path):
            key = Path(path)
            return data[key] if key in data else read(key)
        rejected = False
        try:
            with patch.object(producer, 'read', substituted):
                producer.assess(raw, True)
                counter_coverage(raw, True)
        except (AssertionError, KeyError, TypeError, IndexError):
            rejected = True
        assert rejected, name
        passed.append(name)
    return dict(status='PASS', rejected=len(passed), controls=passed, originalRawUnchanged=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full', type=Path)
    args = parser.parse_args()
    base = ROOT / 'artifacts/engine-functional/r16-p85-ui-resource-cycles'
    out = Path(tempfile.mkdtemp(prefix='audit-', dir=base))
    bindings = {str(Path(__file__).resolve()): sha(__file__), str(producer.CONTRACT): sha(producer.CONTRACT),
        str(ROOT / 'scripts/engine/run-r16-p85-ui-resource-cycles.py'): sha(ROOT / 'scripts/engine/run-r16-p85-ui-resource-cycles.py')}
    cases, failure = [], None
    try:
        control = audit_collection(CONTROL, True, bindings)
        cases.append(dict(id='original-control-workload-counter-and-source-scope', status='PASS', details=control))
        cases.append(dict(id='counter-assessor-rejection-controls', status='PASS', details=rejection_controls(Path(control['raw']))))
        child = subprocess.run(['node', 'scripts/engine/check-r16-ui-resource-observer.mjs'], cwd=ROOT,
            capture_output=True, text=True, encoding='utf8')
        assert child.returncode == 0, child.stderr
        method = json.loads(child.stdout)
        assert method['status'] == 'PASS' and len(method['controls']) == 4
        write(out / 'observer-controls.json', dict(exit=child.returncode, stdout=child.stdout, stderr=child.stderr, result=method))
        cases.append(dict(id='observer-original-return-error-promise-and-bounded-recording', status='PASS', details=method))
        if args.full:
            cases.append(dict(id='current-nine-warm-thirty-measured-original-workload-and-resources', status='PASS',
                details=audit_collection(args.full.resolve(), False, bindings)))
        for p in ['scripts/engine/r16-ui-resource-observer.mjs', 'scripts/engine/check-r16-ui-resource-observer.mjs']:
            bindings[str(ROOT / p)] = sha(ROOT / p)
        assert all(sha(p) == expected for p, expected in bindings.items())
    except Exception:
        failure = traceback.format_exc()
    report = dict(identity='r16-p85-ui-resource-cycles-audit/1', status='FAIL' if failure else 'PASS',
        qualification='NOT_RUN', full=args.full is not None, cases=cases, failure=failure,
        failures=[] if not failure else [failure], skips=[], changedInputs=[], hashes=bindings,
        artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
        scope='UI layout/glyph/bitmap/font resource observations. No numericRSS, live native allocation/GPU or formalcase promotion.')
    write(out / 'result.json', report)
    print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=len(cases), bindings=len(bindings), failure=failure)))
    return 1 if failure else 0


if __name__ == '__main__':
    raise SystemExit(main())
