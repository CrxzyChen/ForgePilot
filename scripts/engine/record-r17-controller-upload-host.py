"""Reconcile actual host journeys and retain original round acceptance boundaries."""
import collections
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    p = Path(p).resolve()
    return {'path': p.relative_to(ROOT).as_posix(), 'sha256': sha(p)}


def write(p, v):
    Path(p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def check_journey(row):
    assert row['status'] == 'PASS'
    start, session = row['start']['value'], row['start']['value']['sessionId']
    assert start['state'] == 'RUNNING' and start['version'] == 'native-player-diagnostic-session/12'
    samples = row['samples']
    assert len(samples) == 512
    root = Path(row['root'])
    fixture = read(BASE / 'r17-controller-upload-events/fixture-3s39lc/fixture.json')
    native = read(fixture['package'])['runtime']['native']
    catalog = native['controller']['catalog']
    controller = read(root / catalog['controllerPath'])
    instances = {b['id'] for b in controller['runtimeSource']['bindings']}
    scene = read(root / read(root / 'scripts/runtime.json')['scene'])
    events, previous = [], 0
    for value in samples:
        assert value['sessionId'] == session and value['version'] == start['version']
        assert value['projectRevision'] == start['projectRevision'] and value['scope'] == 'next-render-attempt-controller-cpu-upload-calls'
        reply = value['sample']
        assert reply['status'] == 'CONTROLLER_UPLOADS_OBSERVED' and reply['owner'] == start['playerOwner'] and reply['protocol'] == 'native-player-control/11'
        d = reply['data']
        assert d['format'] == 'native-player-controller-upload-events/1' and d['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert d['qualification'] == 'NOT_EVALUATED' and d['complete'] and d['droppedEvents'] == d['unattributedEvents'] == 0
        c = d['context']
        assert c['renderAttempt'] > previous and c['sourceTick'] >= 0 and c['deviceGeneration'] > 0 and c['sceneId'] == scene['id']
        assert c['sourceSession'].startswith('session:')
        previous = c['renderAttempt']
        for kind, path in [('controller', catalog['controllerPath']), ('base', catalog['basePath'])]:
            assert c['resources'][kind] == {'path': path, 'sha256': sha(root / path)}
        for e in d['events']:
            assert not {'partIndex', 'cacheKey', 'slot', 'buffer', 'group'}.intersection(e)
            if e['category'] in ['controller-palette', 'controller-weights']:
                assert e['payloadBytes'] == (1024 if e['category'] == 'controller-palette' else 16)
                assert e['operation'] == 'buffer-write' and e['instanceId'] in instances
            else:
                assert e['operation'] == 'buffer-initialize'
                assert e['category'] in ['controller-transform', 'controller-skin-input', 'controller-morph-deltas', 'controller-vertex-attributes', 'controller-dispatch-parameters']
            for r in e['resources']:
                declared = next(v for v in native['resources'] if v['id'] == r['resource'])
                assert sha(root / declared['projectPath']) == r['contentSha256']
                assert sha(root / r['animationPath']) == r['animationSha256']
                assert any(p['resource'] == r['resource'] and p['skinId'] == r['skinId'] and p['sourceHash'] == r['contentSha256'] for p in catalog['parts'])
            events.append(e)
    assert {'controller-palette','controller-weights'} <= {e['category'] for e in events}
    assert row['stale']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['closed']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_CLOSED'
    assert row['oldVersion']['error']['code'] == 'PLAYER_DIAGNOSTIC_VERSION'
    assert row['read']['value']['sample']['status'] == 'OBSERVED'
    for key, fmt in [('renderer','renderer-resources/3'),('sprites','sprite-upload-events/1'),('static','static-upload-events/1'),('mesh','mesh-upload-events/1'),('controller','controller-gpu/1')]:
        assert row[key]['value']['sample']['data']['format'] == 'native-player-' + fmt
    for key, code in [('sourceClaim','PLAYER_UPLOAD_SOURCE_ARGUMENT'),('staticSourceClaim','PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT'),('meshSourceClaim','PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT')]:
        assert row[key]['error']['code'] == code
    if 'error' in row['gpu']:
        assert row['gpu']['error']['code'] == 'PLAYER_CONTROL_GPU_FRAME_DEFERRED'
    else:
        assert row['gpu']['value']['sample']['data']['format'] == 'native-player-gpu-observation/2'
    assert row['audio']['value']['version'] == start['version']
    assert row['restart']['value']['sessionId'] != session and row['restart']['value']['version'] == 'native-player-diagnostic-session/11'
    assert row['oldRenderer']['value']['sample']['data']['format'] == 'native-player-renderer-resources/3'
    for key in ['stop','finalStop']:
        closed = row[key]['value']
        assert closed['state'] == 'CLOSED' and closed['graceful'] and not closed['forced'] and closed['exitCode'] == 0
        assert closed['closeWitness']['teardownComplete'] and not closed['disposalFallback']
    return {'reads':512,'events':len(events),'categories':dict(collections.Counter(e['category'] for e in events)),'bytes':sum(e['payloadBytes'] for e in events),'normalCloses':2,'gpuTiming':row['gpuTiming']}


assert len(sys.argv) == 6, 'source private discovery prepared checks result paths'
source_path, private_path, discovery_path, prepared_path, checks_path = map(Path, sys.argv[1:])
evidence = {'sourceAndHuman':source_path,'privateMcp':private_path,'discovery':discovery_path,'checks':checks_path,
 'controllerAdmission':BASE/'R17/player-controller-upload-host/run-VUQ7K0/result.json',
 'inheritedMeshAdmission':BASE/'R17/player-mesh-upload-host/run-mhvFke/result.json',
 'inheritedStaticAdmission':BASE/'R17/player-static-upload-host/run-mUib7J/result.json',
 'inheritedSpriteAdmission':BASE/'R17/player-upload-host/run-iVHoSO/result.json',
 'inheritedStaticSourceAdmission':BASE/'R17/static-upload-source-host/run-2yEZJX/result.json',
 'inheritedMeshSourceAdmission':BASE/'R17/mesh-upload-source-host/run-TbghE5/result.json'}
guard_log = Path(next(c['log'] for c in read(checks_path)['cases'] if c['id'] == 'actual-dependency-guard'))
guard_directory = re.search(r'PASS P68-01: 4/4 actual cases; (.+)', guard_log.read_text(encoding='utf8')).group(1).strip()
evidence['actualDependencyGuard'] = Path(guard_directory) / 'result.json'
bindings, records = {}, {}
for key, path in evidence.items():
    d = read(path)
    assert d['status'] == 'PASS' and not d.get('failures', []) and not d.get('skips', []) and not d.get('changedInputs', [])
    assert d['cases'] and all(c['status'] == 'PASS' for c in d['cases'])
    records[key] = d
    bindings[str(path.resolve())] = sha(path)
    for field in ['hashes', 'artifactHashes']:
        for p, h in d.get(field, {}).items():
            assert sha(p) == h, (key, p)
            bindings[p] = h
prepared = read(prepared_path)
assert prepared['status'] == 'PREPARED_NOT_MEASURED' and not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources', 'copied', 'hashes']:
    for p, h in prepared[field].items():
        assert sha(p) == h, (field, p)
        bindings[p] = h
rows, journeys = [], []
for key, count in [('sourceAndHuman', 4), ('privateMcp', 2)]:
    d = records[key]
    assert len(d['cases']) == count
    raw = read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
    journal = [json.loads(line) for line in Path(next(p for p in d['artifactHashes'] if p.endswith('operations.jsonl'))).read_text(encoding='utf8').splitlines()]
    assert len(raw) == count and len(journal) == sum(len(r['requests']) for r in raw)
    for row, case in zip(raw, d['cases'], strict=True):
        detail = check_journey(row)
        assert row['id'] + '/' + row['entry'] == case['id']
        assert case['details'] == {'liveReads': 512, 'events': detail['events'], 'normalCloses': 2}
        ops = [op for op in journal if op['id'] == row['id'] and op['entry'] == row['entry']]
        assert len(ops) == len(row['requests'])
        for i, (op, request) in enumerate(zip(ops, row['requests'], strict=True)):
            assert op['sequence'] == i + 1 and op['receivedMs'] >= op['startedMs']
            assert {k: v for k, v in op.items() if k not in ['id', 'entry', 'sequence', 'startedMs', 'receivedMs']} == request
        reads = [op for op in ops if op['command'] == 'player.diagnostics.controller-uploads' and 'value' in op]
        assert len(reads) == 512 and [op['value'] for op in reads] == row['samples']
        assert all(b['startedMs'] - a['receivedMs'] >= 24 for a, b in zip(reads, reads[1:]))
        journeys.append({'id': case['id'], **detail})
        rows.append(row)
assert len({j['id'] for j in journeys}) == 6
assert len({sha(Path(r['root']) / read(Path(r['root']) / 'scripts/runtime.json')['scene']) for r in rows}) == 2
negative = []
for name in ['missing-events', 'wrong-owner', 'wrong-component', 'resource-hash', 'forced-close', 'short-batch']:
    row = copy.deepcopy(rows[0])
    if name == 'missing-events':
        for s in row['samples']: s['sample']['data']['events'] = []
    elif name == 'wrong-owner': row['samples'][0]['sample']['owner'] = 'session:obsolete'
    elif name == 'wrong-component': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'controller-palette')['instanceId'] = 'instance:wrong'
    elif name == 'resource-hash': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'controller-palette')['resources'][0]['contentSha256'] = '0' * 64
    elif name == 'forced-close': row['stop']['value']['forced'] = True
    else: row['samples'].pop()
    try: check_journey(row)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
