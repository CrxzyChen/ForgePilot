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
    assert start['state'] == 'RUNNING' and start['version'] == 'native-player-diagnostic-session/11'
    samples = row['samples']
    assert len(samples) == 512
    events, previous = [], 0
    for value in samples:
        assert value['sessionId'] == session and value['version'] == start['version']
        assert value['projectRevision'] == start['projectRevision'] and value['scope'] == 'next-render-attempt-mesh-cpu-upload-calls'
        reply = value['sample']
        assert reply['status'] == 'MESH_UPLOADS_OBSERVED' and reply['owner'] == start['playerOwner'] and reply['protocol'] == 'native-player-control/10'
        d = reply['data']
        assert d['format'] == 'native-player-mesh-upload-events/1' and d['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        assert d['qualification'] == 'NOT_EVALUATED' and d['complete'] and d['droppedEvents'] == d['unattributedEvents'] == d['omittedIdentityBindings'] == 0
        c, source = d['context'], d['context']['source']
        assert c['renderAttempt'] > previous and c['sourceTick'] >= 0 and c['deviceGeneration'] > 0
        previous = c['renderAttempt']
        raw = Path(row['root']) / source['path']
        assert source['format'] == 'native-scene-source-address/1' and source['sourceSha256'] == sha(raw)
        assert source['sceneId'] == read(raw)['id'] and source['selection'] is None
        for e in d['events']:
            assert not {'partIndex', 'cacheKey', 'slot', 'buffer'}.intersection(e)
            if e['category'] == 'mesh-instance':
                assert e['payloadBytes'] == 148 and e['operation'] in ['buffer-write', 'buffer-initialize']
                assert e['objectId'] in [f'fixture:mesh-{i}' for i in range(5)]
                assert e['meshComponentId'] == 'instance:mesh3d' and e['materialComponentId'] == 'instance:material'
                assert e['attribution'] == 'KNOWN_DRAW_COMPONENTS_NOT_CAUSAL_PROOF'
            else:
                assert e['category'] == 'material-data-settings' and e['payloadBytes'] == 16 and e['operation'] == 'buffer-initialize'
                assert e['attribution'] == 'SHARED_BINDING_NOT_UNIQUE_DRAW'
                assert [r['role'] for r in e['resources']] == ['mesh', 'normal']
                for resource in e['resources']:
                    assert sha(Path(row['root']) / resource['path']) == resource['contentSha256']
            events.append(e)
    assert {e['category'] for e in events} == {'mesh-instance', 'material-data-settings'}
    assert any(e['operation'] == 'buffer-write' for e in events)
    assert row['stale']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['closed']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_CLOSED'
    assert row['oldVersion']['error']['code'] == 'PLAYER_DIAGNOSTIC_VERSION'
    assert row['read']['value']['sample']['status'] == 'OBSERVED'
    assert row['renderer']['value']['sample']['data']['format'] == 'native-player-renderer-resources/3'
    assert row['sprites']['value']['sample']['data']['format'] == 'native-player-sprite-upload-events/1'
    assert row['static']['value']['sample']['data']['format'] == 'native-player-static-upload-events/1'
    assert row['sourceClaim']['error']['code'] == 'PLAYER_UPLOAD_SOURCE_ARGUMENT'
    assert row['staticSourceClaim']['error']['code'] == 'PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT'
    assert row['controller']['error']['code'] == 'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE'
    if 'error' in row['gpu']:
        assert row['gpu']['error']['code'] == 'PLAYER_CONTROL_GPU_FRAME_DEFERRED'
    else:
        assert row['gpu']['value']['sample']['data']['format'] == 'native-player-gpu-observation/2'
    assert row['audio']['value']['version'] == start['version']
    assert row['restart']['value']['sessionId'] != session and row['restart']['value']['version'] == 'native-player-diagnostic-session/10'
    assert row['oldRenderer']['value']['sample']['data']['format'] == 'native-player-renderer-resources/3'
    for key in ['stop', 'finalStop']:
        closed = row[key]['value']
        assert closed['state'] == 'CLOSED' and closed['graceful'] and not closed['forced'] and closed['exitCode'] == 0
        assert closed['closeWitness']['teardownComplete'] and not closed['disposalFallback']
    return {'reads': 512, 'events': len(events), 'categories': dict(collections.Counter(e['category'] for e in events)), 'bytes': sum(e['payloadBytes'] for e in events), 'normalCloses': 2, 'gpuTiming': row['gpuTiming']}


assert len(sys.argv) == 7, 'source private discovery prepared checks inherited-session9 result paths'
source_path, private_path, discovery_path, prepared_path, checks_path, inherited_path = map(Path, sys.argv[1:])
evidence = {'sourceAndHuman': source_path, 'privateMcp': private_path, 'discovery': discovery_path, 'checks': checks_path,
            'inheritedSession9': inherited_path,
            'meshAdmission': BASE / 'R17/player-mesh-upload-host/run-ptYkS0/result.json',
            'inheritedStaticAdmission': BASE / 'R17/player-static-upload-host/run-0k2Vwn/result.json',
            'inheritedSpriteAdmission': BASE / 'R17/player-upload-host/run-fEyNtE/result.json',
            'inheritedSourceAdmission': BASE / 'R17/static-upload-source-host/run-onm6h3/result.json'}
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
        reads = [op for op in ops if op['command'] == 'player.diagnostics.mesh-uploads' and 'value' in op]
        assert len(reads) == 512 and [op['value'] for op in reads] == row['samples']
        assert all(b['startedMs'] - a['receivedMs'] >= 24 for a, b in zip(reads, reads[1:]))
        journeys.append({'id': case['id'], **detail})
        rows.append(row)
assert len({j['id'] for j in journeys}) == 6
assert len({r['samples'][0]['sample']['data']['context']['source']['sourceSha256'] for r in rows}) == 2
negative = []
for name in ['missing-events', 'wrong-owner', 'wrong-component', 'resource-hash', 'forced-close', 'short-batch']:
    row = copy.deepcopy(rows[0])
    if name == 'missing-events':
        for s in row['samples']: s['sample']['data']['events'] = []
    elif name == 'wrong-owner': row['samples'][0]['sample']['owner'] = 'session:obsolete'
    elif name == 'wrong-component': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'mesh-instance')['meshComponentId'] = 'instance:wrong'
    elif name == 'resource-hash': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'material-data-settings')['resources'][0]['contentSha256'] = '0' * 64
    elif name == 'forced-close': row['stop']['value']['forced'] = True
    else: row['samples'].pop()
    try: check_journey(row)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
