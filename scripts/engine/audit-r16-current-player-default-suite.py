"""Independently check every compiled identity and retained ignore in the current suite."""
import copy
import ctypes
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
assert BASE.is_relative_to(ROOT / 'artifacts/engine-functional/r16-current-player-default-suite')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


spec = read(BASE / 'contract.json')
started = read(BASE / 'execution-start.json')
result = read(BASE / 'result.json')
stdout = (BASE / 'stdout.txt').read_text(encoding='utf8')
bindings = dict(spec['inputs'])
for p, expected in bindings.items():
    assert sha(p) == expected, p
for name in ['contract.json', 'execution-start.json', 'result.json', 'stdout.txt', 'stderr.txt']:
    bindings[str(BASE / name)] = sha(BASE / name)
bindings[str(Path(__file__).resolve())] = sha(__file__)
failure = ROOT / 'artifacts/engine-functional/r16-current-player-default-suite/preparation-failure-xp7task0/failure.json'
assert read(failure)['nativeActors'] == read(failure)['metadataProcesses'] == 0
bindings[str(failure)] = sha(failure)


def validate(contract, start, receipt, text):
    assert contract['status'] == 'FROZEN_BEFORE_DEFAULT_TEST_ACTOR'
    assert contract['qualification'] == receipt['qualification'] == 'NOT_RUN'
    assert contract['formalAdmission'] is receipt['formalAdmission'] is False
    assert contract['productSourceChanged'] is contract['originalTestsAndAssertionsChanged'] is receipt['productChanged'] is False
    assert receipt['status'] == 'TERMINAL_REQUIRES_CASE_COVERAGE_AUDIT'
    assert receipt['exitCode'] == 0 and receipt['changedInputs'] == []
    assert start['status'] == 'STARTED' and start['pid'] == receipt['pid']
    assert start['contractSha256'] == sha(BASE / 'contract.json')
    assert start['selectedEnvironment'] == contract['environment']
    command = [contract['testExecutable'], '--nocapture', '--test-threads=1']
    assert contract['command'] == start['command'] == receipt['command'] == command
    assert sha(contract['testExecutable']) == contract['testExecutableSha256']
    assert contract['sourceInputCount'] == 1682
    assert contract['compilerProfile'] == dict(opt_level='3', debuginfo=2, debug_assertions=True, overflow_checks=True, test=True)
    all_ids, ignored, selected = (contract[k] for k in ['allCompiledIdentities', 'ignoredIdentities', 'selectedNonignoredIdentities'])
    assert len(all_ids) == len(set(all_ids)) == 412
    assert len(ignored) == len(set(ignored)) == 110
    assert len(selected) == len(set(selected)) == 302
    assert selected == [n for n in all_ids if n not in set(ignored)]
    for name, expected in [('all', all_ids), ('ignored', ignored)]:
        listed = (BASE / (name + '-list.txt')).read_text(encoding='utf8').splitlines()
        assert [line[:-6] for line in listed if line.endswith(': test')] == expected
    assert len(contract['metadata']) == 2
    assert all(m['executedTests'] == m['gpuContexts'] == 0 and m['exitCode'] == 0 for m in contract['metadata'])
    assert re.findall(r'(?m)^running (\d+) tests$', text) == ['412']
    markers = list(re.finditer(r'(?m)^test ([A-Za-z0-9_:]+) \.\.\. ', text))
    assert [m.group(1) for m in markers] == all_ids
    outcomes = []
    for i, marker in enumerate(markers):
        end = markers[i + 1].start() if i + 1 < len(markers) else text.index('test result:', marker.end())
        body = text[marker.end():end].strip()
        identity = marker.group(1)
        if identity in ignored:
            assert body.startswith('ignored') and '\n' not in body, identity
            status = 'NOT_EXECUTED_NOT_ACCEPTED'
        else:
            assert body == 'ok' or body.endswith('\nok'), (identity, body[-200:])
            status = 'PASS'
        outcomes.append(dict(id=identity, status=status, bodyExecuted=identity in selected))
    summary = re.findall(r'(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in ([0-9.]+)s$', text)
    assert len(summary) == 1 and summary[0][:6] == ('ok', '302', '0', '110', '0', '0')
    return outcomes, float(summary[0][6])


