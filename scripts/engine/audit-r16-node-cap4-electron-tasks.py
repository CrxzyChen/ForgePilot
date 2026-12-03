"""Audit real Electron parent task semantics, never promote heap/throughput."""
import ast,copy,hashlib,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

spec,result=read(BASE/'contract.json'),read(BASE/'result.json')
assert spec['status']=='FROZEN_BEFORE_TASK_ACTORS'and result['status']=='PASS_ELECTRON_BROWSER_ORIGINAL_TASKS_ONLY'
assert spec['identity']==result['identity']=='r16-cap4-original-electron-browser-cold-tasks/1'
assert spec['originalTaskSourcesAndAssertionsChanged']is False and spec['actorRetries']==0
assert spec['remainingModesOnly']is True and spec['order']==['cap4']
assert result['qualification']=='NOT_RUN'and result['productChanged']is False
assert result['actualPerWorkerHeapSpaceSamples']==result['statisticalThroughput']=='NOT_RUN'
assert read(BASE/'execution-start.json')['contractSha256']==sha(BASE/'contract.json')
hashes=dict(spec['hashes'])
for p,h in hashes.items():assert sha(p)==h,p

# Reuse the exact existing semantic-report checker; only parent/runtime admission
# below differs. Original task sources and assertions remain byte-identical.
old_auditor=ROOT/'scripts/engine/audit-r16-node-cap4-worker-tasks.py'
tree=ast.parse(old_auditor.read_text(encoding='utf8'))
function=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name=='report_check']
assert len(function)==1
exec(compile(ast.Module(body=function,type_ignores=[]),str(old_auditor),'exec'),globals())
hashes[str(old_auditor)]=sha(old_auditor)


def parent_check(start,final,mode,pid):
    assert start['pid']==final['pid']==pid and start['mode']==final['mode']==mode
    assert start['versions']==final['versions']
    assert start['versions']['electron']=='44.1.1'and start['versions']['node']=='24.19.0'
    assert start['flag']==('--max-semi-space-size=4'if mode=='cap4'else'')and start['rendererSwitch']==''
    assert start['mainOnlyClaim']is False
    assert final['status']=='PASS_ORIGINAL_SOURCE_TASK_ASSERTIONS'and not final['error']and final['windows']==0
    assert final['forcedGc']is False and final['sampling']is False
    assert final['parentRole']=='ELECTRON_BROWSER_NO_WINDOW'and final['compilerAndLockChildRole']=='ELECTRON_RUN_AS_NODE'


