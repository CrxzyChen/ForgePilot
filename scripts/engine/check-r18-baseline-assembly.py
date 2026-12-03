"""Reconcile the original baseline criteria against executed full-size evidence."""
import base64
import hashlib
import json
from pathlib import Path
import struct
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R18-BASELINE-ASSEMBLY-v1.json'
bindings = {}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read(path):
    path = Path(path)
    bindings[str(path.resolve())] = digest(path)
    return json.loads(path.read_text(encoding='utf-8'))


def referenced(ref):
    assert digest(ref['path']) == ref['sha256'], ref['path']
    return read(ref['path'])


def gate(ref):
    result = referenced(ref)
    assert result['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    for path, expected in {**result['hashes'], **result['artifactHashes']}.items():
        assert digest(path) == expected, path
        bindings[str(Path(path).resolve())] = expected
    return result


def main():
    profile = read(PROFILE)
    contract = referenced(profile['contract'])
    plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    round_plan = next(row for row in plan['rounds'] if row['code'] == 'R18')
    originals = [dict(case, task=task['id'], kind=task['kind'])
                 for task in round_plan['tasks'] for case in task['cases']]
    assert originals == profile['originalCases'] == contract['originalCases']
    assert contract['fixture'] == round_plan['fixture']
    contract_result = gate(profile['contractExecution'])
    assert [(case['id'], case['status']) for case in contract_result['cases']] == [
        (f'P90-01-C{index}', 'PASS') for index in range(1, 5)]
    composition = referenced(profile['composition'])
    for ref in composition['gates']:
        gate(ref)
    fixture_rows = []
    for preset, ref in composition['native'].items():
        raw = referenced(ref)
        assert [raw['counts'][key] for key in ['gameplayObjects', 'animatedActors', 'materialParts']] == [1024, 32, 128]
        root = Path(raw['root'])
        manifest = read(root / 'scripts/runtime.json')
        scene = read(root / manifest['scene'])
        assert manifest['seed'] == 1801 and manifest['version'] == 'game-project/10'
        assert scene['space'] == preset
        prefix = 'static:sprite-' if preset == '2d' else 'static:mesh-'
        assert sum(row['id'].startswith(prefix) and row['enabled'] and row['visible'] for row in scene['objects']) == 1024
        for path, expected in raw['sourceHashes'].items():
            assert digest(path) == expected
            bindings[str(Path(path).resolve())] = expected
        assert len(raw['sessions']) == 2
        assert [row['batchSize'] for row in raw['sessions']] == [1, 8]
        assert all(row['closed'] and row['committedTicks'] == 144 for row in raw['sessions'])
        first, second = [dict(row['observation']) for row in raw['sessions']]
        assert first.pop('session') != second.pop('session')
        assert first == second and first['tick'] == 144 and not first['failed']
        fixture_rows.append({'preset': preset, 'counts': raw['counts'], 'root': str(root),
                             'nativeTicks': 288, 'singleBatchParity': True})
    assert {row['preset'] for row in fixture_rows} == {'2d', '3d', 'mixed'}

    observer = referenced(profile['observer'])
    assert observer['status'] == 'PASS_SCOPED_OBSERVER_STATE_AND_WORK_BASELINE'
    original = referenced(observer['originalFailure'])
    before = Path(observer['originalActor']['path'])
    after = Path(observer['correctedActor']['path'])
    for ref in [observer['originalActor'], observer['correctedActor'], *observer['basis']]:
        assert digest(ref['path']) == ref['sha256']
        bindings[str(Path(ref['path']).resolve())] = ref['sha256']
    removed = '      assert.deepEqual(rows[1]!.sourceWork, rows[0]!.sourceWork);\n'
    assert before.read_text().count(removed) == 1
    assert before.read_text().replace(removed, '') == after.read_text()
    assert len(original['failures']) == 3 and all('fingerprint' in row['error'] for row in original['failures'])
    for path, expected in {**original['hashes'], **original['artifactHashes']}.items():
        actual_path = before if Path(path).resolve() == after.resolve() else Path(path)
        assert digest(actual_path) == expected
        bindings[str(actual_path.resolve())] = expected
    observer_rows = []
    for item in observer['results']:
        raw = referenced(item['observation'])
        assert len(raw['rows']) == 2
        assert [row['mode'] for row in raw['rows']] == [
            {'observe': False, 'observeSdkAccess': False},
            {'observe': True, 'observeSdkAccess': True}]
        assert raw['rows'][0]['observationWork'] is None
        assert raw['rows'][1]['observationWork'] is not None
        assert raw['rows'][0]['checkpoint'] == raw['rows'][1]['checkpoint']
        modules = len(read(Path(raw['root']) / 'scripts/runtime.json')['modules'])
        for row in raw['rows']:
            assert row['closed'] and len(row['receipts']) == 18
            for index, receipt in enumerate(row['receipts']):
                assert receipt['failure'] is None and receipt['sequence'] == index
                assert receipt['start_tick'] == index * 8 and receipt['next_tick'] == (index + 1) * 8
                assert receipt['work']['module_compilations'] == modules
                if row['mode']['observeSdkAccess']:
                    assert receipt['world_work']['full_world_snapshots'] == 2
            saved = row['checkpoint']
            assert saved['status'] == 'loaded' and saved['dataVersion'] == 3
            blob = base64.b64decode(saved['data']['checkpoint']['base64'], validate=True)
            nav = raw['preset'] != '2d'
            assert blob[:8] == (b'AIGEXEC2' if nav else b'AIGEXEC1')
            metadata, solver = struct.unpack('<II', blob[8:16])
            assert len(blob) == 48 + metadata + solver
            domain = b'native-physics-execution-save/2' if nav else b'native-physics-execution-save/1'
            assert hashlib.sha256(domain + blob[8:16] + blob[48:]).digest() == blob[16:48]
            assert row['saveReceipt']['sha256'] == saved['sha256']
        observer_rows.append({'preset': raw['preset'], 'ticks': 288, 'normalCloses': 2,
                              'completeSolverSaveSha256': raw['rows'][0]['checkpoint']['sha256'],
                              'coldValidationSnapshots': 2, 'stableAdditionalSnapshots': 0})
    assert {row['preset'] for row in observer_rows} == {'2d', '3d', 'mixed'}
    failures = []
    for ref in profile['historicalFailures']:
        failure = referenced(ref)
        assert failure['status'] == 'FAIL' and failure['failures']
        failures.append({'ref': ref, 'failures': [{'id': row['id'], 'error': row['error']}
                                               for row in failure['failures']]})
    assert 'P90-02-C4-complete-numeric-method' in {
        task for item in contract['unresolved'] for task in item['blocks']}

    output = Path(tempfile.mkdtemp(prefix='run-', dir=ROOT / 'artifacts/engine-functional/r18-baseline-assembly'))
    cases = []
    for original_case in originals:
        entry = {'original': original_case, 'formalAdmission': False, 'qualification': 'NOT_RUN'}
        case_id = original_case['id']
        if case_id.startswith('P90-01-'):
            entry.update(execution='PASS_CONTRACT_SCOPE', evidence=[profile['contractExecution']], remaining='Full feature execution and formal dependency are separate.')
        elif case_id in profile['cases']:
            entry.update(execution='PASS_BASELINE_SCOPE', evidence=[profile['composition'], profile['observer']], remaining='Baseline evidence does not qualify implementation or numeric performance.')
        else:
            reasons = {
                'P90-02': profile['reasonForMissingNumericCase'],
                'P91-01': 'Complete human/AI authoring, real window preview, save/reopen, cancellation/failure/invalidation and three full journeys plus60minutes remain unexecuted as a combined profile.',
                'P91-02': 'Release/reference-machine numeric profile, complete frame and physical-input evidence, independent memory trend and observer qualification remain incomplete.',
                'P92-01': 'Full combined SDK/Studio/MCP/Player journey, approval/rejection, resource invalidation and default/measured window parity remain unexecuted.',
                'P92-02': 'Earlier implementation/integration/numeric qualification and formalR17dependency are incomplete; no round acceptance.'}
            entry.update(execution='NOT_RUN', evidence=[], remaining=reasons[original_case['task']])
        cases.append(entry)
    assert len(cases) == 24 and sum(row['execution'] != 'NOT_RUN' for row in cases) == 7
    book = output / 'original-case-baseline.json'
    book.write_text(json.dumps({'identity': 'r18-original-case-baseline/1', 'cases': cases,
                               'historicalFailures': failures, 'formalAdmission': False}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    assert [row['original'] for row in read(book)['cases']] == originals
    bindings[str(Path(__file__).resolve())] = digest(__file__)
    for path, expected in bindings.items():
        assert digest(path) == expected, path
    report = {'identity': 'r18-baseline-assembly/1', 'status': 'PASS_SCOPED_THREE_BASELINE_CRITERIA',
              'cases': [{'id': case_id, 'status': 'PASS_BASELINE_SCOPE'} for case_id in profile['cases']],
              'notRun': profile['notExecuted'], 'originalCases': {'path': str(book), 'sha256': digest(book)},
              'fixtures': fixture_rows, 'observers': observer_rows,
              'historicalFailureRuns': len(failures), 'sourceAndArtifactBindings': bindings,
              'numericMethod': 'INCOMPLETE', 'formalAdmission': False, 'qualification': 'NOT_RUN'}
    path = output / 'result.json'
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': str(path), 'sha256': digest(path), 'baselineCriteria': 3,
                      'contractAndBaselineCriteria': 7, 'boundFiles': len(bindings), 'formalAdmission': False}))


if __name__ == '__main__':
    (ROOT / 'artifacts/engine-functional/r18-baseline-assembly').mkdir(parents=True, exist_ok=True)
    main()
