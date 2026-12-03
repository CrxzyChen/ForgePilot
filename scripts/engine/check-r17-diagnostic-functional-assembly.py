"""Execute original P88-02 functional criteria over current, immutable raw evidence."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-DIAGNOSTIC-FUNCTIONAL-ASSEMBLY-v1.json'
PRESETS = ['2d', '3d', 'mixed']


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def entries(rows):
    assert len(rows) == 9
    assert {(r['preset'], r['entry']) for r in rows} == {(p, e) for p in PRESETS for e in ['human-service', 'source-mcp', 'packaged-mcp']}
    assert all(r['status'] == 'PASS' for r in rows)


def costs(rows):
    entries(rows)
    for row in rows:
        assert row['disabled']['value']['status'] == row['restartDisabled']['value']['status'] == 'DISABLED'
        system = row['repeated']['value']
        assert system['status'] == 'OBSERVED' and system['qualification'] == 'NOT_EVALUATED'
        sample = system['sample']
        assert sample['startTick'] == 0 and sample['committedThroughTick'] == 1
        assert sample['data']['complete'] and sample['data']['dropped_records'] == 0
        assert sample['data']['max_records'] == 256 and sample['data']['max_returned_bytes'] == 524288
        assert len(sample['data']['records']) == 1
        record = sample['data']['records'][0]
        assert (record['system_id'], record['module_id'], record['source'], record['tick']) == ('system:neutral', 'module:neutral', 'scripts/neutral.ts', 0)
        assert record['call_succeeded'] and record['callback_calls'] == 1
        assert math.isfinite(record['elapsed_ms']) and record['elapsed_ms'] >= 0
        resources = row['resources']['value']['sample']['preparation']
        assert resources['status'] == 'PREPARED' and resources['data']['complete']
        assert resources['data']['droppedRecords'] == 0
        assert len(resources['data']['records']) == (2 if row['preset'] == '2d' else 4)
        catalog = read(Path(row['root']) / 'assets/native-resources.json')['resources']
        for resource in resources['data']['records']:
            assert resource['operationSucceeded'] and resource['errorCode'] is None
            assert resource['elapsedMs'] >= 0 and math.isfinite(resource['elapsedMs'])
            assert resource['contentHash'] == sha(Path(row['root']) / resource['path'])
            for owner in resource['resources']:
                source = next(item for item in catalog if item['id'] == owner['id'])
                assert source['projectPath'] == resource['path'] and source['sourceHash'] == owner['expectedHash']
        assert row['unsupported']['value']['status'] == 'UNAVAILABLE'
        assert row['unsupported']['value']['reason'] == 'NOT_IMPLEMENTED'
        assert row['preserved']['value']['sessionId'] == row['enabled']['value']['sessionId']
        assert row['nextSample']['value']['sample']['committedThroughTick'] == 2
        assert row['nextSample']['value']['sample']['data']['records'][0]['tick'] == 1
        assert row['noSession']['value']['status'] == 'NO_SESSION'


def build_errors(rows):
    entries(rows)
    for row in rows:
        assert row['sourceRestored'] and row['noOutput']
        assert [c['label'] for c in row['calls']] == ['invalid-config', 'missing-config', 'source-hash', 'derived-hash']
        invalid, missing, source, derived = [c['error'] for c in row['calls']]
        assert invalid['code'] == 'BUILD_CONFIG_INVALID' and missing['code'] == 'BUILD_CONFIG_READ_FAILED'
        for error, name, cause in [(invalid, 'development', 'SyntaxError'), (missing, 'release', 'ENOENT')]:
            assert error['details']['path'] == f'build/windows.{name}.json'
            assert error['details']['operation'] == 'build.windows' and error['details']['cause']['code'] == cause
            assert error['details']['cause']['message']
        for error, field in [(source, 'sourceHash'), (derived, 'derivedHash')]:
            assert error['code'] == 'NATIVE_RESOURCE_HASH_MISMATCH'
            assert error['details'] == dict(resourceId=row['resourceId'], path='assets/neutral-tone.wav', catalogPath='assets/native-resources.json', field=field, expectedHash=row['expectedHash'], actualHash=row['actualHash'])


def replay(rows):
    assert len(rows) == 9
    assert [r['preset'] for r in rows[:3]] == PRESETS
    for row in rows[:3]:
        assert row['first']['passed'] is False and row['first']['comparison'] == 'NOT_RUN'
        assert row['second']['passed'] and row['ai']['passed']
        assert row['second']['hashes'] == row['ai']['hashes']
        assert len(row['second']['hashes']) == 24 and all(h['matched'] for h in row['second']['hashes'])
        assert row['first']['fullHistoryRetained'] == row['second']['fullHistoryRetained'] == row['ai']['fullHistoryRetained'] == 0
    for row in rows[3:6]:
        assert row['invalidRejects'] == 4
        assert row['mismatch']['passed'] is False and row['mismatch']['status'] == 'failed'
        assert len(row['mismatch']['hashes']) == 24 and all(h['matched'] is False for h in row['mismatch']['hashes'])
        assert row['failed']['passed'] is False and row['failed']['tick'] == 5
        assert row['failed']['diagnostics'] == [dict(code='SDK_SYSTEM_FAILED', severity='error', message='NEUTRAL_REPLAY_SCRIPT_FAILURE', file='scripts/neutral.ts', tick=5, systemId='system:neutral')]
    assert all(r['preCancelled'] and r['sourceConflictPreserved'] and r['subsequentReplayCompleted'] for r in rows[6:])


def logs(rows):
    assert len(rows) == 13
    for row in rows[:3]:
        assert row['human']['inputLogId'] == row['ai']['inputLogId']
        assert row['human']['ticks'] == row['ai']['ticks'] == 24
        assert row['human']['inputs'] == row['ai']['inputs'] == 23
        assert row['humanReplay']['hashes'] == row['aiReplay']['hashes']
        assert row['livePreviewIdentitiesPreserved'] and row['sourceWrites'] == 0
    for row in rows[3:6]:
        assert all(row[k] for k in ['pendingRejected', 'tamperRejected', 'tickOverflowReleased', 'inputOverflowReleased'])
    for row in rows[9:12]:
        assert row['recording'] == 'DISABLED' and row['completeInputHistoryRetained'] == 0
    live = rows[-1]
    assert live['actualOverflow']['tick'] == 3601 and live['afterOverflowSimulationContinues'] == 3602
    assert live['actualOverflow']['nativeInputRecording']['reason'] == 'TICK_LIMIT'
    assert live['failedSession']['status'] == 'failed' and live['failedExportRejected']


def main():
    profile = read(PROFILE)
    base = ROOT / 'artifacts/engine-functional/r17-diagnostic-functional-assembly'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    bindings, cache, controls = {}, {}, []

    def bind(path, expected=None):
        path = str((ROOT / path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        assert expected is None or bindings[path] == expected, path
        return path

    def document(name):
        if name not in cache:
            ref = profile['references'][name]
            value = read(bind(ref['path'], ref['sha256']))
            for field in ['hashes', 'artifactHashes', 'bindings']:
                for path, digest in value.get(field, {}).items():
                    bind(path, digest)
            if name in profile['gateCounts']:
                assert value['status'] == 'PASS' and len(value['cases']) == profile['gateCounts'][name]
                assert all(c['status'] == 'PASS' for c in value['cases'])
                assert value['failures'] == value['skips'] == value['changedInputs'] == []
            cache[name] = value
        return cache[name]

    def artifact(name, suffix='observations.json'):
        paths = [p for p in document(name)['artifactHashes'] if p.endswith(suffix)]
        assert len(paths) == 1, (name, suffix)
        return read(paths[0])

    def helper(name, path):
        spec = importlib.util.spec_from_file_location(name, bind(path))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def host_parity():
        record = document('hostAudit')
        assert record['status'] == 'PASS_CURRENT_FOUR_HOST_COMPONENT_PARITY'
        validator = helper('host_evidence', 'scripts/engine/check-r17-current-host-evidence.py')
        for preset, count in zip(PRESETS, [13, 17, 19], strict=True):
            validator.verify_row(artifact('hosts', preset + '-observations.json'), count)

    def c1():
        costs(artifact('costs'))
        build_errors(artifact('errors'))
        replay(artifact('replay'))
        host_parity()
        authored = document('authoring')
        assert [c['status'] for c in authored['cases']] == ['PASS'] * 4
        assert authored['failures'] == authored['skips'] == authored['changedInputs'] == []
        return dict(costEntryCases=9, attributedSystemRows=18, attributedResourceRows=30, replayHashComparisons=144, completedSourceJourneys=3, sourceUnavailablePlayerRuns=3, componentParityTicks=288)

    def c2():
        build_errors(artifact('errors'))
        replay(artifact('replay'))
        rows = artifact('budgets'); entries(rows)
        budget_profile = document('budgetProfile')
        for row in rows:
            assert row['sourceUnchanged']
            for request in row['requests'][:2]:
                assert request['error']['code'] == 'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'
                assert request['error']['details'] == dict(path=budget_profile['largePath'], maxReturnedDiagnosticBytes=budget_profile['maxReturnedDiagnosticBytes'])
            assert len(row['requests'][2]['value']) == budget_profile['expectedSmallRows']
            assert row['requests'][2]['value'] == row['requests'][-1]['value']
        logs(artifact('logs'))
        return dict(addressedBuildAndResourceFailures=36, diagnosticBudgetRejects=18, scriptFailuresAtTick5=3, mismatchingReplayTicksRejected=72, missingExpectedHashesStayNotPassed=3, failedSessionExportRejected=True)

    def c3():
        logs(artifact('logs')); replay(artifact('replay')); host_parity()
        tick_validator = helper('baseline_evidence', 'scripts/engine/check-r17-baseline-assembly.py')
        tick_validator.validate_ticks(artifact('ticks', 'raw-samples.json'))
        for preset in PRESETS:
            row = artifact('templates', preset + '-observations.json')
            assert row['localSourcesBefore'] == row['localSourcesAfter']
            assert row['existingBefore'] == row['existingAfter'] and row['reopenCount'] == 4
        return dict(defaultEditedObservedTicks=216, exactStateComparisons=144, inputLogLimit=3600, overflowContinuesThroughTick=3602, reopenedTemplateProjects=12, offlinePlayerRuns=3)

    def c4():
        costs(artifact('costs')); logs(artifact('logs'))
        cold = artifact('cold')
        assert len(cold) == 3 and [r['preset'] for r in cold] == PRESETS
        for row in cold:
            assert row['reply']['id'] == 1 and row['payloadParity'] and row['sourceUnchanged']
            assert row['exit']['code'] == 0 and row['exit']['forced'] is False
            assert row['launchMs'] >= row['requestMs'] >= 0
        builds = artifact('buildPhases')
        successful = [row for row in builds if 'report' in row]
        assert len(successful) == 12
        for row in successful:
            assert row['sourceBefore'] == row['sourceAfter']
            if row['mode'] == 'default':
                assert row['sample'] is None
            else:
                assert row['sample']['complete'] and row['sample']['state'] == 'SUCCEEDED'
        mcp = artifact('mcpBuildPhases')
        assert len(mcp) == 7 and mcp[0]['defaultUnchanged']
        for row in mcp[1:]:
            assert row['status'] == 'PASS' and row['sourceRestored'] and row['outputUnchangedOnFailure']
            calls = [c for c in row['calls'] if c['name'] == 'build.windows' and c['reply']['result']['isError'] is False]
            assert len(calls) == 4
            for first, second in [calls[:2], calls[2:]]:
                assert first['reply']['result']['structuredContent']['files'] == second['reply']['result']['structuredContent']['files']
                assert '_meta' not in first['reply']['result']
                assert second['reply']['result']['_meta']['ai-game/build-cost']['complete']
        return dict(freshProcessBuilds=3, directServiceBuilds=12, ordinaryMcpBuilds=24, defaultFullHistoryRows=0, coldBuildAndHotPreviewEvidenceSeparate=True, numericalPerformanceQualification='NOT_RUN')

    bind(PROFILE); bind(__file__)
    plan = document('plan'); original = document('originalContract')
    task = next(t for r in plan['rounds'] if r['code'] == 'R17' for t in r['tasks'] if t['id'] == 'P88-02')
    assert profile['caseIds'] == [c['id'] for c in task['cases']]
    for case in task['cases']:
        previous = next(c for c in original['caseParameters'] if c['id'] == case['id'])
        assert all(previous[key] == case[key] for key in ['scenario', 'expected'])
    document('headlessAudit')
    cases = []
    for identity, check in zip(profile['caseIds'], [c1, c2, c3, c4], strict=True):
        try:
            cases.append(dict(id=identity, status='PASS', details=check()))
        except Exception:
            cases.append(dict(id=identity, status='FAIL', error=traceback.format_exc()))
        print(json.dumps(dict(case=identity, status=cases[-1]['status'])), flush=True)
    for name, rows, check, corrupt in [
        ('missing-cost-preset', artifact('costs'), costs, lambda r: r.pop()),
        ('wrong-resource-field', artifact('errors'), build_errors, lambda r: r[0]['calls'][2]['error']['details'].update(field='wrong')),
        ('missing-evidence-fake-pass', artifact('replay'), replay, lambda r: r[0]['first'].update(passed=True)),
        ('recording-overflow-stops-simulation', artifact('logs'), logs, lambda r: r[-1].update(afterOverflowSimulationContinues=3601)),
    ]:
        damaged = copy.deepcopy(rows); corrupt(damaged)
        try:
            check(damaged)
        except AssertionError:
            controls.append(dict(id=name, status='PASS', corruptEvidenceRejected=True))
        else:
            raise AssertionError('Accepted damaged evidence: ' + name)
    changed = [path for path, digest in bindings.items() if sha(path) != digest]
    failures = [case for case in cases if case['status'] != 'PASS']
    result = dict(identity=profile['identity'], task='P88-02', scope='CURRENT_ORIGINAL_DIAGNOSTIC_REPLAY_BUILD_FUNCTIONAL_CRITERIA', status='PASS' if not failures and not changed else 'FAIL', cases=cases, failures=failures, skips=[], changedInputs=changed, bindings=bindings, corruptionControls=controls, limits=profile['limits'], qualification='NOT_RUN', formalAdmission=False)
    target = out / 'result.json'; target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(path=str(target), sha256=sha(target), status=result['status'], cases=len(cases), bindings=len(bindings))), flush=True)
    if result['status'] != 'PASS':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
