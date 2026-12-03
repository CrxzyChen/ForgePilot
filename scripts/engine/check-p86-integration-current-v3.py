"""Assemble current integration cases, preserving unsuccessful qualification.

C1-C3 are reused only with every source/artifact binding checked. C4 uses new
ordinary-window functional journeys and independent audits. Historical latency
failures stay failed; this neither retries them nor qualifies performance.
"""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-P86-INTEGRATION-CURRENT-ASSEMBLY-V3.json'


def main():
    spec = importlib.util.spec_from_file_location('p86_bindings', ROOT/'scripts/engine/check-r16-scheduled-audio-source-readmission.py')
    a = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(a)
    a.source_map = {}
    policy = a.read(CONFIG)
    a.bind(policy['criteria']['path'], policy['criteria']['sha256'])
    owner = a.read(policy['ownerDeferral'])
    assert owner['ownerInstruction'] == '没有 先跳过'
    assert owner['workOrder']['nextTask'] == 'P86-01'
    assert owner['status'] == 'TEMPORARILY_DEFERRED_BY_OWNER'
    previous = a.receipt(policy['previousAssembly'], status='FAIL')
    assert previous['measurementVersion'] == 'r16-p86-integration-current-assembly/2'
    assert previous['failures'] == ['P86-01-C4'] and previous['admissionValidationError'] is None
    assert [c['status'] for c in previous['cases']] == ['PASS', 'PASS', 'PASS', 'FAIL']
    assert [c['id'] for c in previous['cases']] == policy['caseIds']
    assert len(previous['rejectionControls']) == 11 and all(c['status'] == 'PASS' for c in previous['rejectionControls'])
    player = a.receipt(policy['playerAudit'])
    collection = a.receipt(policy['playerCollection'])
    assert Path(player['collection']).resolve() == (ROOT/policy['playerCollection']).resolve()
    assert [c['status'] for c in player['cases']] == ['PASS']*3
    assert len(collection['cases']) == 9 and not collection['notExecutedPairs']
    p = player['cases'][1]['details']
    expected = dict(parents=6, originalAssertions=180, committedDecisionEvents=138,
                    uiAcceptedInputs=180, pairedRgbImages=9, audioCursorPairs=192, hooksRetired=30,
                    physicalParentsReused=2, physicalParentsNew=4)
    assert all(p[k] == v for k, v in expected.items())
    assert player['cases'][2]['details']['rejected'] == 16
    assert player['historicalCause'] == collection['historicalCause'] == 'UNEXPLAINED'
    assert not player['formalCaseAdmission'] and player['qualification'] == 'NOT_RUN'
    studio = a.receipt(policy['studioAudit'])
    gate = a.receipt(policy['studioGate'])
    assert studio['gate'] == policy['studioGate'] and len(gate['cases']) == 7
    assert len(studio['windows']) == 6 and studio['actions'] == 120 and studio['audioPairs'] == 192
    assert [(w['dpi'], w['mode']) for w in studio['windows']] == [(d,m) for d in [1,1.5,2] for m in ['off','on']]
    assert all(w['actions'] == 20 and w['p95UpperBoundMs'] <= 100 for w in studio['windows'])
    assert studio['comparisons'] == [dict(dpi=d,exactRgbImagePairs=43,semanticActions=20) for d in [1,1.5,2]]
    assert studio['buildSpecializationVerified'] and not studio['productChange'] and studio['qualification'] == 'NOT_RUN'
    method = a.read(policy['studioMethod'])
    for name in ['originalProducer','generatedProducer','originalWindow','generatedWindow','originalAudit','generatedAudit']:
        a.bind(method[name], method[name+'Sha256'])
    original = (ROOT/method['originalWindow']).read_text(encoding='utf8')
    addressed = re.sub(r"from '(\.[^']+)'", lambda m: "from '"+(ROOT/method['originalWindow']).parent.joinpath(m[1]).resolve().as_uri()+"'", original)
    addressed = addressed.replace("const contract='docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json',spec=", "const contract='docs/testing/R16-P86-STUDIO-COUNTER-ENTRY.json',spec=")
    assert Path(method['generatedWindow']).read_text(encoding='utf8') == addressed
    audit = (ROOT/method['originalAudit']).read_text(encoding='utf8')
    audit = audit.replace('ROOT=Path(__file__).resolve().parents[2]', 'ROOT=Path('+json.dumps(str(ROOT))+')')
    audit = audit.replace("spec=read('docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json')", "spec=read('docs/testing/R16-P86-STUDIO-COUNTER-ENTRY.json')")
    assert Path(method['generatedAudit']).read_text(encoding='utf8') == audit
    a.receipt(method['nativeRuntimeApplicability'])
    retained = previous['cases'][3]['details']['retainedUiOptionFailures']
    assert retained == ['dpi-1.5-rep-0-observed-True','dpi-1.5-rep-1-observed-True']
    cases = copy.deepcopy(previous['cases'][:3])
    details = copy.deepcopy(previous['cases'][3]['details'])
    details.update(functionalEntryParity='PASS', playerAudit=policy['playerAudit'],
                   player=expected, studioAudit=policy['studioAudit'],
                   studio=dict(parents=6,actions=120,pairedRgbImages=129,audioCursorPairs=192,dpr=[1,1.5,2]),
                   historicalCause='UNEXPLAINED', fullPerformanceQualification='NOT_RUN',
                   criteriaScope=policy['criteriaInterpretation'])
    cases.append(dict(id='P86-01-C4',status='PASS',details=details))

    def validate(value):
        assert [c['id'] for c in value] == policy['caseIds']
        assert [c['status'] for c in value] == ['PASS']*4
        assert value[0]['details']['actualAudioHostStates'] == 640
        assert value[1]['details']['successfulSameIr'] and value[1]['details']['exactSourceInverse']
        assert value[2]['details']['preservedLocalRules'] and value[2]['details']['reopens'] == 3
        d = value[3]['details']
        assert d['functionalEntryParity'] == 'PASS' and d['player'] == expected
        assert d['studio'] == dict(parents=6,actions=120,pairedRgbImages=129,audioCursorPairs=192,dpr=[1,1.5,2])
        assert d['retainedUiOptionFailures'] == retained and d['historicalCause'] == 'UNEXPLAINED'
        assert d['actualDistinctDeviceSwitch'] == 'DEFERRED_NOT_RUN'
        assert d['fullMeasurementNeutrality'] == 'INCOMPLETE' and d['fullPerformanceQualification'] == 'NOT_RUN'
    validate(cases)
    controls = []
    mutations = [('missing-original-case', lambda c:c.pop()),
                 ('missing-player-window', lambda c:c[3]['details']['player'].update(parents=5)),
                 ('missing-player-original-assertion', lambda c:c[3]['details']['player'].update(originalAssertions=179)),
                 ('missing-studio-action', lambda c:c[3]['details']['studio'].update(actions=119)),
                 ('missing-studio-scale', lambda c:c[3]['details']['studio']['dpr'].pop()),
                 ('false-default-observer-pass', lambda c:c[3]['details'].update(functionalEntryParity='NOT_RUN')),
                 ('historical-failure-erased', lambda c:c[3]['details']['retainedUiOptionFailures'].pop()),
                 ('unproved-historical-cause', lambda c:c[3]['details'].update(historicalCause='RESOLVED')),
                 ('false-performance-qualification', lambda c:c[3]['details'].update(fullPerformanceQualification='PASS')),
                 ('false-full-neutrality', lambda c:c[3]['details'].update(fullMeasurementNeutrality='PASS')),
                 ('deferred-device-as-pass', lambda c:c[3]['details'].update(actualDistinctDeviceSwitch='PASS'))]
    for name, mutate in mutations:
        value = copy.deepcopy(cases)
        mutate(value)
        try:
            validate(value)
        except (AssertionError,KeyError):
            controls.append(dict(id=name,status='PASS'))
        else:
            raise AssertionError('Invalid result admitted: '+name)
    plan_path = ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
    plan = json.loads(plan_path.read_text(encoding='utf8'))
    tasks = {t['id']:t for r in plan['rounds'] for t in r['tasks']}
    assert plan['accepted'] == 33 and tasks['P85-02']['status'] == 'ACTIVE'
    task = tasks['P86-01']
    assert task['status'] == 'PLANNED' and task['dependsOn'] == ['P85-01','P85-02']
    assert task['runner'] in [policy['previousRunner'],policy['runner']]
    assert [c['id'] for c in task['cases']] == policy['caseIds']
    assert all(c['status'] == 'NOT_RUN' for c in task['cases']) and not task['evidence']
    base = ROOT/'artifacts/engine-functional/R16/P86-01'
    out = Path(tempfile.mkdtemp(prefix='run-v3-', dir=base))
    snapshot = out/'ENGINE-FUNCTIONAL-PLAN.json'
    snapshot.write_bytes(plan_path.read_bytes())
    a.bind(snapshot)
    a.bind(__file__)
    changed = [p for p,h in a.hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    assert not changed
    result = dict(version='engine-functional-evidence/1',plan=plan['identity'],round='R16',identity='r16-game-ui-audio/1',
                  task='P86-01',measurementVersion=policy['identity'],status='PASS',cases=cases,failures=[],skips=[],changedInputs=[],
                  hashes=a.hashes,artifactHashes={str(snapshot):a.sha(snapshot)},rejectionControls=controls,
                  previousAssembly=policy['previousAssembly'],formalAdmission=False,qualification='NOT_RUN',
                  actualDistinctDeviceSwitch='DEFERRED_NOT_RUN',historicalCause='UNEXPLAINED',
                  fullMeasurementNeutrality='INCOMPLETE',coverageLimits=policy['coverageLimits'],
                  scope='ORIGINAL_INTEGRATION_CRITERIA_CURRENT_FUNCTIONAL_ENTRY_PARITY_NOT_PERFORMANCE_QUALIFICATION',
                  command=['python','-X','utf8','scripts/engine/check-p86-integration-current-v3.py'])
    path = out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status='PASS',path=str(path),cases=4,bindings=len(a.hashes),controls=len(controls))),flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
