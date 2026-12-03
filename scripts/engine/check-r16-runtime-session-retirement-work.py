"""Reassess explicit original session-close receipts; query errors are not absence."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-RUNTIME-SESSION-RETIREMENT-WORK.json'


def closed(raw, probe, detail):
    assert raw['pid'] == detail['pid'] and raw['birth'] == detail['birth']
    assert raw['observation'] is None
    assert raw['transport'] == dict(childProcesses=0, activeRequests=0, queuedRequests=0,
        queuedBytes=0, responseBufferBytes=0, timeoutHandles=0)
    assert probe['exit'] == 0 and not probe.get('error') and not probe['stderr']
    absence = json.loads(probe['stdout'])
    assert absence == raw['processAfterClose']
    assert absence['version'] == 'r16-process-absence/1' and absence['status'] == 'ABSENT'
    assert absence['rootPid'] == detail['pid'] and absence['expectedBirth'] == detail['birth']
    assert absence['rootBirth'] is None and absence['processes'] == []
    assert int(absence['afterUnixNs']) >= int(absence['beforeUnixNs']) > 0
    assert type(raw['closeMs']) in (int, float) and 0 <= raw['closeMs'] == detail['closeMs'] <= 2000
    return dict(pid=raw['pid'], birth=raw['birth'], observation=None, transport=raw['transport'],
        actualBirthBoundProcessAbsence=absence, liveSessionsAfterClose=0,
        scope='One ordinary headless NativeProjectSession host after acknowledged close: no observation, transport owner or process generation. Idle compiler workers are separate; no blanket Studio/Player registry claim.')


def main():
    def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
    policy = read(CONFIG)
    hashes, cache = {}, {}
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if path not in cache:
            with path.open('rb') as stream: cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
        assert expected is None or cache[path] == expected, str(path)
        hashes[str(path)] = cache[path]
    parents = {}
    for key, selected in policy['receipts'].items():
        bind(selected['path'], selected['sha256'])
        report = read(selected['path'])
        assert report['status'] == selected['status'] and not report['failures'] and not report['skips'] and not report['changedInputs']
        assert [c['id'] for c in report['cases']] == selected['caseIds'] and all(c['status'] == 'PASS' for c in report['cases'])
        for field in ('hashes', 'artifactHashes'):
            for path, expected in report.get(field, {}).items(): bind(path, expected)
        parents[key] = report
    for path, expected in policy['inputs'].items(): bind(path, expected)
    bind(CONFIG)
    runtime = parents['runtime']
    assert len(runtime['cases']) == 18
    raw_root = next(Path(p).parent for p in runtime['artifactHashes'] if Path(p).name == 'measurements.json')
    rows = []
    for case in runtime['cases']:
        detail = case['details']
        raw_path = raw_root / (detail['name'] + '-close.json')
        probe_path = raw_root / f"process-exit-{detail['pid']}-{detail['birth']}.json"
        assert str(raw_path) in runtime['artifactHashes'] and str(probe_path) in runtime['artifactHashes']
        rows.append(dict(name=detail['name'], closeReceipt=str(raw_path), absenceReceipt=str(probe_path),
            **closed(read(raw_path), read(probe_path), detail)))
    assert len({(r['pid'], r['birth']) for r in rows}) == 18
    detail = runtime['cases'][0]['details']
    raw, probe = read(rows[0]['closeReceipt']), read(rows[0]['absenceReceipt'])
    controls = []
    for name, mutate in [
        ('host-observation-not-released', lambda r,p,d:r.update(observation={'session':'still-live'})),
        ('child-owner-not-released', lambda r,p,d:r['transport'].update(childProcesses=1)),
        ('queued-operation-not-drained', lambda r,p,d:r['transport'].update(queuedRequests=1)),
        ('missing-transport-counter', lambda r,p,d:r['transport'].pop('timeoutHandles')),
        ('failed-absence-probe', lambda r,p,d:p.update(exit=1)),
        ('query-error-is-not-absence', lambda r,p,d:p.update(error='access denied')),
        ('diagnostic-stderr-is-not-clean-absence', lambda r,p,d:p.update(stderr='query failed')),
        ('wrong-session-birth', lambda r,p,d:d.update(birth='1')),
        ('absence-not-bound-to-close-receipt', lambda r,p,d:r['processAfterClose'].update(rootPid=1)),
        ('close-time-budget-exceeded', lambda r,p,d:r.update(closeMs=2001)),
    ]:
        r,p,d = copy.deepcopy(raw),copy.deepcopy(probe),copy.deepcopy(detail); mutate(r,p,d)
        try: closed(r,p,d)
        except AssertionError: controls.append(dict(id=name, status='PASS'))
        else: raise AssertionError(name)
    for name, mutate in [
        ('not-run-is-not-absence', lambda a:a.update(status='NOT_RUN')),
        ('live-generation-is-not-absence', lambda a:a.update(rootBirth=detail['birth'], processes=[{'pid':detail['pid']}]))]:
        r,p = copy.deepcopy(raw),copy.deepcopy(probe); a=json.loads(p['stdout']);mutate(a)
        p['stdout']=json.dumps(a);r['processAfterClose']=a
        try: closed(r,p,detail)
        except AssertionError: controls.append(dict(id=name,status='PASS'))
        else: raise AssertionError(name)
    tail = parents['tail']
    assert tail['scopedPassed'] == 19 and tail['unmeasured'] == ['liveSessionsAfterClose']
    work = copy.deepcopy(tail['work']); by_name = {r['metric']:r for r in work}
    assert by_name['liveSessionsAfterClose']['value'] is None
    by_name['liveSessionsAfterClose'].update(value=0, status='PASS_SCOPED', scope=rows[0]['scope'] + ' All18 original host closes verified.')
    assert len(work) == len(by_name) == 20 and all(r['status']=='PASS_SCOPED' for r in work)
    base = ROOT / 'artifacts/engine-functional/r16-runtime-session-retirement-work'
    base.mkdir(parents=True, exist_ok=True); out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    result = dict(identity=policy['identity'], status='PASS_SCOPED',
        cases=[dict(id='original18-acknowledged-close-host-and-process-owners',status='PASS',details=dict(rows=rows)),
            dict(id='failed-missing-not-run-and-live-close-evidence-rejected',status='PASS',details=dict(controls=controls)),
            dict(id='original20-work-metrics-observed-scopes-without-round-qualification',status='PASS')],
        failures=[],skips=[],changedInputs=[],hashes=hashes, work=work, scopedPassed=20,
        unmeasured=[], numericTimingMemoryNeutralityOrPhysicalSwitchAdmitted=False,
        originalClosingCaseVector=['FAIL']*4, qualification='NOT_RUN',formalAdmission=False,scope=policy['scope'])
    path=out/'result.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),sessions=len(rows),controls=len(controls),scopedPassed=20,bindings=len(hashes))),flush=True)


if __name__ == '__main__': main()
