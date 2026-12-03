"""Register raw-resource verification separately from pending Workbench delivery."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
def read(p): return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p): return {'path':str(p).replace('\\','/'),'sha256':sha(p)}
def write(p,v): (ROOT/p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
bindings={}
def bind(p,h=None):
    actual=sha(p);assert h is None or h==actual,(str(p),h,actual);bindings[str(p)]=actual

paths={
    'admission':BASE/'R17/static-upload-source-host/run-ifquQn/result.json',
    'owner':BASE/'R17/static-upload-source-owner/run-bsqjO9/result.json',
    'sourceHuman':BASE/'R17/static-upload-source-command/run-dAPfNG/result.json',
    'private':BASE/'R17/static-upload-source-command/run-Fac5jD/result.json',
    'discovery':BASE/'R17/static-upload-source-tool-discovery/run-aCOV9q/result.json',
    'oldAdmission':BASE/'R17/upload-source-host/run-1Qj82T/result.json',
    'oldJourneys':BASE/'R17/upload-source-command/run-foJsdA/result.json',
    'guard':ROOT/'artifacts/r10-architecture/P68-01/run-Hk7oLv/result.json',
}
data={k:read(p) for k,p in paths.items()}
for key,count in zip(paths,[8,1,4,2,2,8,4,4],strict=True):
    result=data[key];bind(paths[key])
    assert result['status']=='PASS' and len(result['cases'])==count
    assert all(c['status']=='PASS' for c in result['cases'])
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    for field in ['hashes','artifactHashes']:
        for p,h in result.get(field,{}).items():bind(Path(p),h)

def check_row(row):
    assert row['status']=='PASS'
    start=row['start']['value'];target=row['target'];receipt=row['source']['value']
    assert start['state']=='RUNNING' and start['version']=='native-player-diagnostic-session/10'
    assert receipt['format']=='native-player-static-upload-source-verification/1' and receipt['sessionId']==start['sessionId']
    assert receipt['target']==target and receipt['contentSha256']==target['resource']['contentSha256']
    assert receipt['scope']=='CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'
    asset=Path(row['root'])/target['resource']['path']
    assert sha(asset)==receipt['contentSha256'] and asset.stat().st_size==receipt['bytes']
    assert receipt['assetKind']=='image' and target['category']=='static-texture'
    assert row['stale']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['changed']['error']['code']=='PLAYER_STATIC_UPLOAD_SOURCE_STALE'
    assert row['closedSource']['value']==receipt
    assert row['restart']['value']['version']=='native-player-diagnostic-session/9'
    assert row['restart']['value']['sessionId']!=start['sessionId']
    assert row['replaced']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['older']['error']['code']=='PLAYER_DIAGNOSTIC_VERSION'
    for key in ['stop','finalStop']:
        stop=row[key]['value'];assert stop['state']=='CLOSED' and stop['graceful'] and not stop['forced']
        assert stop['exitCode']==0 and stop['closeWitness']['teardownComplete']
    return dict(id=row['id']+'/'+row['entry'],resource=target['resource'],bytes=receipt['bytes'],normalCloses=2)

journeys=[];rows=[]
for key in ['sourceHuman','private']:
    raw=read(next(Path(p) for p in data[key]['artifactHashes'] if p.endswith('observations.json')))
    assert len(raw)==len(data[key]['cases'])
    for row,case in zip(raw,data[key]['cases'],strict=True):
        record=check_row(row);assert record['id']==case['id'];journeys.append(record);rows.append(row)
negative=[]
for name in ['wrong-hash','wrong-owner','changed-content-accepted','closed-receipt-changed','forced-close']:
    row=copy.deepcopy(rows[0])
    if name=='wrong-hash':row['source']['value']['contentSha256']='0'*64
    elif name=='wrong-owner':row['source']['value']['sessionId']='player:obsolete'
    elif name=='changed-content-accepted':row['changed']={'value':row['source']['value']}
    elif name=='closed-receipt-changed':row['closedSource']['value']['bytes']+=1
    else:row['finalStop']['value']['forced']=True
    try:check_row(row)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError('Corrupt evidence accepted: '+name)

baseline_path=BASE/'R17/static-upload-source-command/run-WAXuAn/result.json';baseline=read(baseline_path);bind(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==4 and len(baseline['cases'])==4 and not baseline['skips']
for p,snapshot in baseline['sourceSnapshots'].items():bind(baseline_path.parent/snapshot,baseline['hashes'][p])
for p,h in baseline['artifactHashes'].items():bind(Path(p),h)
baseline_rows=read(next(Path(p) for p in baseline['artifactHashes'] if p.endswith('observations.json')))
for row in baseline_rows:
    assert row['start']['value']['state']=='RUNNING'
    assert row['source']['error']['code']==('WORKSPACE_COMMAND_UNKNOWN' if row['entry']=='human-service' else 'ENGINE_MCP_TOOL_NOT_FOUND')

prepared_path=BASE/'r17-static-upload-source/prepared-sBXZ3T/prepared.json';prepared=read(prepared_path);bind(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():bind(Path(p),h)
lint_path=BASE/'r17-static-upload-source/lint-jrxnnb0o/result.json';lint=read(lint_path);bind(lint_path)
assert lint['exitCode']==0 and lint['status']=='PASS';bind(Path(lint['log']),lint['logSha256'])
for p,h in lint['hashes'].items():bind(Path(p),h)
# Full tsc was run in exec session31746 (terminal exit0, empty output) after
# all production edits. No TypeScript production sources changed afterwards;
# the isolated build binds the same sources. This is an explicit tool receipt,
# not a fabricated file-based compiler log or a new compiler run.
typecheck=dict(command=['node','node_modules/typescript/bin/tsc','--noEmit'],evidenceKind='EXEC_TOOL_TRANSCRIPT',sessionId=31746,exitCode=0,output='',sourceBinding=ref(prepared_path),scope='Current production TypeScript; later additions are mjs/Python probes and documentation only.')

admission=data['admission']['cases'];controls=admission[2]['details']['controls']
assert len(controls)==len(set(controls)) and len(controls)>=40
assert admission[4]['details']['exactBytes']==67108864 and admission[4]['details']['chunkBytes']==65536 and admission[4]['details']['oneByteOverRejected']
assert admission[7]['details']['mutations']==3
assert data['owner']['cases'][0]['details']==dict(normalStarts=2,normalCloses=2,busyRejected=True,crossCommandBusyBothDirections=True,closedHistory=True,replacedOwnerDuringIo=True,disposedDuringIo=True,sourceUnchanged=True)
prior_path=BASE/'r17-player-diagnostic-commands-v10/host-delivery-audit-v7xs1fng/audit.json';prior=read(prior_path);bind(prior_path)
for p,h in prior['protected'].items():bind(Path(p),h)
contract=Path('docs/design/R17-STATIC-UPLOAD-SOURCE-v1.json');bind(contract);bind(Path(__file__))
docs=[Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentStaticUploadSource' not in status
out=Path(tempfile.mkdtemp(prefix='source-audit-',dir=BASE/'r17-static-upload-source'))
for p in docs:(out/('before-'+p.name)).write_bytes((ROOT/p).read_bytes())
limits=[
    'Host raw-resource verification only. Static upload Workbench display and navigation, actual opened asset byte recheck, dirty-buffer/project ownership handling and GUI/full-window evidence remain NOT_IMPLEMENTED/NOT_RUN.',
    'Live host commands verify supplied real previously observed standalone-texture claims. OBJ/GLB targets are controlled raw-byte checks; no new ordinary indexed mesh event delivery, decoding, catalog membership, scene freshness, unique referrer or event-authentication claim.',
    'A successful hash receipt does not freeze the file. Future GUI opening must recheck the actual displayed bytes before installing/activating them.',
    'Other upload categories, numeric observer/memory/GPU/full qualification and inherited isolated type/schema gaps remain unfinished. Second physical audio device remains deferred; R16 formal dependency and R18 remain unaccepted.'
]
audit=dict(identity='r17-static-upload-source-audit/1',status='SCOPED_STATIC_RESOURCE_SOURCE_HOST_VERIFIED_GUI_PENDING',contract=ref(contract),baseline=ref(baseline_path),prior=ref(prior_path),evidence={k:ref(p) for k,p in paths.items()},prepared=ref(prepared_path),lint=ref(lint_path),typecheck=typecheck,
           counts=dict(admission=8,malformedControls=len(controls)+1,controlledMeshTargets=5,owner=1,sourceHuman=4,private=2,normalCommandCloses=12,normalOwnerCloses=2,discovery=2,oldAdmission=8,oldJourneys=4,guard=4),journeys=journeys,corruptionControls=negative,hashes=bindings,protected=prior['protected'],limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=ref(contract),audit=ref(out/'audit.json'),implementation='HOST_MCP_RAW_RESOURCE_VERIFICATION',remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentStaticUploadSource']=entry;assembly['references']['staticUploadSource']=entry
port=copy.deepcopy(status['currentPlayerDiagnosticCommandsV10'])
index=next(i for i,v in enumerate(port['remaining']) if v.startswith('Static current-resource'))
port['remaining'][index]='Static current-resource raw-byte source verification now has separate host/MCP evidence. Workbench display, actual-opened-byte validation/navigation and GUI evidence remain pending.'
status['currentPlayerDiagnosticCommandsV10']=port;assembly['references']['playerDiagnosticCommandsV10']=port
note='静态资源来源新增session/10独立static-source命令：按当前路径/哈希只读校验，不伪造场景对象或因果关系；64MiB文件上限、64KiB流式读取、路径跳转/文件变化/会话归属检查。冻结4条未知命令失败后，资源准入8/8、双接口互斥与换主1/1、人工/源码4/4、隔离应用2/2、发现2/2和旧精灵来源回归通过。六条旅程12次正常关闭；OBJ/GLB仅受控字节校验，资源GUI、实际打开字节复核和完整资格尚未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='冻结静态上传工作台展示/资源打开合同与真实UI失败基线，接入手动静态采样、资源身份/范围/缺失提示和当前文件校验，再以实际显示字节复核完成资源定位。保持其他上传类别、观察扰动/内存/GPU资格、R16正式依赖和R18待验收；第二真实音频设备暂缓。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=(ROOT/docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT/docs[2]).write_text(heading+newline+'\n2026-10-13 R17静态资源来源：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentStaticUploadSource')
for key in ['currentPlayerDiagnosticCommandsV10','next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('staticUploadSource');mapped['references']['playerDiagnosticCommandsV10']=before_assembly['references']['playerDiagnosticCommandsV10'];mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps({'audit':entry['audit'],'status':entry['status'],'counts':audit['counts']}))
