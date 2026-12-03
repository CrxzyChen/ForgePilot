import copy, hashlib, json, re, tempfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-renderer-diagnostics'
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'));bindings={}
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda v:bind(*v),items))
e=read(BASE/'executions.json');bind(BASE/'executions.json');gates={}
for name in ['baseline','current','v1','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][f],h) for f,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifacts',g.get('artifactHashes',{})).items());gates[name]=g
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 if name!='baseline':assert g['status']=='PASS'
b,c=gates['baseline'],gates['current'];assert len(b['cases'])==len(c['cases'])==2
assert [r['id'] for r in b['cases']]==[r['id'] for r in c['cases']]
for p in ['scripts/engine/check-r17-player-renderer-diagnostics.py','docs/design/R17-PLAYER-RENDERER-DIAGNOSTICS-v1.json']:bind(p,b['hashes'][str(ROOT/p)])
for row in b['cases']:
 assert row['status']=='FAIL' and row['exitCode']==1 and row['requests']==[]
 assert ((ROOT/e['baseline']['path']).parent/row['id']/'stderr.jsonl').read_text().strip()=='[player] PLAYER_CONTROL_SELECTION'
def sample(v):
 assert v['format']=='native-player-renderer-resources/1' and v['qualification']=='NOT_EVALUATED'
 assert v['complete'] and v['droppedRecords']==0 and v['drawItemsTruncated']==0 and v['sourceAliasesTruncated'] is False
 assert v['maxRecords']==256 and len(v['records'])<=256 and v['maxReturnedBytes']==524288
 assert len(json.dumps(v,ensure_ascii=False,separators=(',',':')).encode())<=524288
 assert v['frame']>0 and v['deviceGeneration']>=1 and v['tick']>=10 and v['sourceTick']<=v['tick']
 assert v['sourceSession'] and v['ownedResourcePayloadBytes']>0
 assert sum(r['payloadBytes'] for r in v['records'])==v['staticAssetPayloadBytes']
 assert sum(v['dynamicPayloadBytes'].values())+v['staticAssetPayloadBytes']==v['ownedResourcePayloadBytes']
 assert 'driver-overhead' in v['unaccountedCategories'] and v['counterScope'] and v['dynamicPayloadAttribution']
 assert v['unattributedRecords']==sum(not r['sources'] for r in v['records'])
 for row in v['records']:
  assert set(row)=={'kind','payloadBytes','sources'} and 0<=len(row['sources'])<=32 and row['payloadBytes']>=0
  for a in row['sources']:
   assert set(a)=={'path','sha256'} and re.fullmatch('[a-f0-9]{64}',a['sha256']) and len(a['path'].encode())<=1024
def closed(row,protocol):
 assert row['status']=='PASS' and row['exitCode']==0 and row['readerErrors']==[] and row['renderedBeforeClose']
 reply=row['close'];assert reply['protocol']==protocol and reply['status']=='CLOSED' and reply['error'] is None
 assert all(reply['data'][k] is True for k in ['teardownComplete','workerReleased','audioReleased','rendererReleased','windowReleased'])
 assert row['terminal']['succeeded'] and row['terminal']['complete'] and row['terminal']['outstandingContexts']==0
owners=set();samples=[]
for row in c['cases']:
 closed(row,'native-player-control/2');owner=row['attached']['owner'];owners.add(owner)
 wire=[json.loads(line) for line in ((ROOT/e['current']['path']).parent/row['id']/'stdout.jsonl').read_text().splitlines() if line.startswith('{')]
 replies=[v for v in wire if v.get('protocol')=='native-player-control/2']
 assert replies==[row['attached'],*[r['reply'] for r in row['requests']]]
 observed=[v['data'] for v in replies if v['status']=='RENDERER_OBSERVED'];assert observed==row['rendererSnapshots'] and len(observed)==2
 for v in observed:
  sample(v)
  for allocation in v['records']:
   for a in allocation['sources']:bind(Path(row['root'])/a['path'],a['sha256'])
  samples.append(dict(project=row['id'],frame=v['frame'],tick=v['tick'],deviceGeneration=v['deviceGeneration'],staticAssetPayloadBytes=v['staticAssetPayloadBytes'],dynamicPayloadBytes=v['dynamicPayloadBytes'],ownedResourcePayloadBytes=v['ownedResourcePayloadBytes'],unattributedRecords=v['unattributedRecords']))
 assert observed[1]['frame']>observed[0]['frame'] and observed[1]['sourceSession']==observed[0]['sourceSession']
 for field in ['meshWork','textureWork']:assert observed[1][field]['gpu_uploads']==observed[0][field]['gpu_uploads']
 for req in row['requests']:
  reply=req['reply'];assert reply['owner']==owner and reply['protocol']=='native-player-control/2' and reply['qualification']=='NOT_EVALUATED'
  assert len(json.dumps(reply,ensure_ascii=False,separators=(',',':')).encode())<=540672
  assert req['aliveBefore'] and (reply['status']=='CLOSED' or req['aliveAfter'])
