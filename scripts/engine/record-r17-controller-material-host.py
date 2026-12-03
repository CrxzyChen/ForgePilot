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


HASH_CACHE={}
def sha(p):
    p=Path(p).resolve();st=p.stat();key=(str(p),st.st_size,st.st_mtime_ns)
    if key in HASH_CACHE:return HASH_CACHE[key]
    with Path(p).open('rb') as f:
        HASH_CACHE[key]=hashlib.file_digest(f, 'sha256').hexdigest()
    return HASH_CACHE[key]


def ref(p):
    p = Path(p).resolve()
    return {'path': p.relative_to(ROOT).as_posix(), 'sha256': sha(p)}


def write(p, v):
    Path(p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def check_journey(row):
    assert row['status'] == 'PASS'
    start, session = row['start']['value'], row['start']['value']['sessionId']
    assert start['state'] == 'RUNNING' and start['version'] == 'native-player-diagnostic-session/13'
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
        assert reply['status'] == 'CONTROLLER_UPLOADS_OBSERVED' and reply['owner'] == start['playerOwner'] and reply['protocol'] == 'native-player-control/12'
        d = reply['data']
        assert d['format'] == 'native-player-controller-upload-events/2' and d['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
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
                assert e['category'] in ['controller-transform', 'controller-skin-input', 'controller-morph-deltas', 'controller-vertex-attributes', 'controller-dispatch-parameters','controller-material-settings']
            for r in e['resources']:
                declared = next(v for v in native['resources'] if v['id'] == r['resource'])
                assert sha(root / declared['projectPath']) == r['contentSha256']
                assert sha(root / r['animationPath']) == r['animationSha256']
                assert any(p['resource'] == r['resource'] and p['skinId'] == r['skinId'] and p['sourceHash'] == r['contentSha256'] for p in catalog['parts'])
            events.append(e)
    assert {'controller-palette','controller-weights'} <= {e['category'] for e in events}
    assert row['stale']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['closed']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_CLOSED'
    settings=[e for e in events if e['category']=='controller-material-settings']
    assert len(settings)==4 and all(e['payloadBytes']==16 and e['instanceId'] is None and len(e['resources'])==1 for e in settings)
    assert row['oldVersion']['value']['sample']['data']['format']=='native-player-controller-upload-events/1'
    receipt=row['controllerSource']['value'];assert receipt['format']=='native-player-controller-upload-source-verification/1' and receipt['sessionId']==session
    assert receipt['resolved']=={'path':catalog['controllerPath'],'contentSha256':sha(root/catalog['controllerPath'])}
    assert row['closedSource']['value']==receipt and row['replacedSource']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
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
    assert row['restart']['value']['sessionId'] != session and row['restart']['value']['version'] == 'native-player-diagnostic-session/12'
    assert row['oldRenderer']['value']['sample']['data']['format'] == 'native-player-renderer-resources/3'
    for key in ['stop','finalStop']:
        closed = row[key]['value']
        assert closed['state'] == 'CLOSED' and closed['graceful'] and not closed['forced'] and closed['exitCode'] == 0
        assert closed['closeWitness']['teardownComplete'] and not closed['disposalFallback']
    return {'reads':512,'events':len(events),'categories':dict(collections.Counter(e['category'] for e in events)),'bytes':sum(e['payloadBytes'] for e in events),'normalCloses':2,'gpuTiming':row['gpuTiming']}


assert len(sys.argv) == 6, 'source private discovery prepared checks result paths'
source_path, private_path, discovery_path, prepared_path, checks_path = map(Path, sys.argv[1:])
evidence = {'sourceAndHuman':source_path,'privateMcp':private_path,'discovery':discovery_path,'checks':checks_path,
 'controllerAdmission':BASE/'R17/player-controller-material-host/run-UXMeY2/result.json',
 'inheritedControllerAdmission':BASE/'R17/player-controller-upload-host/run-Ad5ZOM/result.json',
 'inheritedMeshAdmission':BASE/'R17/player-mesh-upload-host/run-APCOcL/result.json',
 'inheritedStaticAdmission':BASE/'R17/player-static-upload-host/run-7DBtSK/result.json',
 'inheritedSpriteAdmission':BASE/'R17/player-upload-host/run-rFmNzZ/result.json',
 'inheritedStaticSourceAdmission':BASE/'R17/static-upload-source-host/run-yFh5eR/result.json',
 'inheritedMeshSourceAdmission':BASE/'R17/mesh-upload-source-host/run-aL6er6/result.json',
 'inheritedControllerSourceAdmission':BASE/'R17/controller-upload-source-host/run-7vaL41/result.json',
 'inheritedControllerSourceOwner':BASE/'R17/controller-upload-source-owner/run-1che1T/result.json'}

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
        reads = [op for op in ops if op['command'] == 'player.diagnostics.controller-uploads' and 'value' in op and op['value']['version']=='native-player-diagnostic-session/13']
        assert len(reads) == 512 and [op['value'] for op in reads] == row['samples']
        assert all(b['startedMs'] - a['receivedMs'] >= 24 for a, b in zip(reads, reads[1:]))
        journeys.append({'id': case['id'], **detail})
        rows.append(row)
assert len({j['id'] for j in journeys}) == 6
assert len({sha(Path(r['root']) / read(Path(r['root']) / 'scripts/runtime.json')['scene']) for r in rows}) == 2
negative = []
for name in ['missing-events', 'wrong-owner', 'wrong-component', 'resource-hash', 'forced-close', 'short-batch','missing-material','stale-source-receipt']:
    row = copy.deepcopy(rows[0])
    if name == 'missing-events':
        for s in row['samples']: s['sample']['data']['events'] = []
    elif name == 'wrong-owner': row['samples'][0]['sample']['owner'] = 'session:obsolete'
    elif name == 'wrong-component': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'controller-palette')['instanceId'] = 'instance:wrong'
    elif name == 'resource-hash': next(e for s in row['samples'] for e in s['sample']['data']['events'] if e['category'] == 'controller-palette')['resources'][0]['contentSha256'] = '0' * 64
    elif name == 'forced-close': row['stop']['value']['forced'] = True
    elif name=='missing-material':
        for s in row['samples']:s['sample']['data']['events']=[e for e in s['sample']['data']['events'] if e['category']!='controller-material-settings']
    elif name=='stale-source-receipt':row['controllerSource']['value']['sessionId']='player:obsolete'
    else: row['samples'].pop()
    try: check_journey(row)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
admission = records['controllerAdmission']
assert len(admission['cases']) == 6 and len(admission['cases'][2]['details']['controls']) >= 40
assert admission['cases'][4]['details'] == {'command':1048576,'data':524288,'nativeFrame':540672,'completeMcpWire':3153920,'allOneByteOverRejected':True}
assert len(records['discovery']['cases']) == 2 and len(records['checks']['cases']) == 3
assert len(records['actualDependencyGuard']['cases']) == 4
guard_log = Path(next(c['log'] for c in records['checks']['cases'] if c['id'] == 'actual-dependency-guard'))
assert '4/4 actual cases' in guard_log.read_text(encoding='utf8')
failures = [BASE/'R17/player-diagnostic-commands-v13/run-zf1buP/result.json']
baseline = read(failures[0])
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 4 and not baseline['changedInputs']
checker = 'scripts/engine/check-r17-player-diagnostic-commands-v13.mjs'
key = next(k for k in baseline['sourceSnapshots'] if k.replace('\\','/').endswith(checker))
frozen = failures[0].parent / baseline['sourceSnapshots'][key]
assert sha(frozen) == baseline['hashes'][key]
expected=frozen.read_text(encoding='utf8').replace("const sourceTarget={role:'controller'","const sourceTarget={format:'native-player-controller-upload-source-target/1',role:'controller'")
for family in ['mesh','static','sprite']:expected=expected.replace('native-player-'+family+'-upload-events/2','native-player-'+family+'-upload-events/1')
assert expected==(ROOT/checker).read_text(encoding='utf8')
checker_failures=[BASE/'R17/player-diagnostic-commands-v13/run-DWU5uX/result.json',BASE/'R17/player-diagnostic-commands-v13/run-YyE9QD/result.json']
for failure in checker_failures:
    d=read(failure);assert d['status']=='FAIL' and not d['changedInputs']
    raw=read(next(p for p in d['artifactHashes'] if p.endswith('observations.json')))
    assert all('native-player-mesh-upload-events/2' in r['error'] and len(r['samples'])==512 for r in raw)
prior_path=BASE/'r17-controller-material-upload/native-audit-bgssys5z/audit.json'
prior=read(prior_path)
native_build_path=ROOT/prior['evidence']['build']['path']
assert sha(native_build_path)==prior['evidence']['build']['sha256']
native_build=read(native_build_path)
for field in ['hashes','binaries']:
    for p,h in native_build[field].items():assert sha(p)==h,('native-build',p)
legacy=read(BASE/'r17-player-diagnostic-commands-v12/host-audit-2n7p7j_w/audit.json')
legacy_checker='scripts/engine/check-r17-player-diagnostic-commands-v12.mjs'
legacy_keys=[p for p in legacy['hashes'] if p.replace('\\','/').endswith(legacy_checker)]
assert legacy_keys
for p in legacy_keys:assert sha(p)==legacy['hashes'][p]
for p,h in prior['protected'].items(): assert sha(p)==h
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentControllerMaterialUploadHost' not in status
out = Path(tempfile.mkdtemp(prefix='host-audit-', dir=BASE / 'r17-player-diagnostic-commands-v13'))
for p in docs: (out / ('before-' + p.name)).write_bytes(p.read_bytes())
limits=['Session13 host/MCP delivery of controller events2 only; Workbench still explicitly selects session12/events1. No implicit GUI upgrade.',
 'Actual native window records admitted unchanged. Textured GPU actor uses controlled non-protocol context: raw report is rejected; only its real CPU event bytes/dependencies are used in explicitly unavailable-context composite schema controls. This is not raw textured wire or ordinary textured-controller window coverage.',
 'Current controller source bytes verified while running and closed with stale-owner rejection. Native event metadata itself remains an unauthenticated claim, not a unique material/image/channel/draw or authored cause.',
 'Fixed512read batches, 256-event/512KiB and wire limits do not qualify observer overhead, memory, latency or complete cost. Internal/UI and other uploads and full R16/R17/R18 qualification remain unresolved; second physical audio deferred, formal33/48 and original48tasks/192cases unchanged.']

counts = {'journeys':6,'explicitReads':3072,'actualEvents':sum(j['events'] for j in journeys),'normalCloses':12,'schemaWireLifecycleCases':6,'malformedControls':len(admission['cases'][2]['details']['controls'])+len(admission['cases'][0]['details']['controls'])+1,'inheritedAdmissionCases':sum(len(records[k]['cases']) for k in evidence if k.startswith('inherited')),'discoverySurfaces':2,'dependencyGuard':4,'materialSettingsCalls':24,'materialSettingsBytes':384,'runningAndClosedSourceReceipts':12}
audit = {'identity':'r17-controller-material-host-audit/2','status':'SCOPED_CONTROLLER_MATERIAL_HOST_AND_MCP_VERIFIED','prior':ref(prior_path),
 'contract':ref(ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v13.json'),'prepared':ref(prepared_path),
 'evidence':{k:ref(p) for k,p in evidence.items()},'failures':list(map(ref,failures)),'frozenJourneyAssertions':ref(frozen),
 'priorRegistrationFailure':ref(BASE/'r17-player-diagnostic-commands-v13/host-audit-1upm7hrz/registration-failure-recovery.json'),
 'assertionChange':'Added required format to the controller source target and restored inherited mesh/static/sprite format1 expectations. Only controller events are version2. Original v12 checker remains unchanged; baseline and failed full journeys retained.', 'checkerFailures':list(map(ref,checker_failures)),
 'journeys':journeys,'auditNegativeControls':negative,'counts':counts,'hashes':bindings,'protected':prior['protected'],'recorder':ref(Path(__file__)),
 'dimensions':{'functionalSafety':'PASS_SCOPED_SESSION13_HOST_AND_MCP','workloadCapacity':'SCHEMA_AND_WIRE_BOUNDS_ONLY','performanceQualification':'NOT_RUN','diagnostics':'ACTUAL_CPU_UPLOAD_CALLS_NOT_CAUSAL_OR_GPU_PROOF'},
 'limitations':limits,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'audit.json',audit)
entry={'status':audit['status'],'contract':audit['contract'],'audit':ref(out/'audit.json'),'remaining':limits,'qualification':'NOT_RUN','formalAdmission':False}
status['currentControllerMaterialUploadHost']=entry
assembly['references']['controllerMaterialUploadHost']=entry
note=f"控制器材质会话13宿主/MCP已交付：人工命令、源码与独立应用MCP各两个SDK9变体，共3072次读取、{counts['actualEvents']}次实际CPU上传，其中24次384字节材质设置；12次正常关闭与12份运行/关闭来源回执通过。旧会话12仍返回events1，新增6组准入/边界/生命周期、{counts['malformedControls']}项非法数据和{counts['inheritedAdmissionCases']}组继承检查、双面工具发现、类型/lint/依赖守卫通过。四路会话13拒绝及首次继承格式预期错误保留。GPU纹理事件仅用于明确不可用上下文的组合准入，真实纹理窗口/工作台events2及数值资格仍待完成；正式33/48不变。"
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='接入控制器材质events2的Workbench显式会话13呈现和资源定位，继续内部/UI等未覆盖成本与完整数值资格。R16依赖、第二真实音频暂缓、原始48任务192案例及正式33/48保持。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17控制器材质宿主：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerMaterialUploadHost')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerMaterialUploadHost');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',{'audit':entry['audit'],'docs':{str(p):sha(p) for p in docs},'protected':prior['protected'],'formalAdmission':False})
print(json.dumps({'audit':entry['audit'],'status':audit['status'],'counts':counts}))
