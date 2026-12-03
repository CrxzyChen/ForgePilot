"""Recheck scoped integration after the exact preload failure cleanup.

All old artifacts stay exact. Only one product source can differ, by the
declared patch, with fresh actual Electron tests for success and failure. The
old complete Studio build is not claimed to have executed after this patch.
"""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-P86-PRELOAD-FAILURE-READMISSION.json'


def main():
    spec=importlib.util.spec_from_file_location('p86_bindings',ROOT/'scripts/engine/check-r16-scheduled-audio-source-readmission.py')
    a=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(a)
    a.source_map={}
    policy=a.read(CONFIG)
    baseline=json.loads((ROOT/policy['baseline']).read_text(encoding='utf8'))
    assert baseline['scope']=='BASELINE' and baseline['status']=='FAIL'
    assert [c['status'] for c in baseline['cases']]==['PASS','PASS','FAIL','FAIL','FAIL']
    assert [c['id'] for c in baseline['cases']]==policy['ownershipCaseIds']
    for p,h in baseline['artifactHashes'].items():
        a.bind(p,h)
    for p,h in baseline['hashes'].items():
        a.bind(str((ROOT/policy['baseline']).parent/baseline['sourceSnapshots'][p]),h)
    a.bind(policy['baseline'])
    old=(ROOT/policy['originalSnapshot']).read_text(encoding='utf8')
    now=(ROOT/policy['source']).read_text(encoding='utf8')
    assert a.sha(policy['originalSnapshot'])==policy['originalSha256']
    assert a.sha(policy['source'])==policy['currentSha256']
    patch=policy['patch']
    assert old.count(patch['before'])==1 and now.count(patch['after'])==1
    assert old.replace(patch['before'],patch['after'])==now
    current=a.receipt(policy['currentOwnership'])
    assert [c['id'] for c in current['cases']]==policy['ownershipCaseIds']
    assert [c['status'] for c in current['cases']]==['PASS']*5
    assert all(c['details']['actualElectron'] and c['details']['raw']['listeners']==0 for c in current['cases'])
    assert current['cases'][0]['details']['raw']['delivered']==1
    assert len(current['cases'][3]['details']['raw']['replies'])==30
    assert current['cases'][4]['details']['raw']['delivered']==0
    assert current['qualification']=='NOT_RUN'
    original_bind=a.bind
    def bind(path,expected=None):
        full=(ROOT/path).resolve()
        if full==(ROOT/policy['source']).resolve() and expected==policy['originalSha256']:
            original_bind(policy['originalSnapshot'],expected)
            original_bind(full,policy['currentSha256'])
            a.projections.append(dict(source=str(full),originalHash=expected,currentHash=policy['currentSha256'],
                snapshot=policy['originalSnapshot'],scope=policy['scope'],currentBehaviorEvidence=policy['currentOwnership']))
        else:
            original_bind(path,expected)
    a.bind=bind
    previous=a.receipt(policy['previousIntegration'])
    assert previous['measurementVersion']=='r16-p86-integration-current-assembly/3'
    assert [c['id'] for c in previous['cases']]==policy['caseIds']
    assert [c['status'] for c in previous['cases']]==['PASS']*4
    assert previous['historicalCause']=='UNEXPLAINED' and previous['fullMeasurementNeutrality']=='INCOMPLETE'
    assert not previous['formalAdmission'] and previous['qualification']=='NOT_RUN'
    assert set(p['source'] for p in a.projections)=={str((ROOT/policy['source']).resolve())}
    # Negative controls operate on detached metadata, never on original data.
    def validate(value):
        assert value['source']==policy['source']
        assert value['originalSha256']==a.sha(policy['originalSnapshot'])
        assert value['currentSha256']==a.sha(policy['source'])
        assert old.count(value['patch']['before'])==1
        assert old.replace(value['patch']['before'],value['patch']['after'])==now
    controls=[]
    for name,mutate in [
        ('unknown-source',lambda p:p.update(source='studio/electron/main.ts')),
        ('wrong-original-revision',lambda p:p.update(originalSha256='0'*64)),
        ('wrong-current-revision',lambda p:p.update(currentSha256='0'*64)),
        ('additional-product-change',lambda p:p['patch'].update(after=p['patch']['after']+'\n')),
    ]:
        value=copy.deepcopy(policy)
        mutate(value)
        try:
            validate(value)
        except AssertionError:
            controls.append(dict(id=name,status='PASS'))
        else:
            raise AssertionError('Unknown source change admitted: '+name)
    plan_path=ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
    plan=json.loads(plan_path.read_text(encoding='utf8'))
    tasks={t['id']:t for r in plan['rounds'] for t in r['tasks']}
    assert plan['accepted']==33 and tasks['P85-02']['status']=='ACTIVE'
    assert tasks['P86-01']['status']=='PLANNED' and tasks['P86-01']['runner'] in [policy['previousRunner'],policy['runner']]
    assert tasks['P86-01']['dependsOn']==['P85-01','P85-02']
    assert not tasks['P86-01']['evidence'] and all(c['status']=='NOT_RUN' for c in tasks['P86-01']['cases'])
    cases=copy.deepcopy(previous['cases'])
    cases[3]['details'].update(preloadFailureOwnership=policy['currentOwnership'],
        preloadFailureCases=5,failedListenersAfterThirtyConcurrentCalls=0,
        sourceReadmissionScope=policy['scope'],actualWholeStudioRecollectionAfterPatch=False)
    out=Path(tempfile.mkdtemp(prefix='run-v4-',dir=ROOT/'artifacts/engine-functional/R16/P86-01'))
    snapshot=out/'ENGINE-FUNCTIONAL-PLAN.json'
    snapshot.write_bytes(plan_path.read_bytes())
    a.bind(snapshot)
    a.bind(__file__)
    changed=[p for p,h in a.hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h]
    assert not changed
    result=dict(version='engine-functional-evidence/1',plan=plan['identity'],round='R16',identity='r16-game-ui-audio/1',
        task='P86-01',measurementVersion=policy['identity'],status='PASS',cases=cases,failures=[],skips=[],changedInputs=[],
        hashes=a.hashes,artifactHashes={str(snapshot):a.sha(snapshot)},projections=a.projections,rejectionControls=controls,
        previousIntegration=policy['previousIntegration'],baseline=policy['baseline'],currentOwnership=policy['currentOwnership'],
        formalAdmission=False,qualification='NOT_RUN',historicalCause='UNEXPLAINED',fullMeasurementNeutrality='INCOMPLETE',
        actualDistinctDeviceSwitch='DEFERRED_NOT_RUN',scope=policy['scope'],coverageLimits=policy['limits'])
    path=out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status='PASS',path=str(path),cases=4,bindings=len(a.hashes),projections=len(a.projections),controls=4)),flush=True)


if __name__=='__main__':
    main()