assert len(owners)==2
assert len(gates['v1']['cases'])==2
for row in gates['v1']['cases']:closed(row,'native-player-control/1')
guard=gates['guard'];assert len(guard['cases'])==4 and guard['skips']==guard['failures']==guard['changedInputs']==[]
unit=read(e['tests']['path']);bind(e['tests']['path']);assert unit['status']=='PASS';many(unit['hashes'].items())
counts={}
for row in unit['cases']:
 assert row['exitCode']==0
 log=(ROOT/row['path']).read_text(encoding='utf-8');bind(row['path'])
 counts[row['filter']]=len(re.findall(r'^test \S+ \.\.\. ok$',log,re.M))
 assert re.search(r'test result: ok\. \d+ passed; 0 failed; 0 ignored;',log)
assert counts['renderer_diagnostics::tests']==6 and counts['player_control_stdio::tests']==8 and counts['resource_decode_']>0
assert e['build']['exitCode']==0
negative=[]
for name,mutate in [('false-residency',lambda v:v.update(ownedResourcePayloadBytes=0)),('duplicate-payload-accounting',lambda v:v['records'].append(copy.deepcopy(v['records'][0]))),('hidden-truncation',lambda v:v.update(droppedRecords=1)),('private-handle-leak',lambda v:v['records'][0].update(pointer='0x1'))]:
 v=copy.deepcopy(c['cases'][0]['rendererSnapshots'][0]);mutate(v)
 try:sample(v)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
changes=['crates/player/src/main.rs','crates/player/src/player_control_stdio.rs','crates/player/src/player_control_stdio_tests.rs','crates/player/src/scheduling_probe.rs','crates/player/src/renderer_diagnostics.rs']
bind(__file__)
r=dict(identity='r17-player-renderer-diagnostics-record/1',status='SCOPED_NATIVE_RENDERER_RESOURCE_OBSERVATION_IMPLEMENTED',baselineVersionRejected=2,nativeJourneys=2,rendererSnapshots=4,v1RegressionJourneys=2,normalCloses=4,samples=samples,tests=counts,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},currentArtifacts={p:bind(p) for p in ['target/debug/ai-game-player.exe','target/debug/game-runtime.exe']},bindings=bindings,corruptionControls=negative,scope='Native control/2 samples actual renderer budget payload and existing static-loader counters after a real submitted frame, only on request. Bounded content/path attribution, unique static allocation counting, dynamic aggregate groups, generation/source Tick and explicit unknown/excluded costs; version1 remains unchanged.',limitations=['Ordinary Studio/MCP/GUI delivery of the new renderer request is NOT_IMPLEMENTED; their earlier control/1/decode evidence is historical for the prior Player binary.','Observation Tick is not upload Tick. Static-loader work excludes controller/animation/internal uploads. Dynamic payload is aggregate-only and not apportioned to resource/actor.','Sprite instance buffers, other UI glyph caches, transient skinning scratch, frame targets, pipelines, driver overhead and physical VRAM are not covered by the tracked resource-budget sum.','No per-resource GPU execution timing, backend CPU phase durations, complete file/field/Tick attribution, three-preset authoring, observer overhead, memory/performance or physical input/DPI qualification. Second physical audio remains deferred.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(negative))))