assert len(result['rows'])==4 and len({r['pid']for r in result['rows']})==4
default_base=Path(spec['earlierDefaultTasks']);default_spec=read(default_base/'contract.json');default_result=read(default_base/'result.json')
assert default_result['status']=='FAIL_PRESERVED'and len(default_result['rows'])==8
assert all(r['status']=='PASS_TERMINAL_ORIGINAL_ASSERTIONS'for r in default_result['rows'][:4])
assert default_result['rows'][4]['status']=='FAIL_PRESERVED'and all(r['status']=='NOT_RUN_PREREQUISITE_FAILED'for r in default_result['rows'][5:])
assert default_spec['tasks']==spec['tasks']and default_spec['electron']==spec['electron']
assert read(default_base/'execution-start.json')['contractSha256']==sha(default_base/'contract.json')
before=Path(default_spec['probe']).read_text(encoding='utf8');after=Path(spec['probe']).read_text(encoding='utf8')
assert before.count('process.argv.slice(2)')==1 and after==before.replace('process.argv.slice(2)','process.argv.slice(-3)')
combined=[(default_base,default_spec,r)for r in default_result['rows'][:4]]+[(BASE,spec,r)for r in result['rows']]
assert len({r['pid']for _,_,r in combined})==8
rows=[];reports=[];parents=[];absent=[];sdk_versions=[]
for i,(actor_base,actor_spec,row)in enumerate(combined):
    mode=['default','cap4'][i//4];task=spec['tasks'][i%4];out=actor_base/(mode+'-'+task['id'])
    assert row['mode']==mode and row['task']==task['id']and row['status']=='PASS_TERMINAL_ORIGINAL_ASSERTIONS'and row['exitCode']==0
    assert read(out/'terminal.json')==row and read(out/'started.json')==dict(pid=row['pid'],args=row['args'])
    assert row['sourceSha256']==sha(task['script'])
    expected=[actor_spec['electron'],*([actor_spec['flag']]if mode=='cap4'else[]),actor_spec['probe'],task['script'],str(out),mode]
    assert row['args']==expected
    start,final=read(out/'parent-start.json'),read(out/'parent-result.json');parent_check(start,final,mode,row['pid'])
    assert row['raw']==final
    entry=read(out/'entry-loaded.json');assert entry==dict(pid=row['pid'],mode=mode,originalTaskStarted=False)
    lines=[json.loads(l)for l in(out/'stdout.txt').read_text(encoding='utf8').splitlines()if l.startswith('{')]
    assert len(lines)==2 and lines[-1]==dict(mode=mode,status='PASS_ORIGINAL_SOURCE_TASK_ASSERTIONS',error=None)
    if task['id']=='installed-sdk':
        value=read(out/'actual-report.json');assert value['pid']==row['pid']and value['versions']==start['versions']
        sdk_versions.append(value['versions'])
        for p,h in value['report']['compilerInputs'].items():
            if Path(p).exists():assert sha(p)==h,p;hashes[p]=h
            else:absent.append(dict(mode=mode,path=p,recordedSha256=h,reason='UNCHANGED_HOST_REMOVES_OWNED_SCRATCH_AFTER_WORKER_COMPLETION'))
    elif task['id']=='original-completion-refresh':
        receipt=Path(lines[0]['evidence'])/'result.json';value=read(receipt);hashes[str(receipt)]=sha(receipt)
        assert value['checks'][:5]==lines[0]['checks'];slow=receipt.parent/'slow.mjs';hashes[str(slow)]=sha(slow)
    else:value=lines[0]
    measured=report_check(task['id'],value)
    rows.append(dict(mode=mode,task=task['id'],pid=row['pid'],coverage=measured,elapsedSeconds=row['elapsedSeconds'],
        observedFinalMainNewSpaceBytes=next(s['space_size']for s in final['spaces']if s['space_name']=='new_space')))
    reports.append((task['id'],value));parents.append((start,final,mode,row['pid']))
    for p in out.iterdir():
        if p.is_file():hashes[str(p)]=sha(p)
assert [r['coverage']for r in rows[:4]]==[r['coverage']for r in rows[4:]]
assert sdk_versions[0]==sdk_versions[1]
failed=Path(spec['preservedFailedBootstrap']);old=read(failed/'result.json');obs=read(failed/'bootstrap-stall-observation.json')
assert old['status']=='FAIL_PRESERVED'and len(old['rows'])==8
assert old['rows'][0]['exitCode']!=0 and all(r['status']=='NOT_RUN_PREREQUISITE_FAILED'for r in old['rows'][1:])
assert obs['status']=='TASK_NOT_ADMITTED_BOOTSTRAP_STALLED'and obs['originalTaskStarted']is False
assert not(failed/'default-installed-sdk/parent-start.json').exists()and not(failed/'default-installed-sdk/actual-report.json').exists()
for p in failed.iterdir():
    if p.is_file():hashes[str(p)]=sha(p)
for p in(failed/'default-installed-sdk').iterdir():
    if p.is_file():hashes[str(p)]=sha(p)
cap_failed=read(default_base/'cap4-argument-admission-failure.json')
assert cap_failed['status']=='TASK_NOT_ADMITTED_ARGUMENT_PARSE_FAILED'and cap_failed['originalTaskStarted']is False
assert not(default_base/'cap4-installed-sdk/entry-loaded.json').exists()and not(default_base/'cap4-installed-sdk/actual-report.json').exists()
for p in default_base.iterdir():
    if p.is_file():hashes[str(p)]=sha(p)
for p in(default_base/'cap4-installed-sdk').iterdir():
    if p.is_file():hashes[str(p)]=sha(p)

controls=[]
for name,index,mutate in [
    ('SDK-failed-result',0,lambda r:r['report'].update(status='failed')),
    ('SDK-missing-case',0,lambda r:r['report']['cases'].pop()),
    ('SDK-negative-types-not-tested',0,lambda r:r['report']['typeChecks'].update(negativeExamples=0)),
    ('model-worker-still-live',1,lambda r:r.update(activeWorkers=1)),
    ('completion-bounded-teardown-unverified',2,lambda r:r['checks'].pop()),
    ('write-lock-rollback-unverified',3,lambda r:r.update(forcedExitPreparedRollback=False)),
]:
    role,v=reports[index];changed=copy.deepcopy(v);mutate(changed)
    try:report_check(role,changed)
    except(AssertionError,KeyError):controls.append(dict(id=name,status='PASS_REJECTED'))
    else:raise AssertionError(name)
for name,mutate in [('wrong-Node-runtime',lambda s:s['versions'].update(node='24.11.1')),('retained-renderer-switch',lambda s:s.update(rendererSwitch='--max-semi-space-size=4'))]:
    start,final,mode,pid=copy.deepcopy(parents[0]);mutate(start)
    try:parent_check(start,final,mode,pid)
    except(AssertionError,KeyError):controls.append(dict(id=name,status='PASS_REJECTED'))
    else:raise AssertionError(name)
for p in [BASE/'contract.json',BASE/'execution-start.json',BASE/'result.json',Path(__file__).resolve()]:hashes[str(p)]=sha(p)
for p,h in hashes.items():assert sha(p)==h,p
audit=dict(identity='r16-cap4-original-electron-cold-tasks-audit/1',status='PASS_EIGHT_ELECTRON_BROWSER_SOURCE_TASK_PARENTS_ONLY',
    cases=[dict(id=k,status='PASS')for k in ['original-current-source-and-consumed-artifact-bindings','eight-terminal-browser-parents-exact-version-and-child-role',
        'two79case-sdk-reports-and20negative-type-examples','original-model-completion-and-Windows-lock-assertions','failed-unadmitted-bootstrap-preserved-with-zero-task-retries','eight-false-success-controls-and-unmeasured-limits']],
    rows=rows,controls=controls,hashes=hashes,actualTaskParents=8,modePairs=4,sdkCasesPerMode=79,
    compilerScratchPostRunAvailability=absent,failedBootstrapParents=2,originalTaskRetries=0,passedDefaultParentsReusedWithoutReplay=4,versions=sdk_versions[0],
    SDKScope='Installed declaration/compiler metadata only. /2 through /8 are legal same-SDK content versions perADR0028;current/10has separateR16coverage. Not completeSDK runtime orhuman/MCPadmission.',
    originalNodeCliTestsReplayed=False,actualElectronPerWorkerHeapSizing='NOT_RUN',statisticalThroughput='NOT_RUN',bundledWorkerPathEquivalence='NOT_RUN',
    mainOnlyClaim=False,StudioMemoryLeakRootCause='UNRESOLVED',productChanged=False,productConfigurationAdopted=False,qualification='NOT_RUN',formalAdmission=False,scope=spec['scope'])
with(BASE/'audit-result.json').open('x',encoding='utf8')as f:json.dump(audit,f,indent=2)
print(json.dumps(dict(status=audit['status'],auditCases=6,rejections=8,bindings=len(hashes),actualTaskParents=8,failedBootstrapParents=2,removedCompilerScratchInputs=len(absent))))
