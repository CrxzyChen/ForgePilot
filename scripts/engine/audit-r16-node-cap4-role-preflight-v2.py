"""Recompute a role-explicit startup screen; it is not workload admission."""
import copy, hashlib, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

spec, result = read(BASE / 'contract.json'), read(BASE / 'result.json')
assert spec['status'] == 'FROZEN_BEFORE_ACTORS' and spec['identity'] == result['identity'] == 'r16-node-cap4-role-preflight/1'
assert spec['order'] == ['default', 'cap4'] and len(spec['roles']) == 5
assert result['status'] == 'PASS_SYNTHETIC_MAIN_DIFFERENCE_NATIVE_BOUND_AND_RENDERER_ONLY'
assert result['mainOnlyClaim'] is False and result['actualWorkerWorkloadAdmission'] == 'NOT_RUN'
assert result['productChanged'] is False and result['qualification'] == 'NOT_RUN' and result['gameCycles'] == 0
for p, h in spec['hashes'].items():
    assert sha(p) == h, p
assert sha(spec['oldProbe']) == spec['oldProbeSha256']
assert sha(spec['priorFailedCap8']) == spec['priorFailedCap8Sha256']
assert read(spec['priorFailedCap8'])['status'] == 'FAIL_SYNTHETIC_NATIVE_WORKER_OR_RENDERER_BOUND'
assert read(BASE / 'execution-start.json')['contractSha256'] == sha(BASE / 'contract.json')
text = Path(spec['probe']).read_text(encoding='utf8')
for edit in reversed(spec['edits']):
    assert text.count(edit['after']) == 1
    text = text.replace(edit['after'], edit['before'])
assert text.replace('\r\n', '\n') == Path(spec['oldProbe']).read_text(encoding='utf8')
for role in spec['roles']:
    assert sha(role['source']) == role['sourceSha256']
    assert 'new Worker(' in Path(role['source']).read_text(encoding='utf8').splitlines()[role['line'] - 1]

def maximum(value):
    samples = value['spaces']
    assert len(samples) == 64 and [r['round'] for r in samples] == list(range(64))
    values = []
    for row in samples:
        current = [s for s in row['spaces'] if s['space_name'] == 'new_space']
        assert len(current) == 1
        size = current[0]['space_size']
        assert type(size) is int and size > 0
        values.append(size)
    measured = max(values)
    assert measured == value['maximumNewSpaceBytes']
    return measured

def recompute(value, mode):
    assert value['mode'] == mode and value['status'] == 'PASS'
    assert value['startup'] == (spec['flag'] if mode == 'cap4' else '') and value['rendererSwitch'] == ''
    assert value['forcedGc'] is value['productChanged'] is False and value['gameCycles'] == 0
    assert len(value['workerRoles']) == 5
    measured = dict(main=maximum(value['main']), renderer=maximum(value['renderer']), workers=[])
    for observation, role in zip(value['workerRoles'], spec['roles'], strict=True):
        assert {k: observation[k] for k in role} == role
        assert observation['observation']['threadExitCode'] == 0
        measured['workers'].append(maximum(observation['observation']))
    return measured

raws, rows = [], []
for index, mode in enumerate(spec['order']):
    value, process = read(BASE / (mode + '.json')), read(BASE / (mode + '-process.json'))
    assert process['exit'] == 0 and not process.get('error')
    assert process['args'] == ([f"--js-flags={spec['flag']}"] if mode == 'cap4' else []) + [spec['probe'], mode]
    assert read(BASE / ('phase-' + mode + '.json'))['pid'] == process['pid'] == result['rows'][index]['pid']
    measured = recompute(value, mode)
    summary = result['rows'][index]
    assert summary['mainMaximumBytes'] == measured['main'] and summary['rendererMaximumBytes'] == measured['renderer']
    assert [r['maximumBytes'] for r in summary['workerRoles']] == measured['workers']
    rows.append(dict(mode=mode, pid=process['pid'], maxima=measured, versions=value['versions']))
    raws.append(value)