admission = records['controllerAdmission']
assert len(admission['cases']) == 5 and len(admission['cases'][1]['details']['controls']) >= 40
assert admission['cases'][3]['details'] == {'command':1048576,'data':524288,'nativeFrame':540672,'completeMcpWire':3153920,'allOneByteOverRejected':True}
assert len(records['discovery']['cases']) == 2 and len(records['checks']['cases']) == 3
assert len(records['actualDependencyGuard']['cases']) == 4
guard_log = Path(next(c['log'] for c in records['checks']['cases'] if c['id'] == 'actual-dependency-guard'))
assert '4/4 actual cases' in guard_log.read_text(encoding='utf8')
failures = [BASE/'R17/player-diagnostic-commands-v12/run-Rdz59B/result.json']
baseline = read(failures[0])
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 4 and not baseline['changedInputs']
checker = 'scripts/engine/check-r17-player-diagnostic-commands-v12.mjs'
key = next(k for k in baseline['sourceSnapshots'] if k.replace('\\','/').endswith(checker))
frozen = failures[0].parent / baseline['sourceSnapshots'][key]
assert sha(frozen) == baseline['hashes'][key]
added = "  row.meshSourceClaim=await call('player.diagnostics.mesh-source',{sessionId:session,target:{}});assert.equal(row.meshSourceClaim.error?.code,'PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT');\n"
assert frozen.read_text(encoding='utf8') == (ROOT/checker).read_text(encoding='utf8').replace(added,'')
prior_path = BASE/'r17-controller-upload-events/native-audit-dwzuws4g/audit.json'
prior = read(prior_path)
for p,h in prior['protected'].items(): assert sha(p)==h
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentControllerUploadHost' not in status
out = Path(tempfile.mkdtemp(prefix='host-audit-', dir=BASE / 'r17-player-diagnostic-commands-v12'))
for p in docs: (out / ('before-' + p.name)).write_bytes(p.read_bytes())
limits = ['Session12 host/MCP controller CPU call delivery only; Workbench controller UI/source navigation remains pending.',
 'Semantic controller dependencies and consumed context are bounded native claims, not current-file verification, unique draws, authored causes or GPU-generated geometry.',
 'Fixed512read batches and schema/frame/wire boundaries do not qualify observer overhead, memory growth, latency or complete workload capacity.',
 'Controller material/internal/UI and other uploads, R16/R17/R18 full qualification remain pending; second physical audio output remains deferred. Formal33/48 and original48tasks/192cases remain unchanged.']