admission = records['meshAdmission']
assert len(admission['cases']) == 5 and len(admission['cases'][1]['details']['controls']) >= 40
assert admission['cases'][3]['details'] == {'command':1048576,'data':524288,'nativeFrame':540672,'completeMcpWire':3153920,'allOneByteOverRejected':True}
assert len(records['discovery']['cases']) == 2 and len(records['checks']['cases']) == 3
assert len(records['actualDependencyGuard']['cases']) == 4
guard_log = Path(next(c['log'] for c in records['checks']['cases'] if c['id'] == 'actual-dependency-guard'))
assert '4/4 actual cases' in guard_log.read_text(encoding='utf8')
failures = [BASE / 'R17/player-diagnostic-commands-v11/run-Y3cWKU/result.json', BASE / 'R17/mesh-upload-tool-discovery/run-2HphiO/result.json']
assert all(read(p)['status'] == 'FAIL' and not read(p)['changedInputs'] for p in failures)
assert len(read(failures[0])['failures']) == 4 and len(read(failures[1])['failures']) == 2
baseline = read(failures[0])
checker = 'scripts/engine/check-r17-player-diagnostic-commands-v11.mjs'
key = next(k for k in baseline['sourceSnapshots'] if k.replace('\\','/').endswith(checker))
frozen = failures[0].parent / baseline['sourceSnapshots'][key]
assert sha(frozen) == baseline['hashes'][key]
assert frozen.read_text(encoding='utf8').replace('.sort()', '.sort((a,b)=>a.localeCompare(b))') == (ROOT / checker).read_text(encoding='utf8')
prior_path = BASE / 'r17-mesh-upload-events/native-audit-wri2vwft/audit.json'
prior = read(prior_path)
for p, h in prior['protected'].items(): assert sha(p) == h
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentMeshUploadHost' not in status
out = Path(tempfile.mkdtemp(prefix='host-audit-', dir=BASE / 'r17-player-diagnostic-commands-v11'))
for p in docs: (out / ('before-' + p.name)).write_bytes(p.read_bytes())
limits = ['Session11 host/MCP actual call delivery only; Workbench mesh UI and verified source/navigation still need their own implementation and acceptance.',
          'Source/object/component and resource metadata are bounded admitted claims. Shared bindings have no unique draw; final changed fields and committed context are not causal proof or GPU completion.',
          'Controlled GPU DTOs and unavailable/error/boundary tests establish admission, not compiler provenance; ordinary journeys separately establish compiler-indexed delivery. Source commands inherited in session11 retain existing sprite/static target contracts and do not accept invented mesh targets.',
          'Fixed512read diagnostic fixture and schema capacities do not qualify observer overhead, process memory, GPU capacity, latency or complete workloads. Controller/dynamic/internal/UI uploads and full R16/R17/R18 qualification remain pending. Second physical audio output remains deferred; formal33/48 and original cases unchanged.']