assert rows[0]['pid'] != rows[1]['pid'] and rows[0]['versions'] == rows[1]['versions']
assert rows[0]['maxima'] == dict(main=16777216, renderer=16777216, workers=[8388608,16777216,16777216,16777216,16777216])
assert rows[1]['maxima'] == dict(main=8388608, renderer=16777216, workers=[8388608]*5)
differences = [dict(source=role['source'], defaultBytes=rows[0]['maxima']['workers'][i],
    candidateBytes=rows[1]['maxima']['workers'][i], unchanged=rows[0]['maxima']['workers'][i] == rows[1]['maxima']['workers'][i])
    for i, role in enumerate(spec['roles'])]
assert differences == result['workerDifferences'] and sum(not r['unchanged'] for r in differences) == 4
controls = []
for name, mutate in [
    ('missing-round', lambda r: r['main']['spaces'].pop()),
    ('boolean-space-size', lambda r: next(s for s in r['main']['spaces'][0]['spaces'] if s['space_name'] == 'new_space').update(space_size=True)),
    ('false-summary-maximum', lambda r: r['main'].update(maximumNewSpaceBytes=1)),
    ('flag-remained-for-renderer', lambda r: r.update(rendererSwitch=spec['flag'])),
    ('worker-source-role-swap', lambda r: r['workerRoles'].reverse()),
    ('nonzero-worker-exit', lambda r: r['workerRoles'][0]['observation'].update(threadExitCode=1)),
]:
    changed = copy.deepcopy(raws[1]); mutate(changed)
    try:
        recompute(changed, 'cap4')
    except (AssertionError, KeyError, StopIteration):
        controls.append(dict(id=name, status='PASS_REJECTED'))
    else:
        raise AssertionError(name)
hashes = copy.deepcopy(spec['hashes'])
for p in [BASE / 'contract.json', BASE / 'execution-start.json', BASE / 'result.json',
          *[BASE / (mode + suffix) for mode in spec['order'] for suffix in ['.json', '-process.json']],
          *[BASE / ('phase-' + mode + '.json') for mode in spec['order']], Path(__file__)]:
    hashes[str(p.resolve())] = sha(p)
failure = read(BASE / 'audit-v1-newline-failure.json')
assert failure['status'] == 'FAIL_AUDIT_REVERSAL_NEWLINE_COMPARISON_ONLY'
assert sha(failure['script']) == failure['scriptSha256']
hashes[str(BASE / 'audit-v1-newline-failure.json')] = sha(BASE / 'audit-v1-newline-failure.json')
hashes[failure['script']] = failure['scriptSha256']
audit = dict(identity='r16-node-cap4-role-preflight-audit/2', status='PASS_ROLE_EXPLICIT_SYNTHETIC_SCREEN_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-five-worker-option-source-bindings-and-exact-reversal',
        'two-terminal-parents-ten-workers-and-two-blank-renderers', 'all896-round-space-observations-recomputed',
        'main-native-renderer-screen-pass-four-other-worker-changes-explicit', 'six-corruptions-rejected-no-workload-or-policy-promotion']],
    hashes=hashes, rows=rows, differences=differences, controls=controls, parents=2, workerConfigurationCases=5,
    syntheticWorkerExecutions=10, totalRoundSpaceObservations=896, gameCycles=0,
    decision=result['decision'], mainOnlyClaim=False, actualWorkerWorkloadAdmission='NOT_RUN',
    productSourceChanged=False, productConfigurationAdopted=False, StudioMemoryLeakRootCause='UNRESOLVED',
    qualification='NOT_RUN', formalAdmission=False, scope=spec['scope'])
output = BASE / 'audit-result.json'
assert not output.exists(), 'ONE_SHOT_ALREADY_AUDITED'
output.write_bytes((json.dumps(audit, indent=2)+'\n').encode('utf8'))
print(json.dumps(dict(status=audit['status'], auditCases=5, rejections=6, bindings=len(hashes),
    main=[r['maxima']['main'] for r in rows], nativeWorker=[r['maxima']['workers'][0] for r in rows], otherChangedWorkerConfigurations=4)))