counts = {'journeys':6,'explicitReads':3072,'actualEvents':sum(j['events'] for j in journeys),'normalCloses':12,'schemaWireLifecycleCases':5,'malformedControls':len(admission['cases'][1]['details']['controls']),'inheritedAdmissionCases':sum(len(records[k]['cases']) for k in evidence if k.startswith('inherited')),'discoverySurfaces':2,'dependencyGuard':4}
audit = {'identity':'r17-controller-upload-host-audit/1','status':'SCOPED_CONTROLLER_UPLOAD_HOST_AND_MCP_VERIFIED','prior':ref(prior_path),
 'contract':ref(ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v12.json'),'prepared':ref(prepared_path),
 'evidence':{k:ref(p) for k,p in evidence.items()},'failures':list(map(ref,failures)),'frozenJourneyAssertions':ref(frozen),
 'assertionChange':'Added inherited mesh-source invalid-target rejection; all frozen journey assertions preserved.',
 'journeys':journeys,'auditNegativeControls':negative,'counts':counts,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),
 'dimensions':{'functionalSafety':'PASS_SCOPED_SESSION12_HOST_AND_MCP','workloadCapacity':'SCHEMA_AND_WIRE_BOUNDS_ONLY','performanceQualification':'NOT_RUN','diagnostics':'ACTUAL_CPU_UPLOAD_CALLS_NOT_CAUSAL_OR_GPU_PROOF'},
 'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentControllerUploadHost']=entry
assembly['references']['controllerUploadHost']=entry
note=f"控制器上传会话12宿主/MCP链路已通过：人工命令、源MCP、独立应用MCP各两个普通SDK9控制器项目变体，共3072次固定读取、{counts['actualEvents']}次实际上传、12次正常关闭；实例和声明的模型/动画依赖及控制器/基础资源哈希核对通过。{counts['malformedControls']}项非法数据、5组协议/边界/生命周期、{counts['inheritedAdmissionCases']}组继承准入、双面工具发现、类型/lint/真实依赖守卫通过。首次4路会话12拒绝保留；工作台控制器呈现/定位与完整数值资格仍未完成，正式33/48不变。"
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='完成控制器CPU上传在工作台的呈现及可核验资源定位，再推进控制器材质、内部/UI等未覆盖成本和完整数值资格。R16正式依赖与R18门槛维持，第二真实音频设备继续暂缓；局部通过不提升原案例状态。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17控制器上传宿主：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerUploadHost')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerUploadHost');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'status':audit['status'],'counts':counts}))
