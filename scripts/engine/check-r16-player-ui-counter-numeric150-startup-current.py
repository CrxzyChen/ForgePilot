"""Combine the preserved first pair with the originally unexecuted two pairs."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-PLAYER-UI-COUNTER-NUMERIC150-STARTUP-CURRENT.json'


def ownership(raw):
    start, end, identity = raw['ownedStartup'], raw['nativeEnd'], raw['identity']
    assert start['status'] == 'CREATED_SUSPENDED'
    assert type(start['playerPid']) is int and type(start['brokerPid']) is int
    assert start['playerPid'] == identity['pid'] and start['playerPid'] != start['brokerPid']
    assert start['startUtcTicks'] == identity['startUtcTicks']
    assert int(start['startUtcTicks']) == int(start['birthFileTime100ns']) + 504911232000000000
    assert end['playerPid'] == start['playerPid'] and end['brokerPid'] == start['brokerPid']
    assert end['birthFileTime100ns'] == end['afterExitBirthFileTime100ns'] == start['birthFileTime100ns']
    assert end['status'] == 'EXITED' and end['nativeExitCode'] == 0
    assert end['nativeProcessSignaled'] is True and end['controlledTermination'] is False
    assert start['selectedMonitor']['dpi'] == [144, 144]
    assert end['requestSha256'] == start['requestSha256']


def main():
    def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
    hashes = {}
    projected = []
    policy = read(CONFIG)
    projections = policy['sourceProjections']
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        for projection in projections:
            if path == (ROOT / projection['source']).resolve() and expected == projection['originalSha256']:
                bind(projection['snapshot'], expected)
                bind(projection['source'], projection['currentSha256'])
                if projection not in projected: projected.append(projection)
                return
        if str(path) not in hashes:
            with path.open('rb') as f: hashes[str(path)] = hashlib.file_digest(f, 'sha256').hexdigest()
        assert expected is None or hashes[str(path)] == expected, str(path)
    policy = read(CONFIG)
    compatibility = read(policy['compatibilityReceipt'])
    assert compatibility['status'] == 'PASS_METADATA_COMPATIBILITY_ONLY'
    assert compatibility['validNativeMetadataChecks'] == 24 and len(compatibility['rejections']) == 144
    assert all(c['status'] == 'PASS' for c in compatibility['rejections'])
    assert compatibility['sourceProjections'] == projections and compatibility['nativeWorkRerun'] is False
    for p, h in compatibility['hashes'].items(): bind(p, h)
    for p, h in policy['inputs'].items(): bind(p, h)
    bind(CONFIG)
    earlier = read(policy['firstPair']); later = read(sys.argv[1]); bind(sys.argv[1])
    assert [r['status'] for r in earlier['cases']] == ['PASS', 'PASS', 'FAIL', 'FAIL', 'FAIL', 'FAIL']
    assert earlier['status'] == 'FAIL' and not earlier['changedInputs'] and not earlier['skips']
    assert 'STARTUP_OWNER_EXITED_BEFORE_CREATION' in earlier['cases'][2]['error']
    assert all('PREREQUISITE_NOT_RUN' in r['error'] for r in earlier['cases'][3:])
    assert later['status'] == 'PASS' and [r['status'] for r in later['cases']] == ['PASS'] * 4
    assert not later['failures'] and not later['skips'] and not later['changedInputs']
    for receipt in (earlier, later):
        for field in ('hashes', 'artifactHashes'):
            for p, h in receipt[field].items(): bind(p, h)

    # Apply only the declared pre-render continuation adapter in reverse.
    method = read(policy['continuationMethod'])
    text = Path(method['generatedCollector']).read_text(encoding='utf8')
    for patch in reversed(method['patches']):
        assert text.count(patch['after']) == patch['count']
        text = text.replace(patch['after'], patch['before'])
    assert text == Path(method['previousCollector']).read_text(encoding='utf8')
    previous = read(method['previousMethod'])
    for patch in reversed(previous['patches']):
        assert text.count(patch['after']) == 1
        text = text.replace(patch['after'], patch['before'])
    original_method = read(previous['originalMethod'])
    assert text == Path(original_method['generatedCollector']).read_text(encoding='utf8')
    for patch in reversed(original_method['patches']):
        assert text.count(patch['after']) == 1
        text = text.replace(patch['after'], patch['before'])
    assert text == Path(original_method['original']).read_text(encoding='utf8')

    # Reuse exact raw-accounting logic, with explicit144DPI geometry only.
    baseline_source = (ROOT / policy['rawAccounting']).read_text(encoding='utf8')
    baseline_tree = ast.parse(baseline_source)
    function = next(n for n in baseline_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'validate')
    function_source = ast.get_source_segment(baseline_source, function)
    for before, after in policy['rawAccountingGeometry']:
        assert function_source.count(before) == 1
        function_source = function_source.replace(before, after)
    space = dict(json=json, math=math)
    exec(compile(function_source, policy['rawAccounting'], 'exec'), space)
    validate = space['validate']
    old_cursor = (ROOT / policy['originalCursorAudit']).read_text(encoding='utf8')
    before, after = policy['cursorCapacityPredicate']
    assert old_cursor.count(before) == 1
    assert 'const MAX_RECORDS: usize = 4096;' in (ROOT / 'crates/player/src/native_audio_cursor_trace.rs').read_text()
    cursor_tree = ast.parse(old_cursor.replace(before, after))
    cursor = next(n for n in cursor_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'cursors')
    exec(compile(ast.Module(body=[cursor], type_ignores=[]), policy['originalCursorAudit'], 'exec'), space)
    cursors = space['cursors']
    budgets = read('docs/design/R16-MEASUREMENT-CONTRACT.json')['budgets']
    cases = earlier['cases'][:2] + later['cases']
    rows, originals = [], []
    for i, case in enumerate(cases):
        repetition, observed = i // 2, bool(i % 2)
        assert case['details']['repetition'] == repetition and case['details']['observed'] is observed
        receipt = earlier if repetition == 0 else later
        paths = receipt['artifactHashes']
        raw_path = next(Path(p) for p in paths if Path(p).name == f'raw-{repetition}-{str(observed).lower()}.json')
        raw = read(raw_path)
        ownership(raw)
        measured = validate(raw, None, observed, budgets, cursors)
        detail = case['details']
        assert measured['values'] == detail['values'] and not detail['failures']
        assert detail['afterExit']['processes'][0]['status'] == 'NOT_RUN'
        assert 'rssBytes' not in detail['afterExit']['processes'][0]
        assert detail['qualification'] == 'NOT_RUN'
        launch_root = raw_path.parent / f'launch-{repetition}-{str(observed).lower()}'
        request_path = launch_root / 'request.json'; request = read(request_path)
        assert hashlib.sha256(request_path.read_bytes()).hexdigest() == raw['ownedStartup']['requestSha256']
        assert read(launch_root / 'owned-start.json') == raw['ownedStartup']
        assert read(launch_root / 'native/launch.json') == raw['nativeEnd']
        assert raw['ownedStartup']['nativeArguments'] == [raw['binary']] + raw['args']
        assert request['sampledFrames'] == 1320 and request['observed'] is observed
        for p, h in request['inputs'].items(): bind(p, h)
        if repetition:
            assert read(launch_root / 'native/created.json') == raw['ownedStartup']
        rows.append(measured); originals.append(raw)
    assert len({(r['identity']['pid'], r['identity']['startUtcTicks']) for r in rows}) == 6
    pairs = [dict(repetition=i, off=rows[2*i]['values'], on=rows[2*i+1]['values'],
                  onMinusOff={k: rows[2*i+1]['values'][k] - rows[2*i]['values'][k] for k in rows[2*i]['values']}) for i in range(3)]
    controls = []
    for name, mutate in [
        ('broker-PID-is-not-Native', lambda r: r['ownedStartup'].update(playerPid=r['ownedStartup']['brokerPid'])),
        ('wrong-Native-start-clock', lambda r: r['ownedStartup'].update(startUtcTicks='1')),
        ('wrong-ended-birth', lambda r: r['nativeEnd'].update(afterExitBirthFileTime100ns='1')),
        ('unsignaled-owned-process', lambda r: r['nativeEnd'].update(nativeProcessSignaled=False)),
        ('failed-Native-exit', lambda r: r['nativeEnd'].update(nativeExitCode=71)),
        ('controlled-termination-is-not-success', lambda r: r['nativeEnd'].update(controlledTermination=True)),
    ]:
        changed = copy.deepcopy(originals[0]); mutate(changed)
        try: ownership(changed)
        except AssertionError: controls.append(dict(id=name, status='PASS'))
        else: raise AssertionError(name)
    for name, mutate in [
        ('wrong-counter-mode', lambda r: r.update(observed=True)),
        ('wrong-counter-environment', lambda r: r.update(uiWorkEnvironment='1')),
        ('missing-process-read', lambda r: r['observations'][0]['os']['processes'][0].update(status='NOT_RUN')),
        ('bool-process-cpu', lambda r: r['observations'][0]['os']['processes'][0].update(cpuMs=False)),
    ]:
        changed = copy.deepcopy(originals[0]); mutate(changed)
        try: validate(changed, None, False, budgets, cursors)
        except AssertionError: controls.append(dict(id=name, status='PASS'))
        else: raise AssertionError(name)
    original = read(policy['originalAuditReceipt'])
    assert original['windows'] == rows and original['pairs'] == pairs and original['controls'] == controls
    assert len(projected) == 2 and all(p in projected for p in projections)
    for p, expected in hashes.items():
        with Path(p).open('rb') as f: assert hashlib.file_digest(f, 'sha256').hexdigest() == expected, p
    out = Path(tempfile.mkdtemp(prefix='audit-', dir=ROOT / 'artifacts/engine-functional/r16-player-ui-counter-numeric150-startup-continuation'))
    result = dict(identity=policy['identity'], status='PASS_SCOPED_ACTUAL150_NUMERIC_BUDGETS',
                  cases=[dict(id=k, status='PASS') for k in policy['caseIds']], failures=[], skips=[],
                  changedInputs=[], hashes=hashes, sourceReadmission=projected,
                  originalAuditReceipt=policy['originalAuditReceipt'], compatibilityReceipt=policy['compatibilityReceipt'],
                  firstPair=policy['firstPair'], continuation=sys.argv[1],
                  windows=rows, pairs=pairs, controls=controls, actualDpi=144,
                  totalSampledPresentations=7920, totalPresented=sum(r['allPresentedFrames'] for r in rows),
                  exactSelectedFrameQueryPairs=3600, actualAudioPairs=192,
                  preservedSuccessfulParentsNotRerun=2, actualContinuationNativeWindows=4,
                  originalStartupGateFailurePreserved=True, originalSix100DpiFailuresPreserved=True,
                  selectedConfiguration='AI_GAME_PLAYER_OBSERVE_UI_WORK',
                  commonFrameAndAudioInstrumentationStillEnabled=True,
                  wholeCounterOptionNumericNeutrality='INCOMPLETE', actual200Numeric='NOT_RUN',
                  StudioGpuQualification='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
                  formalProgress=33, scope=policy['scope'], R17WorkOrderApproved=False)
    path = out / 'result.json'; path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), windows=6,
                          preservedFirstPair=2, newlyCompletedWindows=4,
                          frameQueryPairs=3600, audioPairs=192, controls=len(controls))), flush=True)


if __name__ == '__main__': main()
