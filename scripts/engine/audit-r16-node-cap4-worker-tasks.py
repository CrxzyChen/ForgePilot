"""Verify original task coverage without promoting Node CLI to Electron support."""
import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

spec,result=read(BASE/'contract.json'),read(BASE/'result.json')
assert spec['status']=='FROZEN_BEFORE_TASK_ACTORS'and result['status']=='PASS_NODE_CLI_ORIGINAL_TASKS_ONLY'
assert spec['identity']==result['identity']=='r16-node-cli-cap4-actual-worker-tasks/1'
assert result['ElectronWorkerWorkloadAdmission']=='NOT_RUN'and result['qualification']=='NOT_RUN'and result['productChanged']is False
assert read(BASE/'execution-start.json')['contractSha256']==sha(BASE/'contract.json')
hashes=copy.deepcopy(spec['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
assert read(spec['preflight'])['status']=='PASS_ROLE_EXPLICIT_SYNTHETIC_SCREEN_ONLY'
assert len(result['rows'])==8
assert len({r['pid']for r in result['rows']})==8

def report_check(role,value):
    if role=='installed-sdk':
        report=value['report']
        assert report['status']=='completed'and not report['diagnostics']
        assert report['version']=='installed-sdk-contract-test-result/1'and report['recipe']=='native:sdk-contract/1'
        ids=[c['id']for c in report['cases']]
        assert len(ids)==len(set(ids))==79
        assert 'typed-positive-and-negative-examples'in ids and 'legacy-is-not-native'in ids and 'immutable-description'in ids
        assert report['declarationSha256']==sha(ROOT/'sdk/game-sdk/game-sdk.d.ts')
        types=report['typeChecks'];assert types['positiveDiagnostics']==0 and types['negativeExamples']==20
        assert len(set(types['rejectedLines']))==20 and len(types['negativeDiagnostics'])>=20
        return dict(cases=79,positiveDiagnostics=0,negativeExamples=20,caseIds=ids,compilerVersion=types['compilerVersion'])
    if role=='original-model-worker':
        assert value['result']=='passed'and value['sameArtifact']is value['runningCancellation']is True
        assert value['bundled']is False and value['activeWorkers']==0 and value['reopenBuilds']==10
        assert value['mainThreadTimerTicks']>2 and 0<=value['cancelMs']<1000
        assert value['durableJobsValidated']is False
        return dict(sameArtifact=True,runningCancellation=True,reopenBuilds=10,activeWorkers=0,durableJobsValidated=False)
    if role=='original-completion-refresh':
        assert value['ok']is True and value['worker']=='source'and value['heartbeatTicks']>0 and value['unrelatedHistoryMiB']==138
        assert value['checks']==['background reconciliation','linked approval preserved','unrelated corrupt history not read',
            'external status update','failure then recovery','2000 invalidations bounded to latest replacement','dispose rejects late presentation']
        return dict(checks=value['checks'],unrelatedHistoryMiB=138)
    assert role=='original-windows-workspace-lock'and value['result']=='passed'
    fields=['crossProcessExclusion','forcedExitPreparedRollback','forcedExitAppliedRecovery','legacyLiveOwnerPreserved','legacyDeadOwnerArchived']
    assert all(value[k]is True for k in fields)
    return {k:True for k in fields}

rows=[];reports=[];compiler_inputs_absent=[]
for i,row in enumerate(result['rows']):
    mode=spec['order'][i//4];task=spec['tasks'][i%4]
    assert row['mode']==mode and row['task']==task['id']and row['status']=='PASS_TERMINAL_ORIGINAL_ASSERTIONS'and row['exitCode']==0 and row['error']is None
    out=BASE/(mode+'-'+task['id'])
    assert read(out/'terminal.json')==row and read(out/'started.json')==dict(pid=row['pid'],args=row['args'])
    assert row['sourceSha256']==sha(task['script'])
    expected=[spec['node'],*(spec['cap4Args']if mode=='cap4'else[]),task['script']]
    if task.get('extraOutput'):expected.append(str(out/'actual-report.json'))
    assert row['args']==expected
    lines=[json.loads(l)for l in Path(row['stdout']).read_text(encoding='utf8').splitlines()if l.startswith('{')]
    assert len(lines)==1
    if task['id']=='installed-sdk':
        value=read(out/'actual-report.json');assert value['pid']==row['pid']
        for p,h in value['report']['compilerInputs'].items():
            if Path(p).exists():assert sha(p)==h,p;hashes[p]=h
            else:compiler_inputs_absent.append(dict(mode=mode,path=p,recordedSha256=h,reason='UNCHANGED_HOST_REMOVES_OWNED_SCRATCH_AFTER_WORKER_COMPLETION'))
    elif task['id']=='original-completion-refresh':
        receipt=Path(lines[0]['evidence'])/'result.json';value=read(receipt);hashes[str(receipt)]=sha(receipt)
        # Final file includes the two original bounded replacement/teardown assertions.
        assert value['checks'][:5]==lines[0]['checks']
        slow=receipt.parent/'slow.mjs';hashes[str(slow)]=sha(slow)
    else:value=lines[0]
    measured=report_check(task['id'],value)
    rows.append(dict(mode=mode,task=task['id'],pid=row['pid'],coverage=measured,elapsedSeconds=row['elapsedSeconds']))
    reports.append((task['id'],value))
    for p in out.iterdir():
        if p.is_file():hashes[str(p)]=sha(p)
assert [r['coverage']for r in rows[:4]]==[r['coverage']for r in rows[4:]]
sdk_reports=[v for task,v in reports if task=='installed-sdk']
assert sdk_reports[0]['versions']==sdk_reports[1]['versions']and sdk_reports[1]['execArgv']==spec['cap4Args']
assert sdk_reports[0]['execArgv']==[]
controls=[]
for name,index,mutate in [
    ('SDK-failed-result',0,lambda r:r['report'].update(status='failed')),
    ('SDK-missing-case',0,lambda r:r['report']['cases'].pop()),
    ('SDK-negative-types-not-tested',0,lambda r:r['report']['typeChecks'].update(negativeExamples=0)),
    ('model-worker-still-live',1,lambda r:r.update(activeWorkers=1)),
    ('completion-bounded-teardown-unverified',2,lambda r:r['checks'].pop()),
    ('write-lock-rollback-unverified',3,lambda r:r.update(forcedExitPreparedRollback=False)),
]:
    role,value=reports[index];changed=copy.deepcopy(value);mutate(changed)
    try:report_check(role,changed)
    except (AssertionError,KeyError):controls.append(dict(id=name,status='PASS_REJECTED'))
    else:raise AssertionError(name)
for p in [BASE/'contract.json',BASE/'execution-start.json',BASE/'result.json',Path(__file__)]:hashes[str(p.resolve())]=sha(p)
audit=dict(identity='r16-node-cap4-worker-tasks-audit/1',status='PASS_NODE_CLI_EIGHT_ORIGINAL_TASK_PARENTS_ONLY',
    cases=[dict(id=k,status='PASS')for k in ['current-source-and-original-test-script-byte-bindings',
        'eight-terminal-parents-exact-mode-command-and-source-identity', 'two79-case-sdk-reports20-invalid-type-examples-and-legacy-rejection',
        'original-model-completion-and-windows-lock-assertion-coverage', 'six-false-success-controls-and-no-electron-or-performance-promotion']],
    rows=rows,controls=controls,hashes=hashes,actualTaskParents=8,modePairs=4,sdkCasesPerMode=79,
    compilerScratchPostRunAvailability=compiler_inputs_absent,
    SDKScope='Installed declaration/compiler metadata only. /2 through /8 are legal same-SDK content versions perADR0028. Current /10 has separate R16 public-audio2-delivery/template coverage. This task is not complete currentSDK runtime or human/MCP admission.',
    NodeVersions=sdk_reports[0]['versions'],ElectronWorkerWorkloadAdmission='NOT_RUN',actualElectronWorkerHeapSizing='NOT_RUN',
    StudioMemoryLeakRootCause='UNRESOLVED',productChanged=False,productConfigurationAdopted=False,
    qualification='NOT_RUN',formalAdmission=False,scope=spec['scope'])
output=BASE/'audit-result.json';assert not output.exists(),'ONE_SHOT_ALREADY_AUDITED'
output.write_bytes((json.dumps(audit,indent=2)+'\n').encode('utf8'))
print(json.dumps(dict(status=audit['status'],auditCases=5,rejections=6,bindings=len(hashes),actualTaskParents=8,sdkCasesPerMode=79,removedCompilerScratchInputs=len(compiler_inputs_absent))))
