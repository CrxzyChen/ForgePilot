"""Independently reconcile scoped v9 host delivery; no original-case promotion."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=Path('artifacts/engine-functional/r17-player-diagnostic-commands-v9')
def read(p): return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p): return dict(path=str(p).replace('\\','/'),sha256=sha(p))
def write(p,v): (ROOT/p).write_bytes((json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode())
bindings={}
def bind(p,h=None):
    actual=sha(p);assert h is None or h==actual,p
    bindings[str(p)]=actual
def gate(p,count):
    r=read(p);assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases']),p
    assert not r['failures'] and not r['skips'] and not r['changedInputs'],p
    bind(p)
    for key in ['hashes','artifactHashes']:
        for q,h in r.get(key,{}).items(): bind(q,h)
    return r

baseline_path=Path('artifacts/engine-functional/R17/player-diagnostic-commands-v9/run-Quva8T/result.json')
baseline=read(baseline_path);assert baseline['status']=='FAIL' and len(baseline['failures'])==4 and not baseline['changedInputs'] and not baseline['skips']
assert all('PLAYER_DIAGNOSTIC_ARGUMENT' in c['error'] for c in baseline['cases'])
for p,h in baseline['hashes'].items(): bind(baseline_path.parent/baseline['sourceSnapshots'][p],h)
for p,h in baseline['artifactHashes'].items(): bind(p,h)
bind(baseline_path)
contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v9.json';bind(contract,baseline['hashes'][contract])
host_path=Path('artifacts/engine-functional/R17/player-upload-host/run-35ixvs/result.json')
host=gate(host_path,5);negative=host['cases'][1]['details']['controls'];assert len(negative)>=30 and len(negative)==len(set(negative))
assert host['cases'][0]['details']['actualRecords']==9 and host['cases'][0]['details']['unindexedEvents']==128
assert host['cases'][3]['details']==dict(data=524288,nativeFrame=540672,completeMcpWire=3153920,allOneByteOverRejected=True)
assert host['cases'][4]['details']['lifecycleModes']==6
legacy_host=gate('artifacts/engine-functional/R17/player-frame-target-host/run-GVPFoB/result.json',6)
legacy_control=gate('artifacts/engine-functional/R17/player-control-host/run-8ti8SP/result.json',6)

source_path=Path('artifacts/engine-functional/R17/player-diagnostic-commands-v9/run-xjxORE/result.json')
package_path=Path('artifacts/engine-functional/R17/player-diagnostic-commands-v9/run-2b1Owd/result.json')
source,packaged=gate(source_path,4),gate(package_path,2)
legacy_path=Path('artifacts/engine-functional/R17/player-diagnostic-commands-v8/run-0x6Rz8/result.json')
legacy=gate(legacy_path,4)
discovery_path=Path('artifacts/engine-functional/R17/upload-tool-discovery/run-HprmfO/result.json')
discovery=gate(discovery_path,2)
prepared_path=BASE/'prepared-GerT5d/prepared.json';prepared=read(prepared_path);bind(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items(): bind(p,h)
checks_path=BASE/'checks-fj7qkpcc/result.json';checks=read(checks_path);bind(checks_path)
assert checks['status']=='PASS' and not checks['changedInputs'] and len(checks['cases'])==3
for p,h in checks['hashes'].items(): bind(p,h)
for case in checks['cases']: assert case['exitCode']==0;bind(case['log'],case['sha256'])
guard_path=Path('artifacts/r10-architecture/P68-01/run-WkrV21/result.json');gate(guard_path,4)

def observations(report):
    return read(next(p for p in report['artifactHashes'] if p.endswith('observations.json')))
rows=observations(source)+observations(packaged)
assert len(rows)==6 and {r['entry'] for r in rows}=={'human-service','source-mcp','packaged-mcp'}
def verify_row(row):
    assert row['status']=='PASS'
    start=row['start']['value'];assert start['state']=='RUNNING' and start['version']=='native-player-diagnostic-session/9'
    assert len(row['samples'])==8
    calls=[q for q in row['requests'] if q['command']=='player.diagnostics.uploads' and q.get('value')]
    assert [q['value'] for q in calls]==row['samples']
    previous=0;events=0
    for v in row['samples']:
        assert v['sessionId']==start['sessionId'] and v['projectRevision']==start['projectRevision'] and v['version']==start['version']
        assert v['scope']=='next-render-attempt-sprite-cpu-upload-calls' and v['qualification']=='NOT_EVALUATED'
        reply=v['sample'];assert reply['owner']==start['playerOwner'] and reply['status']=='UPLOADS_OBSERVED' and reply['protocol']=='native-player-control/8'
        d=reply['data'];assert d['format']=='native-player-sprite-upload-events/1' and d['timing']=='CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert d['complete'] and d['droppedEvents']==0 and d['unattributedEvents']==0 and d['qualification']=='NOT_EVALUATED'
        c=d['context'];assert c['renderAttempt']>previous and c['deviceGeneration']>0 and c['sourceTick']>=0;previous=c['renderAttempt']
        s=c['source'];assert s['format']=='native-scene-source-address/1' and s['selection'] is None and re.fullmatch('[a-f0-9]{64}',s['sourceRevision'])
        path=Path(row['root'])/s['path'];assert sha(path)==s['sourceSha256'];scene=read(path);assert scene['id']==s['sceneId']
        objects={o['id']:{c['id']:c for c in o['components']} for o in scene['objects']}
        for e in d['events']:
            component=objects[e['objectId']][e['componentId']];assert component['type']=='render:sprite2d'
            semantic=json.dumps([e['objectId'],e['componentId']],separators=(',',':')).encode()
            assert e['renderId']=='render:'+hashlib.sha256(semantic).hexdigest()
            assert e['payloadBytes']=={'sprite-instance':64,'sprite-affine':16}[e['category']]
            for dep in e['sourceDependencies']: assert dep['componentType']==component['type'] and dep['field'] in component['data']
        events+=len(d['events'])
        assert len(json.dumps(d,ensure_ascii=False,separators=(',',':')).encode())<=524288
        assert len(json.dumps(v,ensure_ascii=False,separators=(',',':')).encode())<=1048576
    assert events>0
    for name,code in [('stale','PLAYER_DIAGNOSTIC_SESSION_STALE'),('closed','PLAYER_DIAGNOSTIC_SESSION_CLOSED'),('oldVersion','PLAYER_DIAGNOSTIC_VERSION')]:assert row[name]['error']['code']==code
    for name in ['stop','finalStop']:
        v=row[name]['value'];assert v['state']=='CLOSED' and v['graceful'] and not v['forced'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
    assert row['restart']['value']['sessionId']!=start['sessionId'] and row['restart']['value']['version']=='native-player-diagnostic-session/8'
    return events
event_count=sum(verify_row(r) for r in rows)
wire_count=0
for row in rows:
    if row['entry']=='human-service':continue
    wire=Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl';lines=(ROOT/wire).read_bytes().splitlines();assert len(lines)==len(row['requests'])
    for i,(line,request) in enumerate(zip(lines,row['requests'],strict=True),1):
        assert len(line)+1<=3153920
        reply=json.loads(line);assert reply['id']==i
        result=reply['result'];key='error' if result.get('isError') else 'value';assert result['structuredContent']==request[key]
        assert json.loads(result['content'][0]['text'])==result['structuredContent'];wire_count+=1

corruption_controls=[]
for name in ['owner','tick','bytes','source-hash','component','close','no-events']:
    row=copy.deepcopy(rows[0]);d=next(v['sample']['data'] for v in row['samples'] if v['sample']['data']['events'])
    if name=='owner': row['samples'][0]['sample']['owner']='session:obsolete'
    elif name=='tick':d['context']['sourceTick']=-1
    elif name=='bytes':d['events'][0]['payloadBytes']+=1
    elif name=='source-hash':d['context']['source']['sourceSha256']='0'*64
    elif name=='component':d['events'][0]['componentId']='instance:absent'
    elif name=='close':row['stop']['value']['forced']=True
    else:
        for v in row['samples']:v['sample']['data']['events']=[]
    # Keep the serialized request mirror consistent so each oracle is exercised.
    for call,value in zip([q for q in row['requests'] if q['command']=='player.diagnostics.uploads' and q.get('value')],row['samples'],strict=True):call['value']=copy.deepcopy(value)
    try:verify_row(row)
    except (AssertionError,KeyError):corruption_controls.append(name)
    else:raise AssertionError('corrupted evidence accepted: '+name)

docs=[Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status,assembly=map(read,docs[:2]);old_status,old_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentPlayerDiagnosticCommandsV9' not in status
prior_lifecycle=read(status['currentSpriteUploadEvents']['lifecycleAudit']['path'])
for p,h in prior_lifecycle['protected'].items():bind(p,h)
prior_v8=read(status['currentPlayerDiagnosticCommandsV8']['receipt'])
for path in ['scripts/engine/check-r17-player-diagnostic-commands-v8.mjs','scripts/engine/check-r17-player-frame-target-workbench.mjs','scripts/engine/r17-player-frame-target-gui-controls-main.mjs']:
    old=[h for p,h in prior_v8['bindings'].items() if (ROOT/p).resolve()==(ROOT/path).resolve()];assert old and all(h==sha(path) for h in old);bind(path)
for p,h in prior_lifecycle['hashes'].items():
    if Path(p).suffix=='.rs' or str(p).endswith('ai-game-player.exe'):bind(p,h)
bind(__file__)
out=Path(tempfile.mkdtemp(prefix='host-audit-',dir=ROOT/BASE))
for p in docs:(out/('before-'+p.name)).write_bytes((ROOT/p).read_bytes())
limits=['This delivers sprite CPU upload events through human command service/source and private application MCP. Workbench manual presentation/current-source hash-checked navigation are NOT_IMPLEMENTED.',
        'Source membership and hashes are checked by this audit against immutable fixtures; the production read command does not certify current source or navigate.',
        'GPU private fixture uses synthetic revision; host rejects it unchanged. FAILED/DEFERRED/overflow DTO admission uses explicit controlled data; actual surface deferral remains NOT_RUN.',
        'Other upload categories, numeric observer overhead, memory/GPU/full qualification and inherited isolated type/schema failures remain incomplete. R16 deferred second audio device remains deferred.',
        'No installation/publication, active client replacement or formal case promotion.']
audit=dict(identity='r17-upload-host-audit/1',status='SCOPED_SPRITE_UPLOAD_HOST_MCP_VERIFIED',contract=ref(contract),baseline=ref(baseline_path),schemaClient=ref(host_path),sourceHumanMcp=ref(source_path),packagedMcp=ref(package_path),legacyV8=ref(legacy_path),discovery=ref(discovery_path),prepared=ref(prepared_path),checks=ref(checks_path),guard=ref(guard_path),journeys=6,uploadReads=48,events=event_count,gracefulCloses=12,mcpWireReplies=wire_count,negativeControls=len(negative),corruptionControls=corruption_controls,hashes=bindings,protected=prior_lifecycle['protected'],limitations=limits,qualification='NOT_RUN',formalAdmission=False,
    preservedFailures=[ref('artifacts/engine-functional/R17/player-upload-host/run-8DuhP8/result.json'),ref('artifacts/engine-functional/R17/player-upload-host/run-8DuhP8/checker-before-error-code-fix.mjs')],
    failureResolution='Initial wrong-status client control expected outer control error; existing decode validator emits PLAYER_DIAGNOSTIC_PROTOCOL. Only this new test expectation corrected. Initial lint control-character-regex warning fixed by equivalent code-point path check; original assertions unchanged.')
write(out/'audit.json',audit)
port=dict(status=audit['status'],contract=ref(contract),audit=ref((out/'audit.json').relative_to(ROOT)),implementation='HOST_MCP_ONLY_GUI_PENDING',qualification='NOT_RUN',formalAdmission=False,remaining=limits)
status['currentPlayerDiagnosticCommandsV9']=port
status['next']='完成session/9上传事件的工作台显式读取、当前源哈希/语义成员校验定位及实际GUI验收；随后其他上传类别、观察扰动、既有隔离类型/模式失败和R16/R18剩余资格。'
assembly['references']['playerDiagnosticCommandsV9']=port
note=f'显式session/9→control/8上传读取已通过人工/源码MCP/隔离应用MCP共6旅程、48次读取、{event_count}个实际上传事件、12次正常关闭；61无效输入及精确数据/原生帧/MCP完整线帧边界、请求互斥/关联/超时/取消通过。原v8四旅程及原断言保留，类型/lint/实际依赖守卫通过。源码hash和语义成员由独立审核核对夹具；生产命令尚不提供当前源验证定位，GUI待完成。其他类别、观察扰动和正式资格未提升，33/48不变。'
assert len(negative)==61
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for c in assembly['cases']:
    if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:c['reconciliation']+=' '+note
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
workflow=(ROOT/docs[2]).read_text(encoding='utf8');heading,newline,rest=workflow.partition('\n')
entry='2026-10-13 R17精灵上传宿主交付：'+note+' 见[范围审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。'
(ROOT/docs[2]).write_bytes((heading+newline+'\n'+entry+'\n'+rest).encode())
current,mapped=map(read,docs[:2]);assert current.pop('currentPlayerDiagnosticCommandsV9')==port
for key in ['next','currentOriginalCaseAssembly']:current[key]=old_status[key]
assert current==old_status and mapped['references'].pop('playerDiagnosticCommandsV9')==port
mapped['remainingWork']=old_assembly['remainingWork']
for c,old in zip(mapped['cases'],old_assembly['cases'],strict=True):
    if c['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:assert c['reconciliation']==old['reconciliation']+' '+note;c['reconciliation']=old['reconciliation']
assert mapped==old_assembly
assert (ROOT/docs[2]).read_text(encoding='utf8').replace('\n'+entry+'\n','',1)==workflow
for p,h in prior_lifecycle['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=port['audit'],docs={str(p):sha(p) for p in docs},protected=prior_lifecycle['protected'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps(dict(audit=port['audit'],registration=ref((out/'registration.json').relative_to(ROOT)),status=port['status'])))
