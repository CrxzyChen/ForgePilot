"""Register mesh component/resource verification without claiming Workbench opening."""
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):
    p=Path(p).resolve();return {'path':p.relative_to(ROOT).as_posix(),'sha256':sha(p)}
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def check_row(row):
    assert row['status']=='PASS'
    session=row['start']['value']['sessionId']
    assert row['start']['value']['version']=='native-player-diagnostic-session/11' and row['start']['value']['state']=='RUNNING'
    assert len(row['targets'])==len(row['verified'])==4
    assert [t['kind'] for t in row['targets']]==['component','component','resource','resource']
    assert [t['componentType'] for t in row['targets'][:2]]==['render:mesh3d','render:material']
    assert [t['role'] for t in row['targets'][2:]]==['mesh','normal']
    for target,value in zip(row['targets'],row['verified'],strict=True):
        assert value['format']=='native-player-mesh-upload-source-verification/1' and value['sessionId']==session and value['target']==target
        component=target['kind']=='component'
        path=Path(row['root'])/(target['source']['path'] if component else target['resource']['path'])
        digest=target['source']['sourceSha256'] if component else target['resource']['contentSha256']
        assert value['contentSha256']==digest==sha(path) and value['bytes']==path.stat().st_size
        assert value['assetKind']==('scene' if component else 'mesh' if target['role']=='mesh' else 'image')
        assert value['scope']==('CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF' if component else 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF')
        if component:
            scene=read(path);assert scene['id']==target['source']['sceneId']
            objects=[o for o in scene['objects'] if o['id']==target['objectId']];assert len(objects)==1
            comps=[c for c in objects[0]['components'] if c['id']==target['componentId']];assert len(comps)==1 and comps[0]['type']==target['componentType']
    assert len(row['changed'])==3 and all(c['error']['code']=='PLAYER_MESH_UPLOAD_SOURCE_STALE' for c in row['changed'])
    assert row['stale']['error']['code']==row['replaced']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['older']['error']['code']=='PLAYER_DIAGNOSTIC_VERSION'
    assert row['closedSource']['value']['sessionId']==session and row['closedSource']['value']['target']==row['targets'][0]
    assert row['restart']['value']['version']=='native-player-diagnostic-session/10' and row['restart']['value']['sessionId']!=session
    for key in ['stop','finalStop']:
        v=row[key]['value'];assert v['state']=='CLOSED' and v['graceful'] and not v['forced'] and not v['disposalFallback'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
    return {'id':row['id']+'/'+row['entry'],'verifiedTargets':4,'changedFilesRejected':3,'closedHistory':True,'normalCloses':2}

assert len(sys.argv)==2,'private MCP result path'
paths={
 'sourceHuman':BASE/'R17/mesh-upload-source-command/run-BngavD/result.json',
 'privateMcp':Path(sys.argv[1]),
 'admission':BASE/'R17/mesh-upload-source-host/run-IWop8H/result.json',
 'owner':BASE/'R17/mesh-upload-source-owner/run-3SuTVK/result.json',
 'discovery':BASE/'R17/mesh-upload-source-tool-discovery/run-n33mgm/result.json',
 'checks':BASE/'r17-mesh-upload-source/checks-l8kjxkqa/result.json',
 'oldSpriteSource':BASE/'R17/upload-source-host/run-VQ7FJS/result.json',
 'oldStaticSource':BASE/'R17/static-upload-source-host/run-jCqmVu/result.json',
 'meshEventAdmission':BASE/'R17/player-mesh-upload-host/run-4HyFV9/result.json',
 'oldStaticCommands':BASE/'R17/static-upload-source-command/run-Cj74hz/result.json',
}
guard_log=Path(next(c['log'] for c in read(paths['checks'])['cases'] if c['id']=='actual-dependency-guard'))
paths['dependencyGuard']=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',guard_log.read_text(encoding='utf8')).group(1).strip())/'result.json'
records,bindings={},{}
for key,path in paths.items():
    d=read(path);assert d['status']=='PASS' and not d.get('failures',[]) and not d.get('skips',[]) and not d.get('changedInputs',[])
    assert d['cases'] and all(c['status']=='PASS' for c in d['cases'])
    records[key]=d;bindings[str(path.resolve())]=sha(path)
    for field in ['hashes','artifactHashes']:
        for p,h in d.get(field,{}).items():assert sha(p)==h,(key,p);bindings[p]=h
expected={'sourceHuman':4,'privateMcp':2,'admission':9,'owner':1,'discovery':2,'checks':3,'oldSpriteSource':8,'oldStaticSource':8,'meshEventAdmission':5,'oldStaticCommands':4,'dependencyGuard':4}
assert {k:len(d['cases']) for k,d in records.items()}==expected
admission=records['admission']['cases'];details={c['id']:c['details'] for c in admission}
controls=details['strict-target-admission'];assert len(controls['componentControls'])==26 and len(controls['resourceControls'])==33
assert details['exact-source-budget-and-one-byte-over']=={'exactBytes':4194304,'oneByteOverRejected':True}
assert details['resource-exact64mib-one-over-and-stream-cancellation']['exactBytes']==67108864 and details['resource-exact64mib-one-over-and-stream-cancellation']['oneByteOverRejected'] and details['resource-exact64mib-one-over-and-stream-cancellation']['postCloseCancellation']
owner=records['owner']['cases'][0]['details']
for flag in ['busyRejected','crossCommandBusyBothDirections','closedHistory','replacedOwnerDuringIo','disposedDuringIo','sourceUnchanged','spriteWrongTypeRejected']:assert owner[flag]
assert owner['sharedSourceFamilies']==3 and owner['normalStarts']==owner['normalCloses']==2
journeys,rows=[],[]
for key in ['sourceHuman','privateMcp']:
    d=records[key];raw=read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
    assert len(raw)==len(d['cases'])
    for row,case in zip(raw,d['cases'],strict=True):
        detail=check_row(row);assert detail['id']==case['id']
        assert case['details']=={'observedTargetsVerified':4,'changedSourceAndResourcesRejected':3,'closedHistoryVerified':True,'normalCloses':2}
        journeys.append(detail);rows.append(row)
assert len({j['id'] for j in journeys})==6 and len({r['targets'][0]['source']['sourceSha256'] for r in rows})==2
negative=[]
for name in ['missing-target','changed-owner','component-type','resource-hash','forced-close']:
    row=copy.deepcopy(rows[0])
    if name=='missing-target':row['verified'].pop()
    elif name=='changed-owner':row['verified'][0]['sessionId']='player:obsolete'
    elif name=='component-type':row['targets'][0]['componentType']='render:material';row['verified'][0]['target']['componentType']='render:material'
    elif name=='resource-hash':row['targets'][2]['resource']['contentSha256']='0'*64;row['verified'][2]['target']['resource']['contentSha256']='0'*64;row['verified'][2]['contentSha256']='0'*64
    else:row['stop']['value']['forced']=True
    try:check_row(row)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
prepared_path=BASE/'r17-mesh-upload-source/prepared-8e8CKJ/prepared.json'
prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
baseline_path=BASE/'R17/mesh-upload-source-command/run-eOSjba/result.json';baseline=read(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==4 and not baseline['changedInputs']
raw=read(next(p for p in baseline['artifactHashes'] if p.endswith('observations.json')))
assert len(raw)==4
for row in raw:
    rejected=[r for r in row['requests'] if r['command']=='player.diagnostics.mesh-source'];assert len(rejected)==1 and rejected[0]['error']['code'] in ['WORKSPACE_COMMAND_UNKNOWN','ENGINE_MCP_TOOL_NOT_FOUND']
checker='scripts/engine/check-r17-mesh-upload-source-command.mjs'
key=next(k for k in baseline['sourceSnapshots'] if k.replace('\\','/').endswith(checker))
frozen=baseline_path.parent/baseline['sourceSnapshots'][key]
assert sha(frozen)==baseline['hashes'][key]==sha(ROOT/checker)
preserved=[]
for name in ['studio/workspace/player-upload-source.ts','studio/workspace/player-static-upload-source.ts','studio/contracts/native-player-upload-source.ts','studio/contracts/native-player-static-upload-source.ts']:
    key=next(k for k in baseline['hashes'] if k.replace('\\','/').endswith(name));assert sha(ROOT/name)==baseline['hashes'][key];preserved.append(name)
prior_path=BASE/'r17-player-diagnostic-commands-v11/host-audit-bq4c1lx_/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentMeshUploadSource' not in status
out=Path(tempfile.mkdtemp(prefix='source-audit-',dir=BASE/'r17-mesh-upload-source'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=['Host/MCP supplied-claim verification only. Workbench mesh presentation, exact opened-byte validation and actual component/resource navigation remain NOT_IMPLEMENTED and need their own frozen UI contract.',
 'Raw component membership is not runtime state or authored causal proof; raw shared resource bytes are not decoded asset/catalog validation or a unique referrer. Recorded targets come from prior real ordinary windows; a new verifying session does not authenticate those old events.',
 'Component4MiB/resource64MiB and64KiB chunks are bounded read contracts, not memory or observer-overhead qualification. Full controller/dynamic/internal/UI cost attribution, R16/R17/R18 numeric and original-case acceptance remain pending. Second physical audio output stays deferred; formal33/48 unchanged.']
audit={'identity':'r17-mesh-upload-source-audit/1','status':'SCOPED_MESH_COMPONENT_AND_RESOURCE_SOURCE_VERIFIED','prior':ref(prior_path),'contract':ref(ROOT/'docs/design/R17-MESH-UPLOAD-SOURCE-v1.json'),
 'evidence':{k:ref(p) for k,p in paths.items()},'prepared':ref(prepared_path),'failureBaseline':ref(baseline_path),'frozenAssertions':ref(frozen),'preservedSourceContractsAndReaders':preserved,
 'counts':{'journeys':6,'observedTargetsVerified':24,'changedFilesRejected':18,'normalCloses':14,'admissionGroups':9,'malformedTargets':59,'ownerRaces':1,'inheritedSourceCases':16,'inheritedMeshAdmission':5,'inheritedStaticCommandCases':4,'discoverySurfaces':2,'dependencyGuard':4},
 'journeys':journeys,'auditNegativeControls':negative,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),
 'dimensions':{'functionalSafety':'PASS_SCOPED_READONLY_CLAIM_VERIFICATION','capacity':'EXACT_FILE_LIMITS_NOT_PROCESS_PEAK_QUALIFICATION','performanceQualification':'NOT_RUN','diagnostics':'CURRENT_BYTES_AND_SEMANTIC_MEMBERSHIP_NOT_EVENT_AUTHENTICATION'},'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentMeshUploadSource']=entry;assembly['references']['meshUploadSource']=entry
note='网格来源专用校验已完成宿主/MCP交付：6个普通项目旅程验证24个真实观测目标（网格/材质组件及共享网格/法线资源），18次变化文件拒绝、含会话竞争检查共14次正常关闭。9组准入含59非法目标、4MiB/64MiB精确及越界边界、关闭文件后取消与共享来源槽竞态通过；旧精灵/静态来源16组、网格事件5组、旧静态命令4旅程、双面工具发现和类型/lint/依赖守卫通过。保留首次4路未知命令失败，原校验器及旅程断言未改；工作台呈现、实际打开字节和定位仍待实施，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='使用已验证的会话11网格事件与mesh-source专用协议，完成工作台网格呈现、实际打开字节核对、组件/共享资源定位及标签生命周期。继续其余控制器/动态几何、内部/UI成本归因和完整资格；R16依赖、第二音频暂缓与正式33/48保持。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17网格来源校验：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentMeshUploadSource')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('meshUploadSource');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'status':audit['status'],'counts':audit['counts']}))