counts = {'journeys':6,'explicitReads':3072,'actualEvents':sum(j['events'] for j in journeys),'normalCloses':12,'schemaWireLifecycleCases':5,'malformedControls':len(admission['cases'][1]['details']['controls']),'inheritedAdmissionCases':18,'inheritedSession9Cases':len(records['inheritedSession9']['cases']),'discoverySurfaces':2,'dependencyGuard':4}
audit = {'identity':'r17-mesh-upload-host-audit/1','status':'SCOPED_MESH_UPLOAD_HOST_AND_MCP_VERIFIED','prior':ref(prior_path),
         'contract':ref(ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v11.json'),'prepared':ref(prepared_path),
         'evidence':{k:ref(p) for k,p in evidence.items()},'failures':list(map(ref,failures)),'frozenJourneyAssertions':ref(frozen),
         'assertionChange':'Only explicit localeCompare added for deterministic literal category sort lint; all frozen journey assertions preserved.',
         'journeys':journeys,'auditNegativeControls':negative,'counts':counts,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),
         'dimensions':{'functionalSafety':'PASS_SCOPED_SESSION11_HOST_AND_MCP','workloadCapacity':'SCHEMA_AND_WIRE_BOUNDS_ONLY','performanceQualification':'NOT_RUN','diagnostics':'ACTUAL_CPU_UPLOAD_CALLS_NOT_CAUSAL_OR_GPU_PROOF'},
         'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentMeshUploadHost']=entry
assembly['references']['meshUploadHost']=entry
note=f"网格上传会话11宿主/MCP链路已通过：人工命令、源MCP、独立应用MCP各两个普通项目，共3072次固定读取、{counts['actualEvents']}次实际上传、12次正常关闭；148字节实例与16字节共享材质事件均有真实来源/组件/资源哈希验证。89项非法数据、5组协议/边界/生命周期、18组继承准入及旧会话9、双面工具发现、类型/lint/依赖守卫通过。首次4路版本拒绝及2路工具说明失败保留；工作台网格呈现/定位与数值资格仍未完成，正式33/48不变。"
assert counts['malformedControls']==89
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='完成网格实例/共享材质上传在工作台的呈现及真实来源定位，随后补齐控制器/动态几何、内部/UI等成本归因和完整数值资格。R16正式依赖与R18门槛维持，第二真实音频设备继续暂缓，不把局部宿主通过提升为原案例验收。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17网格上传宿主：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentMeshUploadHost')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('meshUploadHost');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'status':audit['status'],'counts':counts}))
