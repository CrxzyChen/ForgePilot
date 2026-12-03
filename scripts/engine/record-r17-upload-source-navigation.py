"""Independent source/GUI reconciliation, retaining failures and formal scope."""
import copy, hashlib, json, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path('artifacts/engine-functional/r17-upload-source-navigation')
cache={};bindings={}
def read(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    p=(ROOT/p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
    if key not in cache:
        with p.open('rb') as f:cache[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[key]
def ref(p):return dict(path=str(p).replace('\\','/'),sha256=sha(p))
def bind(p,h=None):
    actual=sha(p);assert h is None or actual==h,p;bindings[str(p)]=actual
def write(p,value):(ROOT/p).write_bytes((json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode())
def gate(p,count):
    r=read(p);assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases']),p
    assert not r['failures'] and not r['skips'] and not r['changedInputs'],p
    bind(p)
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():bind(q,h)
    return r
def frozen(p,count,reason):
    r=read(p);assert r['status']=='FAIL' and len(r['failures'])==count and all(reason in c['error'] for c in r['failures'])
    assert not r['changedInputs'] and not r['skips'];bind(p)
    for q,h in r['hashes'].items():bind(Path(p).parent/r['sourceSnapshots'][q],h)
    for q,h in r['artifactHashes'].items():bind(q,h)
    return r
baseline_path=Path('artifacts/engine-functional/R17/upload-source-command/run-j91mt6/result.json')
baseline=frozen(baseline_path,4,'native-player-upload-source-verification/1')
gui_baseline_path=Path('artifacts/engine-functional/R17/upload-gui-controls/run-NQ8PtU/result.json')
frozen(gui_baseline_path,1,'Missing explicit manual upload action')
contract='docs/design/R17-UPLOAD-SOURCE-NAVIGATION-v1.json';bind(contract,baseline['hashes'][contract])
paths={
 'sourceHost':('artifacts/engine-functional/R17/upload-source-host/run-SQOdd9/result.json',8),
 'owner':('artifacts/engine-functional/R17/upload-source-owner/run-qXpP98/result.json',1),
 'sourceCommands':('artifacts/engine-functional/R17/upload-source-command/run-iaUWkR/result.json',4),
 'packagedCommands':('artifacts/engine-functional/R17/upload-source-command/run-NUzHRD/result.json',2),
 'workbench':('artifacts/engine-functional/R17/upload-source-workbench/run-fyKALY/result.json',2),
 'gui':('artifacts/engine-functional/R17/upload-gui-controls/run-g9uMpf/result.json',1),
 'legacyGui':('artifacts/engine-functional/R17/upload-legacy-gui-controls/run-vAGrkk/result.json',1),
 'navigationCommit':('artifacts/engine-functional/R17/upload-navigation-commit/run-GMApXI/result.json',6),
 'discovery':('artifacts/engine-functional/R17/upload-source-tool-discovery/run-1HQLBQ/result.json',2),
 'uploadRegression':('artifacts/engine-functional/R17/player-diagnostic-commands-v9/run-ZbJKkP/result.json',2),
 'guard':('artifacts/r10-architecture/P68-01/run-pb0qhw/result.json',4)}
reports={k:gate(p,n) for k,(p,n) in paths.items()}
assert len(reports['gui']['cases'][0]['details']['cases'])==15
assert len(reports['legacyGui']['cases'][0]['details']['cases'])==34
old_main='scripts/engine/r17-player-frame-target-gui-controls-main.mjs';new_main='scripts/engine/r17-upload-legacy-gui-controls-main.mjs'
assert (ROOT/new_main).read_text()==(ROOT/old_main).read_text().replace("assert.equal(input.version,'native-player-diagnostic-session/8')","assert.equal(input.version,'native-player-diagnostic-session/9')")
for p in [old_main,new_main]:bind(p)
checks_path=BASE/'navigation-checks-jctzq7jt/result.json';checks=read(checks_path);bind(checks_path)
assert checks['status']=='PASS' and not checks['changedInputs'] and len(checks['cases'])==4
for p,h in checks['hashes'].items():bind(p,h)
for c in checks['cases']:
    assert c['exitCode']==0;bind(c['log'],c['sha256'])
    if c['id']=='lint':assert all((ROOT/p).is_file() for p in c['command'][2:])
prepared_path=Path('artifacts/engine-functional/r17-player-diagnostic-commands-v9/prepared-4pfg98/prepared.json');prepared=read(prepared_path);bind(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for name in ['sources','copied','hashes']:
    for p,h in prepared[name].items():bind(p,h)
def rows(r):return read(next(p for p in r['artifactHashes'] if p.endswith('observations.json')))
commands=rows(reports['sourceCommands'])+rows(reports['packagedCommands'])
assert len(commands)==6
def verify_command(row):
    assert row['status']=='PASS';target=row['target'];session=row['start']['value']['sessionId']
    assert row['start']['value']['version']=='native-player-diagnostic-session/9' and row['start']['value']['state']=='RUNNING'
    assert any(r['sample']['data']['context']['source']==target['source'] and any(e['objectId']==target['objectId'] and e['componentId']==target['componentId'] and any(d['field']==target['field'] for d in e['sourceDependencies']) for e in r['sample']['data']['events']) for r in row['reads'])
    source=Path(row['root'])/target['source']['path'];assert sha(source)==target['source']['sourceSha256']
    scene=read(source);assert scene['id']==target['source']['sceneId'];obj=next(o for o in scene['objects'] if o['id']==target['objectId']);component=next(c for c in obj['components'] if c['id']==target['componentId']);assert component['type']=='render:sprite2d' and target['field'] in component['data']
    for name in ['source','closedSource']:
        v=row[name]['value'];assert v['format']=='native-player-upload-source-verification/1' and v['sessionId']==session and v['target']==target and v['sourceSha256']==sha(source)
        assert v['scope']=='CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF'
    assert row['stale']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and row['changed']['error']['code']=='PLAYER_UPLOAD_SOURCE_STALE'
    stop=row['stop']['value'];assert stop['graceful'] and not stop['forced'] and stop['state']=='CLOSED' and stop['exitCode']==0 and stop['closeWitness']['teardownComplete']
for row in commands:verify_command(row)
wire_replies=0
for row in commands:
    if row['entry']=='human-service':continue
    wire=Path(row['root'])/'.aigame/local/source-wire.jsonl';lines=(ROOT/wire).read_bytes().splitlines();assert len(lines)==len(row['requests'])
    for i,(line,request) in enumerate(zip(lines,row['requests'],strict=True),1):
        assert len(line)+1<=3153920;reply=json.loads(line);assert reply['id']==i
        result=reply['result'];expected=request['error' if result.get('isError') else 'value'];assert result['structuredContent']==expected and json.loads(result['content'][0]['text'])==expected;wire_replies+=1
workbench=rows(reports['workbench']);assert len(workbench)==2
def verify_workbench(row):
    assert row['status']=='PASS' and row['sourceUnchanged'] and row['projectCloseRetired']
    assert row['applicationExit']==dict(code=0,signal=None)
    assert row['started']['version']=='native-player-diagnostic-session/9'
    assert '不代表 GPU 传输完成' in row['uploadText'] and 'PLAYER_UPLOAD_SOURCE_STALE' in row['staleText']
    location=row['location'];scene=read(Path(row['root'])/location['path']);assert sha(Path(row['root'])/location['path'])==row['rawSourceHash']
    obj=next(o for o in scene['objects'] if o['id']==row['tintTarget']['component'].split(' / ')[0]);assert obj['name']==location['object']
    component=next(c for c in obj['components'] if c['id']==location['component']);assert component['data'][location['field']]==location['value'] and location['inputType']=='text'
    assert row['stopped']['graceful'] and not row['stopped']['forced'] and row['stopped']['closeWitness']['teardownComplete']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['afterNavigation']['runtime']==row['before']['runtime']==row['afterDiagnostic']['runtime']
for row in workbench:verify_workbench(row)
negative=[]
for name in ['target-hash','verified-owner','changed-source-accepted','field-value','retirement']:
    if name in ['field-value','retirement']:
        r=copy.deepcopy(workbench[0]);r['location']['value']='forged' if name=='field-value' else r['location']['value'];r['projectCloseRetired']=name!='retirement';check=verify_workbench
    else:
        r=copy.deepcopy(commands[0]);check=verify_command
        if name=='target-hash':r['target']['source']['sourceSha256']='0'*64
        elif name=='verified-owner':r['source']['value']['sessionId']='player:obsolete'
        else:r['changed']={'value':r['source']['value']}
    try:check(r)
    except (AssertionError,KeyError,StopIteration):negative.append(name)
    else:raise AssertionError('corrupt evidence accepted: '+name)
docs=[Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
prior=status['currentPlayerDiagnosticCommandsV9'];assert prior['implementation']=='HOST_MCP_ONLY_GUI_PENDING'
bind(prior['audit']['path'],prior['audit']['sha256']);previous=read(prior['audit']['path'])
for p,h in previous['protected'].items():bind(p,h)
for p,h in previous['hashes'].items():
    if Path(p).suffix=='.rs' or str(p).endswith('ai-game-player.exe'):bind(p,h)
bind(__file__)
failures=[
 ('artifacts/engine-functional/R17/upload-gui-controls/run-NlZ5Zl/result.json','Test harness used nonexistent import paths; corrected to existing modules.'),
 ('artifacts/engine-functional/R17/upload-gui-controls/run-IAWmkz/result.json','Harness startup/capture timed out; fixed JSX/ready continuation and record errors before screenshot.'),
 ('artifacts/engine-functional/R17/upload-gui-controls/run-GidBMN/result.json','Harness awaited idle before releasing deliberately pending response; corrected wait ordering.'),
 ('artifacts/engine-functional/R17/upload-gui-controls/run-cZmVI5/result.json','Programmatic focus in unfocused test window was not keyboard focus; verified actual keyboard in isolated focused window.'),
 ('artifacts/engine-functional/R17/upload-source-workbench/run-d4IEZJ/result.json','Test hardcoded eight-digit tint although raw source contains six digits; changed to exact raw-source field oracle.'),
 ('artifacts/engine-functional/R17/upload-source-workbench/run-Ubtk12/result.json','Same incorrect color oracle repeated before source-value correction; not runtime alpha loss.'),
 ('artifacts/engine-functional/R17/upload-source-workbench/run-D0sqFi/result.json','After returning from navigation, eight observations had no tint writes. Empty writes are valid; stale-source check moved before first navigation using actual retained event. No forced runtime writes or larger sampling allowance.')]
for p,_ in failures:bind(p)
out=Path(tempfile.mkdtemp(prefix='navigation-audit-',dir=ROOT/BASE))
for p in docs:(out/('before-'+p.name)).write_bytes((ROOT/p).read_bytes())
limits=['Sprite category only; static texture/mesh, mesh/material/controller and other actual upload categories remain unimplemented.',
 'Verification checks a supplied source claim at read time, not native-event authentication or upload causality. Workbench rechecks actual opened hash; no file freeze or authoring grant.',
 'Sources are limited to the existing4MiB text editor capacity. Overflow is explicit. Alternate filename support has host and actual-open-function controls; full window journeys use two ordinary .game.json fixtures.',
 'Failed/deferred/incomplete UI cases are controlled DTOs. No new actual surface-deferral or GPU-completion claim.',
 'Numeric observer overhead, memory calibration, complete GPU association, inherited isolated type/schema failures and R16/R18 qualification remain unfinished; second physical audio device stays deferred.']
audit=dict(identity='r17-upload-source-navigation-audit/1',status='SCOPED_SPRITE_UPLOAD_HOST_AND_WORKBENCH_SOURCE_VERIFIED',priorHost=prior['audit'],contract=ref(contract),baseline=ref(baseline_path),guiBaseline=ref(gui_baseline_path),evidence={k:ref(p) for k,(p,_) in paths.items()},checks=ref(checks_path),prepared=ref(prepared_path),sourceCommandJourneys=6,sourceVerifications=12,fullWorkbenchJourneys=2,guiCases=15,legacyGuiCases=34,navigationCommitCases=6,sourceAdmissionCases=8,ownerLifecycleCases=1,mcpWireReplies=wire_replies,corruptionControls=negative,hashes=bindings,protected=previous['protected'],preservedFailures=[dict(**ref(p),resolution=r) for p,r in failures],
 visualInspection=['gui-SQp9ys/uploads-260-150.png inspected: fields wrap with spacing and visible keyboard focus; latest identical product panel rerun is bound by gui evidence.','r17-upload-source-workbench/run-j7B2WH/sprite-0/source-inspector-field.png and actual-upload-events.png inspected: real semantic field focused and actual upload scope visible.'],
 supplementalLint=dict(toolChunk='756056',exitCode=0,files=['scripts/engine/check-r17-upload-source-tool-discovery.mjs','scripts/engine/check-r17-upload-navigation-commit.mjs']),
 limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
port=copy.deepcopy(prior);port.update(status=audit['status'],sourceNavigationContract=ref(contract),sourceNavigationAudit=ref((out/'audit.json').relative_to(ROOT)),implementation='HOST_MCP_AND_WORKBENCH_SOURCE_VERIFIED',remaining=limits)
status['currentPlayerDiagnosticCommandsV9']=port
native=copy.deepcopy(status['currentSpriteUploadEvents']);native['hostAndWorkbenchDelivery']=port['sourceNavigationAudit'];native['remaining']=['Other actual upload categories.','Observer overhead/full qualification and inherited R16/R18/type/schema conditions.'];native['limitations']=[s for s in native['limitations'] if not s.startswith('Other upload categories, host/MCP')]+['Sprite host/MCP and source-verified Workbench navigation are now separately verified; other categories and full qualification remain incomplete.'];status['currentSpriteUploadEvents']=native
assembly['references']['playerDiagnosticCommandsV9']=port;assembly['references']['spriteUploadEvents']=native
note='精灵上传session/9完成当前源校验与工作台定位：6个人工/源码及隔离应用MCP旅程校验实际事件目标，源码改变拒绝；2份实际工作台项目定位场景/对象/组件/tint文本输入框，正常关闭、项目关闭进程与临时目录退休、重开无旧owner通过。15项上传界面控制、34项原诊断回归、6项实际openFile受控读取竞态、8项来源准入和真实宿主并发/换主/关闭校验通过；4MiB及多1字节、目录链接、不同扩展名等明确覆盖。6位源码颜色测试曾误写8位预期、切回后无新上传的检查器假设等失败保留，未伪造上传或扩大采样。类型/lint/UI合同/实际依赖守卫通过；其他上传类别、观察成本及R16/R18资格仍未关闭，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='从静态纹理/网格等尚未覆盖类别继续冻结真实上传事件合同与失败基线，扩展资源/字段/提交来源归因；继续观察扰动、既有隔离类型/模式失败及R16/R18剩余资格，第二真实音频设备保持暂缓。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
workflow=(ROOT/docs[2]).read_text(encoding='utf8');heading,newline,rest=workflow.partition('\n');entry='2026-10-13 R17上传来源工作台交付：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。';(ROOT/docs[2]).write_bytes((heading+newline+'\n'+entry+'\n'+rest).encode())
current,mapped=map(read,docs[:2])
for key in ['currentPlayerDiagnosticCommandsV9','currentSpriteUploadEvents','next','currentOriginalCaseAssembly']:current[key]=old_status[key]
assert current==old_status
for key in ['playerDiagnosticCommandsV9','spriteUploadEvents']:mapped['references'][key]=old_assembly['references'][key]
mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
    if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
assert (ROOT/docs[2]).read_text(encoding='utf8').replace('\n'+entry+'\n','',1)==workflow
for p,h in previous['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=port['sourceNavigationAudit'],docs={str(p):sha(p) for p in docs},protected=previous['protected'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps(dict(audit=port['sourceNavigationAudit'],registration=ref((out/'registration.json').relative_to(ROOT)),status=port['status'])))
