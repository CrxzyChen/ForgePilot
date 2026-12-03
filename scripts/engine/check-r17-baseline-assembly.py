"""Execute P87-02 baseline assertions without promoting later qualification."""
import collections
import copy
import hashlib
import json
import math
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-BASELINE-ASSEMBLY-v1.json'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def validate_fixture(fixture, parameters):
    assert fixture['identity'] == parameters['id']
    assert fixture['version'] == 'r17-neutral-authoring-source/5'
    assert fixture['parameters'] == parameters
    assert [p['preset'] for p in fixture['presets']] == parameters['presets']
    assert [p['preset'] for p in fixture['inputs']] == parameters['presets']
    for preset in fixture['inputs']:
        assert [c['cycle'] for c in preset['cycles']] == [1, 2, 3]
        assert all(len(c['operations']) == 8 for c in preset['cycles'])


def validate_ticks(samples):
    assert len(samples) == 216
    for preset in ['2d', '3d', 'mixed']:
        groups = [[s['receipt'] for s in samples if s['preset'] == preset and s['actor'] == actor]
                  for actor in range(3)]
        assert all(len(g) == 24 for g in groups)
        for group in groups:
            for i, receipt in enumerate(group):
                assert receipt['failure'] is None
                assert (receipt['sequence'], receipt['start_tick'], receipt['next_tick']) == (i, i, i + 1)
                assert receipt['revision'] == group[0]['revision']
                assert receipt['work']['module_compilations'] == 1
                assert receipt['world_work']['full_world_snapshots'] == group[0]['world_work']['full_world_snapshots']
        assert [r['ticks'] for r in groups[0]] == [r['ticks'] for r in groups[1]] == [r['ticks'] for r in groups[2]]


def validate_casebook(casebook, original):
    assert [c['id'] for c in casebook] == [c['id'] for c in original]
    for row, case in zip(casebook, original):
        assert row['scenario'] == case['scenario'] and row['expected'] == case['expected']
        assert row['status'] in ['PASS', 'FAIL', 'NOT_IMPLEMENTED', 'NOT_RUN', 'PENDING_BASELINE_REPORT']
        assert row['formalAdmission'] is False
        if row['status'] in ['PASS', 'FAIL', 'PENDING_BASELINE_REPORT']:
            assert row['location'] and Path(row['location']).is_file()


def validate_sampling(preactor, contract, tail):
    assert preactor['actorsStarted'] == 0
    assert preactor['budget'] == contract['budget']
    assert (preactor['fixedWarmOperations'], preactor['measuredOperationsPerPreset'], preactor['journeyCycles']) == (8, 24, 3)
    assert all(preactor['hardware'][k] for k in ['cpu', 'logicalCpus', 'totalMemoryBytes', 'platform', 'osRelease', 'node'])
    assert tail['identity'] == 'r17-control-tail-profile/2'
    assert (tail['warmOperations'], tail['measuredOperationsPerPreset'], tail['independentRuns'], tail['seed']) == (8, 100, 3, 1701)
    assert tail['presets'] == ['2d', '3d', 'mixed'] and tail['quantile'] == 'NEAREST_RANK'


