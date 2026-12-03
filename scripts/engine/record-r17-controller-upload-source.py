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
    assert row['start']['value']['version']=='native-player-diagnostic-session/12' and row['start']['value']['state']=='RUNNING'
    assert len(row['targets'])==len(row['verified'])==7
    assert [t['role'] for t in row['targets']]==['controller','base','animation','mesh','mesh','mesh','mesh']
    root=Path(row['root'])
    for target,value in zip(row['targets'],row['verified'],strict=True):
        assert value['format']=='native-player-controller-upload-source-verification/1' and value['sessionId']==session and value['target']==target
        path=root/value['resolved']['path'];digest=target['resource']['contentSha256']
        assert value['resolved']['contentSha256']==digest==sha(path) and value['bytes']==path.stat().st_size
        mesh=target['role']=='mesh'
        assert value['assetKind']==('mesh' if mesh else 'json')
        assert value['scope']==('CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION' if mesh else 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF')
        if mesh:
            manifest_path=root/'scripts/runtime.json';manifest=read(manifest_path);catalog_path=root/manifest['resource_catalog']
            assert value['mapping']=={'manifestSha256':sha(manifest_path),'catalog':{'path':manifest['resource_catalog'],'sha256':sha(catalog_path)}}
            matches=[r for r in read(catalog_path)['resources'] if r['id']==target['resource']['id']]
            assert len(matches)==1 and matches[0]['kind']=='mesh' and matches[0]['projectPath']==value['resolved']['path'] and matches[0]['sourceHash']==digest
        else: assert value['mapping'] is None and value['resolved']['path']==target['resource']['path']
    assert len(row['changed'])==7 and all(c['error']['code']=='PLAYER_CONTROLLER_UPLOAD_SOURCE_STALE' for c in row['changed'])
    assert row['stale']['error']['code']==row['replaced']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['older']['error']['code']=='PLAYER_DIAGNOSTIC_VERSION'
    assert row['closedSource']['value']['sessionId']==session and row['closedSource']['value']['target']==row['targets'][0]
    assert row['restart']['value']['version']=='native-player-diagnostic-session/11' and row['restart']['value']['sessionId']!=session
    for key in ['stop','finalStop']:
        v=row[key]['value'];assert v['state']=='CLOSED' and v['graceful'] and not v['forced'] and not v['disposalFallback'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
    calls=[r for r in row['requests'] if r['command']=='player.diagnostics.controller-source']
    assert len(calls)==18 and len([r for r in calls if 'value' in r])==8
    assert [r['value'] for r in calls if 'value' in r][:7]==row['verified']
    return {'id':row['id']+'/'+row['entry'],'verifiedTargets':7,'changedFilesRejected':7,'closedHistory':True,'normalCloses':2}

assert len(sys.argv)==2,'private MCP result path'
paths={
 'sourceHuman':BASE/'R17/controller-upload-source-command/run-2ikTan/result.json',
 'privateMcp':Path(sys.argv[1]),
 'admission':BASE/'R17/controller-upload-source-host/run-4vhZTO/result.json',
 'owner':BASE/'R17/controller-upload-source-owner/run-UdbGAm/result.json',
 'discovery':BASE/'R17/controller-upload-source-tool-discovery/run-FHUCoa/result.json',
 'checks':BASE/'r17-controller-upload-source/checks-8_eciyz4/result.json',
 'oldSpriteSource':BASE/'R17/upload-source-host/run-2kwgLu/result.json',
 'oldStaticSource':BASE/'R17/static-upload-source-host/run-uhQsBn/result.json',
 'oldMeshSource':BASE/'R17/mesh-upload-source-host/run-dCLFdi/result.json',
 'controllerEventAdmission':BASE/'R17/player-controller-upload-host/run-MtEJtZ/result.json',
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
expected={'sourceHuman':4,'privateMcp':2,'admission':9,'owner':1,'discovery':2,'checks':3,'oldSpriteSource':8,'oldStaticSource':8,'oldMeshSource':9,'controllerEventAdmission':5,'dependencyGuard':4}
assert {k:len(d['cases']) for k,d in records.items()}==expected
admission=records['admission']['cases'];details={c['id']:c['details'] for c in admission}
controls=details['exact-detached-target-admission'];assert len(controls['pathAndShapeControls'])==33 and controls['semanticControls']==4 and controls['detached']
assert details['exact-json-manifest-and-catalog-budgets']=={'json':4194304,'manifest':1048576,'catalog':4194304,'allOneByteOverRejected':True}
large=details['model64mib-chunk-cancellation-and-mapping-change-during-read'];assert large['exactBytes']==67108864 and large['oneByteOverRejected'] and large['checkpoints']>1024 and large['cancellationPoints']==large['metadataChangesDuringRead']==2
assert details['exact-host-and-complete-mcp-wire-boundaries']=={'host':16384,'completeMcpWire':57344,'allOneByteOverRejected':True}
owner=records['owner']['cases'][0]['details']
for flag in ['closedHistory','replacedOwnerDuringIo','disposedDuringIo','sourceUnchanged']:assert owner[flag]
assert owner['sourceFamilies']==4 and owner['crossBusyRejections']==7 and owner['normalStarts']==owner['normalCloses']==2
journeys,rows=[],[]
for key in ['sourceHuman','privateMcp']:
    d=records[key];raw=read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
    assert len(raw)==len(d['cases'])
    for row,case in zip(raw,d['cases'],strict=True):
        detail=check_row(row);assert detail['id']==case['id']
        assert case['details']=={'observedTargetsVerified':7,'changedResourcesRejected':7,'closedHistoryVerified':True,'normalCloses':2}
        journeys.append(detail);rows.append(row)
assert len({j['id'] for j in journeys})==6 and len({sha(Path(r['root'])/read(Path(r['root'])/'scripts/runtime.json')['scene']) for r in rows})==2
negative=[]
for name in ['missing-target','changed-owner','resolved-path','resource-hash','forced-close']:
    row=copy.deepcopy(rows[0])
    if name=='missing-target':row['verified'].pop()
    elif name=='changed-owner':row['verified'][0]['sessionId']='player:obsolete'
    elif name=='resolved-path':row['verified'][0]['resolved']['path']='animations/controller-base.json'
    elif name=='resource-hash':row['targets'][2]['resource']['contentSha256']='0'*64;row['verified'][2]['target']['resource']['contentSha256']='0'*64;row['verified'][2]['resolved']['contentSha256']='0'*64
    else:row['stop']['value']['forced']=True
    try:check_row(row)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
prepared_path=BASE/'r17-controller-upload-source/prepared-HiPMkN/prepared.json'
prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
baseline_path=BASE/'R17/controller-upload-source-command/run-o5ziWU/result.json';baseline=read(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==4 and not baseline['changedInputs']
raw=read(next(p for p in baseline['artifactHashes'] if p.endswith('observations.json')))
assert len(raw)==4
for row in raw:
    rejected=[r for r in row['requests'] if r['command']=='player.diagnostics.controller-source'];assert len(rejected)==1 and rejected[0]['error']['code'] in ['WORKSPACE_COMMAND_UNKNOWN','ENGINE_MCP_TOOL_NOT_FOUND']
checker='scripts/engine/check-r17-controller-upload-source-command.mjs'
key=next(k for k in baseline['sourceSnapshots'] if k.replace('\\','/').endswith(checker))
frozen=baseline_path.parent/baseline['sourceSnapshots'][key]
assert sha(frozen)==baseline['hashes'][key]==sha(ROOT/checker)
preserved=[]
for name in ['studio/workspace/player-upload-source.ts','studio/workspace/player-static-upload-source.ts','studio/contracts/native-player-upload-source.ts','studio/contracts/native-player-static-upload-source.ts','studio/workspace/player-mesh-upload-source.ts','studio/contracts/native-player-mesh-upload-source.ts']:
    key=next(k for k in baseline['hashes'] if k.replace('\\','/').endswith(name));assert sha(ROOT/name)==baseline['hashes'][key];preserved.append(name)
prior_path=BASE/'r17-player-diagnostic-commands-v12/host-audit-2n7p7j_w/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentControllerUploadSource' not in status
out=Path(tempfile.mkdtemp(prefix='source-audit-',dir=BASE/'r17-controller-upload-source'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limits=['Host/MCP raw-file claim verification only; Workbench presentation, actual opened bytes, dirty-buffer safety and resource navigation remain pending.',
 'Semantic mesh IDs resolve via the current SDK9 manifest/catalog. The receipt does not prove that mapping was captured by the event, decoder/skin membership, a unique referrer or authored cause. JSON role is raw-byte file classification, not schema admission.',
 'Per-file4MiBJSON/1MiBmanifest/4MiBcatalog/64MiBmesh and64KiB chunks bound reads, not process memory, latency or observer overhead. Remaining cost coverage and full R16/R17/R18 qualification stay pending; second physical audio output deferred; formal33/48 unchanged.']
audit={'identity':'r17-controller-upload-source-audit/1','status':'SCOPED_CONTROLLER_RESOURCE_SOURCE_VERIFIED','prior':ref(prior_path),'contract':ref(ROOT/'docs/design/R17-CONTROLLER-UPLOAD-SOURCE-v1.json'),
 'evidence':{k:ref(p) for k,p in paths.items()},'prepared':ref(prepared_path),'failureBaseline':ref(baseline_path),'frozenAssertions':ref(frozen),'preservedSourceContractsAndReaders':preserved,
 'retainedLintFailures':[ref(BASE/'r17-controller-upload-source/checks-wrjfs71t/result.json'),ref(BASE/'r17-controller-upload-source/checks-u8wikc88/result.json')],
 'counts':{'journeys':6,'observedTargetsVerified':42,'changedFilesRejected':42,'normalCloses':14,'admissionGroups':9,'malformedTargets':37,'ownerRaces':1,'inheritedSourceCases':25,'inheritedControllerAdmission':5,'discoverySurfaces':2,'dependencyGuard':4},
 'journeys':journeys,'auditNegativeControls':negative,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),
 'dimensions':{'functionalSafety':'PASS_SCOPED_READONLY_CLAIM_VERIFICATION','capacity':'EXACT_FILE_LIMITS_NOT_PROCESS_PEAK_QUALIFICATION','performanceQualification':'NOT_RUN','diagnostics':'CURRENT_RAW_BYTES_AND_CURRENT_CATALOG_MAPPING_NOT_EVENT_AUTHENTICATION'},'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentControllerUploadSource']=entry;assembly['references']['controllerUploadSource']=entry
note='控制器资源来源校验已完成宿主/MCP交付：6个普通SDK9项目旅程验证42个真实观测目标（控制器、基准、动画及模型资源），42次变化文件拒绝，含会话竞争检查共14次正常关闭。9组准入含37非法目标、JSON/清单/目录/模型精确及越界边界、目录变化与读取取消、四来源命令共享槽竞态通过；旧来源25组、控制器事件5组、双面工具发现、类型/lint/真实依赖守卫通过。首次4路未知命令失败及原断言保留；当前目录解析不等于捕获时目录证明，工作台展示/打开字节/资源定位仍待实施，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='接入会话12控制器上传展示与controller-source专用校验，在工作台打开资源前重新核对实际显示字节、当前目录和会话生命周期，保留未保存文档。继续剩余成本归因和完整资格；R16正式依赖、第二音频暂缓与正式33/48保持。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17控制器来源校验：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerUploadSource')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerUploadSource');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'status':audit['status'],'counts':audit['counts']}))