outcomes, harness_seconds = validate(spec, started, result, stdout)
controls = []
mutations = [
    ('missing-selected-identity', 'contract', lambda x: x['selectedNonignoredIdentities'].pop()),
    ('wrong-ignore-identity', 'contract', lambda x: x['ignoredIdentities'].__setitem__(0, 'invented::ignored')),
    ('wrong-executable-digest', 'contract', lambda x: x.__setitem__('testExecutableSha256', '0' * 64)),
    ('qualification-promotion', 'contract', lambda x: x.__setitem__('qualification', 'PASS')),
    ('source-changed', 'result', lambda x: x.__setitem__('changedInputs', ['crates/player/src/main.rs'])),
    ('wrong-parent-pid', 'start', lambda x: x.__setitem__('pid', x['pid'] + 1)),
    ('filtered-command', 'result', lambda x: x['command'].append('--exact')),
]
for name, target, mutate in mutations:
    c, s, r = copy.deepcopy(spec), copy.deepcopy(started), copy.deepcopy(result)
    mutate(dict(contract=c, start=s, result=r)[target])
    try:
        validate(c, s, r, stdout)
    except AssertionError:
        controls.append(dict(id=name, status='REJECTED'))
    else:
        raise AssertionError('CORRUPTION_ACCEPTED: ' + name)
for name, altered in [
    ('missing-body-marker', stdout.replace('test ' + spec['selectedNonignoredIdentities'][0] + ' ... ', '', 1)),
    ('false-ignored-count', stdout.replace('302 passed; 0 failed; 110 ignored;', '302 passed; 0 failed; 0 ignored;', 1)),
]:
    try:
        validate(spec, started, result, altered)
    except AssertionError:
        controls.append(dict(id=name, status='REJECTED'))
    else:
        raise AssertionError('CORRUPTION_ACCEPTED: ' + name)
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.OpenProcess.argtypes = [ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32]
kernel.OpenProcess.restype = ctypes.c_void_p
handle = kernel.OpenProcess(0x1000, 0, result['pid'])
if handle:
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.CloseHandle(handle)
    raise AssertionError('PID_STILL_PRESENT_OR_REUSED')
assert ctypes.get_last_error() == 87, ctypes.get_last_error()
audit = dict(identity='r16-current-player-default-suite-audit/1', status='PASS_CURRENT_PLAYER_DEFAULT_302_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-executable-and-profile', 'unchanged-compiled-412-and-ignored-110', 'terminal-one-unfiltered-native-parent', 'every-302-original-body-and-complete-summary', 'all110-original-ignore-markers-not-executed', 'nine-corruptions-rejected']],
    hashes=bindings, corruptionControls=controls, outcomes=outcomes, nativeTestProcesses=1, metadataListProcesses=2,
    originalNonignoredBodyExecutions=302, passedOriginalNonignoredBodies=302, failedOriginalNonignoredBodies=0,
    compiledIgnoredBodies=110, executedIgnoredBodies=0, ignoredBodiesAccepted=False, harnessSeconds=harness_seconds,
    selectedIgnoredLedgerChanged=False, productChanged=False, originalAssertionsChanged=False,
    wholeRustRegressionQualification='NOT_RUN', qualification='NOT_RUN', formalAdmission=False, scope=spec['scope'])
with (BASE / 'audit-result.json').open('x', encoding='utf8') as stream:
    json.dump(audit, stream, indent=2)
print(json.dumps(dict(status=audit['status'], cases=len(audit['cases']), controls=len(controls), passed=302, ignoredNotExecuted=110, bindings=len(bindings))))