def main():
    profile = read(PROFILE)
    base = ROOT / 'artifacts/engine-functional/r17-baseline-assembly'
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    bindings = {str(PROFILE): sha(PROFILE), str(Path(__file__).resolve()): sha(__file__)}

    def bind(path, expected=None):
        path = str((ROOT / path).resolve())
        actual = sha(path)
        assert expected is None or actual == expected, path
        assert path not in bindings or bindings[path] == actual, path
        bindings[path] = actual
        return path

    def bound(ref):
        return read(bind(ref['path'], ref['sha256']))

    refs = profile['references']
    documents = {name: bound(ref) for name, ref in refs.items()}
    plan = documents['plan']
    round_plan = next(r for r in plan['rounds'] if r['code'] == 'R17')
    original = [c for t in round_plan['tasks'] for c in t['cases']]
    assert len(original) == 24
    contract = documents['originalContract']
    current_contract = documents['currentContract']
    assert current_contract['status'] == 'CURRENT_CONTRACT_AND_TEMPLATE_SCOPE_VERIFIED'
    contract_raw = bound(current_contract['raw'])
    assert [(c['id'], c['status']) for c in contract_raw['cases']] == [(f'P87-01-C{i}', 'PASS') for i in range(1, 5)]
    assert contract_raw['failures'] == contract_raw['skips'] == contract_raw['changedInputs'] == []
    parity = documents['authoringParity']
    for p, h in parity['artifactHashes'].items():
        bind(p, h)

    def parity_artifact(suffix):
        matches = [p for p in parity['artifactHashes'] if p.endswith(suffix)]
        assert len(matches) == 1
        return read(matches[0]), matches[0]

    casebook, casebook_path = parity_artifact('casebook-before-finalization.json')
    preactor, preactor_path = parity_artifact('preactor.json')
    raw_costs, raw_costs_path = parity_artifact('raw-samples.json')
    controls = []

    def reject(name, check):
        try:
            check()
        except AssertionError:
            controls.append({'id': name, 'status': 'PASS', 'expectedRejection': True})
        else:
            raise AssertionError('Accepted invalid baseline evidence: ' + name)

    def c1():
        fixture = documents['fixture']
        validate_fixture(fixture, round_plan['fixture'])
        admission = documents['fixtureAdmission']
        assert [c['id'] for c in admission['cases']] == [f'r17-{p}-source-admission' for p in round_plan['fixture']['presets']]
        assert all(c['status'] == 'PASS' for c in admission['cases'])
        assert admission['failures'] == admission['skips'] == admission['changedInputs'] == []
        for p, h in admission['artifactHashes'].items():
            bind(p, h)
        count = 0
        for preset in fixture['presets']:
            assert len(preset['sourceHashes']) == preset['sourceFiles']
            byte_count = 0
            for path, digest in preset['sourceHashes'].items():
                full = (Path(preset['root']) / path).resolve()
                assert full.is_relative_to(Path(preset['root']).resolve())
                bind(full, digest)
                byte_count += full.stat().st_size
                count += 1
            assert byte_count == preset['sourceBytes']
        for name, mutation in [('missing-preset', lambda f: f['presets'].pop()),
                               ('reduced-cycle', lambda f: f['inputs'][0]['cycles'].pop()),
                               ('reduced-operation', lambda f: f['inputs'][1]['cycles'][0]['operations'].pop()),
                               ('changed-seed', lambda f: f['parameters'].update(seed=99))]:
            changed = copy.deepcopy(fixture)
            mutation(changed)
            reject(name, lambda: validate_fixture(changed, round_plan['fixture']))
        return {'fixture': refs['fixture'], 'version': fixture['version'], 'presets': 3,
                'semanticInputs': 72, 'verifiedSourceFiles': count, 'seed': 1701,
                'scope': 'FROZEN_NEUTRAL_FIXTURE_NOT_CURRENT_COMPILER_QUALIFICATION'}

    def c2():
        validate_casebook(casebook, original)
        ledger = documents['failureLedger']
        assert [c['id'] for c in ledger['originalCases']] == [c['id'] for c in original]
        assert ledger['missingReferences'] == []
        statuses = collections.Counter()
        failures = []
        for node in ledger['documents']:
            data = read(bind(node['path'], node['sha256']))
            assert data.get('status', 'UNSPECIFIED') == node['status']
            statuses[node['status']] += 1
            for field in ['failures', 'skips', 'changedInputs']:
                assert data.get(field) == node[field], (node['path'], field)
            rows = data.get('cases', [])
            rows = [c for c in rows if isinstance(c, dict)] if isinstance(rows, list) else []
            assert len(rows) == len(node['cases'])
            for actual, recorded in zip(rows, node['cases']):
                for field in ['id', 'error', 'reason']:
                    assert actual.get(field) == recorded[field]
                assert actual.get('status', 'UNSPECIFIED') == recorded['status']
            if node['status'] == 'FAIL':
                failures.append({'path': node['path'], 'sha256': node['sha256'], 'cases': node['cases'],
                                 'failures': node['failures'], 'skips': node['skips']})
        assert dict(statuses) == ledger['documentStatuses']
        write(out / 'preserved-historical-failures.json', failures)
        changed = copy.deepcopy(casebook)
        changed.pop()
        reject('missing-original-case', lambda: validate_casebook(changed, original))
        changed = copy.deepcopy(casebook)
        changed[0]['formalAdmission'] = True
        reject('invented-formal-admission', lambda: validate_casebook(changed, original))
        return {'originalCases': 24, 'historicalDocumentsVerified': len(ledger['documents']),
                'historicalFailDocuments': len(failures), 'historicalCasebook': casebook_path,
                'historicalPendingLabelsPreserved': sum(c['status'] == 'PENDING_BASELINE_REPORT' for c in casebook),
                'scope': 'BASELINE_LEDGER_COMPLETENESS_NOT_CURRENT_DEFECT_COUNT'}

    def c3():
        historical = documents['observationBaselineReview']
        assert historical['status'] == 'SCOPED_HISTORICAL_BASELINE_COVERAGE_VERIFIED'
        assert historical['rawTicks'] == 2916 and historical['checkpointUnavailableChecks'] == 27
        assert historical['currentSourceReadmission'] is False
        bound(historical['record'])
        gate = bound(historical['gate'])
        assert len(gate['cases']) == 27 and all(c['status'] == 'PASS' for c in gate['cases'])
        failure = bound(historical['preservedFailure'])
        assert len(failure['cases']) == 27 and all(c['status'] == 'FAIL' for c in failure['cases'])
        current = documents['currentHeadless']
        assert current['unchangedOriginalChecks'] == 20 and current['failures'] == current['skips'] == []
        for p, digest in current['bindings'].items():
            bind(p, digest)
        receipt = current['receipts']['controlTickSeparation']
        run = read(bind(receipt['receipt'], receipt['receiptSha256']))
        samples_path = next(p for p in run['artifactHashes'] if p.endswith('raw-samples.json'))
        bind(samples_path, run['artifactHashes'][samples_path])
        samples = read(samples_path)
        validate_ticks(samples)
        changed = copy.deepcopy(samples)
        changed[1]['receipt']['ticks'] = []
        reject('observer-state-divergence', lambda: validate_ticks(changed))
        changed = copy.deepcopy(samples)
        changed[3]['receipt']['world_work']['full_world_snapshots'] += 1
        reject('recurring-full-world-work', lambda: validate_ticks(changed))
        return {'historicalObservableTicks': 2916, 'currentObservableTicks': 216,
                'currentExactComparisons': 144, 'perTickSourceWorkDelta': 0,
                'historicalSourceEpochPreserved': True, 'completeSolverEquivalence': 'NOT_ESTABLISHED',
                'nativeBuildAttestation': 'NOT_REFRESHED_BY_THIS_RUN', 'laterObserverPerformance': 'NOT_RUN'}

    def c4():
        tail = documents['latencyProfile']
        validate_sampling(preactor, contract, tail)
        samples = raw_costs['samples']
        assert len(samples) == 192
        groups = collections.Counter((s['preset'], s['path'], s['phase']) for s in samples)
        assert groups == collections.Counter({(p, e, ph): n for p in ['2d', '3d', 'mixed']
                                             for e in ['human', 'ai'] for ph, n in [('warm', 8), ('measured', 24)]})
        assert all(s['status'] == 'PASS' and math.isfinite(s['ms']) for s in samples)
        contract_path = Path(refs['originalContract']['path']).resolve()
        original_contract_hashes = {h for p, h in preactor['sources'].items() if Path(p).resolve() == contract_path}
        assert original_contract_hashes == {refs['originalContract']['sha256']}
        assert documents['policy']['identity'] == 'engine-acceptance-policy/2'
        changed = copy.deepcopy(preactor)
        changed['budget']['warmSemanticOperationP95Ms'] += 1
        reject('post-hoc-budget-increase', lambda: validate_sampling(changed, contract, tail))
        changed = copy.deepcopy(tail)
        changed['measuredOperationsPerPreset'] = 24
        reject('baseline-samples-used-as-qualification', lambda: validate_sampling(preactor, contract, changed))
        return {'historicalPreactor': preactor_path, 'hardware': preactor['hardware'],
                'historicalSamples': raw_costs_path, 'baselineWarm': 8, 'baselineMeasuredPerEntryPreset': 24,
                'v2QualificationWarm': 8, 'v2QualificationMeasured': 100, 'v2QualificationRuns': 3,
                'budgetVersionMigration': refs['policy'], 'numericalQualification': 'NOT_RUN'}

    cases = []
    for identity, function in zip(profile['caseIds'], [c1, c2, c3, c4]):
        try:
            cases.append({'id': identity, 'status': 'PASS', 'details': function()})
        except Exception:
            cases.append({'id': identity, 'status': 'FAIL', 'error': traceback.format_exc()})
    normalized = []
    for row in casebook:
        item = copy.deepcopy(row)
        item['historicalRecordedStatus'] = row['status']
        if item['status'] == 'PENDING_BASELINE_REPORT':
            item['status'] = 'NOT_RUN'
        normalized.append(item)
    write(out / 'baseline-before-assembly.json', normalized)
    for case in cases:
        row = next(c for c in normalized if c['id'] == case['id'])
        row.update(status=case['status'], location=str(out / 'result.json'),
                   resultPointer='/cases/' + str(cases.index(case)), scope='EXECUTED_BASELINE_ASSERTIONS',
                   error=case.get('error'), formalAdmission=False)
    write(out / 'baseline-after-assembly.json', normalized)
    changed = [p for p, h in bindings.items() if sha(p) != h]
    failures = [c for c in cases if c['status'] == 'FAIL']
    result = {'identity': profile['identity'], 'task': 'P87-02', 'scope': 'EXECUTED_BASELINE_ASSERTIONS',
              'status': 'PASS' if not failures and not changed else 'FAIL', 'cases': cases,
              'failures': failures, 'skips': [], 'changedInputs': changed, 'bindings': bindings,
              'corruptionControls': controls, 'historicalFailurePolicy': 'PRESERVED_NOT_CURRENT_DEFECT_COUNT',
              'baselineBefore': str(out / 'baseline-before-assembly.json'),
              'baselineAfter': str(out / 'baseline-after-assembly.json'),
              'limits': profile['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'result.json', result)
    print(json.dumps({'path': str(out / 'result.json'), 'sha256': sha(out / 'result.json'),
                      'status': result['status'], 'cases': [(c['id'], c['status']) for c in cases],
                      'controls': len(controls), 'bindings': len(bindings)}))
    if failures or changed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
