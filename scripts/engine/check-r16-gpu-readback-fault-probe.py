"""Audit real GPU fault outcomes, unchanged dependencies, and preserved failures."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r16-gpu-readback-fault-probe'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


current_path = BASE/'run-q7cjq54j/result.json'
current = read(current_path)
assert current['status'] == 'PASS_SCOPED_GPU_FAULT_BOUNDARY' and current['changedInputs'] == []
hashes = {**current['hashes'], **current['artifactHashes'], str(current_path):sha(current_path)}
for p, h in hashes.items(): assert sha(p) == h, p
assert len(current['scopedModuleOverride']) == 1
override = current['scopedModuleOverride'][0]
assert Path(override['path']) == ROOT/'crates/player/src/window_gpu_profile.rs'
assert sha(override['previous']) == override['original'] and sha(override['path']) == override['current']
assert [c['mode'] for c in current['cases']] == ['empty', 'deadline', 'device-lost']
expected_reasons = ['GPU_PROFILE_EMPTY', 'GPU_PROFILE_DEADLINE', 'GPU_PROFILE_SCOPED_ERROR:']
for case, reason in zip(current['cases'], expected_reasons):
    assert case['status'] == 'PASS' and case['exit'] == 0 and case['stderr'] == ''
    assert json.loads(case['stdout']) == case['report']
    row, gpu = case['report'], case['report']['report']
    assert row['mode'] == case['mode'] and row['droppedProbeOwners'] is True and 0 <= row['callElapsedMs'] <= 500
    assert gpu['status'] == 'FAIL' and gpu['reason'].startswith(reason)
    assert gpu['timestampPeriodNs'] is None
    if case['mode'] == 'empty':
        assert gpu['queryPairs'] == 0 and gpu['samples'] == [] and gpu['scopeErrors'] == []
    else:
        assert gpu['queryPairs'] == 1 and len(gpu['samples']) == 1
        sample = gpu['samples'][0]
        assert sample['presentSubmitted'] is False and sample['observation']['id'] == 'offscreen-probe:1'
        assert sample['rawStart'] is sample['rawEnd'] is sample['renderPassMs'] is None
    if case['mode'] == 'device-lost':
        assert len(gpu['scopeErrors']) == 1 and 'map_async' in gpu['scopeErrors'][0]

preserved = []
for name in ['run-b5ppj5l3', 'run-a8enzzdp', 'run-seukqal6']:
    path = BASE/name/'result.json'
    old = read(path)
    assert old['status'] in ['FAIL', 'FAIL_GPU_FAULT_BOUNDARY'] and old['changedInputs'] == []
    mappings = {
        str(ROOT/'crates/player/src/window_gpu_profile.rs'):ROOT/'artifacts/engine-functional/r16-player-gpu-close-build/prepared-kh1Xoj/product-source-snapshot/window_gpu_profile.rs',
        str(ROOT/'scripts/engine/run-r16-gpu-readback-fault-probe.py'):BASE/('run-seukqal6' if name == 'run-seukqal6' else 'run-a8enzzdp')/'failed-driver.py',
    }
    if name == 'run-b5ppj5l3': mappings[str(ROOT/'scripts/engine/probe-r16-player-gpu-profile.rs')] = BASE/name/'failed-probe.rs'
    for p, h in {**old['hashes'], **old['artifactHashes']}.items():
        actual = mappings.get(p, Path(p))
        assert sha(actual) == h, str(actual)
        hashes[str(actual)] = h
    if name == 'run-seukqal6':
        assert [c['status'] for c in old['cases']] == ['PASS', 'PASS', 'FAIL']
        failed = old['cases'][-1]
        assert failed['exit'] == 1 and failed['report']['report']['status'] == 'PANIC'
        assert 'Buffer::map_async' in failed['stderr']
    else:
        assert old['cases'] == []
    hashes[str(path)] = sha(path)
    preserved.append(dict(path=str(path), status=old['status']))
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='audit-', dir=BASE))
record = dict(identity='r16-gpu-readback-fault-audit/1', status='PASS_SCOPED_GPU_FAULT_BOUNDARY',
    hashes=hashes, current=str(current_path), preservedFailures=preserved, cases=3,
    maxObserverCallMs=max(c['report']['callElapsedMs'] for c in current['cases']),
    scope='Current production GPU readback module, real empty/deadline/destroyed-device outcomes and owned probe-resource drops. Player release rebuild and full application fault retirement remain separate.',
    qualification='NOT_RUN', formalAdmission=False)
(out/'record.json').write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out/'record.json'), status=record['status'], cases=record['cases'])))
