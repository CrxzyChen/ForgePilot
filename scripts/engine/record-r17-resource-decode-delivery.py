import copy, hashlib, json, math, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-resource-decode-delivery'
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or expected==h,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda item:bind(*item),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for key in ['baseline','initial','current','imageInitial','image','lifecycle','legacyLifecycle','legacyCommands','compiler','guard']:
 p=ROOT/e[key]['path'];g=read(p);bind(p)
 historical=key in ['baseline','initial','imageInitial']
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if historical else g['hashes'].items())
 many(g.get('artifactHashes',{}).items())
 assert g['changedInputs']==g['skips']==[]
 assert g['status']==('FAIL' if historical else 'PASS')
 assert e[key]['exitCode']==(1 if historical else 0)
 gates[key]=g
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
assert len(gates['baseline']['cases'])==len(gates['initial']['cases'])==len(gates['current']['cases'])==12
assert len(gates['baseline']['failures'])==len(gates['initial']['failures'])==12
assert all('NATIVE_COST_SELECTION' in c['error'] for c in gates['baseline']['cases'])
assert all('!== 0' in c['error'] for c in gates['initial']['cases'])
assert [c['id'] for c in gates['baseline']['cases']]==[c['id'] for c in gates['current']['cases']]
correction='docs/testing/R17-RESOURCE-DECODE-DELIVERY-FIXTURE-CORRECTION-v1.json';fix=read(correction);bind(correction);bind(fix['originalActor'],fix['sha256'])
contract='docs/design/R17-RESOURCE-DECODE-DELIVERY-v2.json'
bind(contract,next(h for p,h in gates['baseline']['hashes'].items() if Path(p).resolve()==ROOT/contract))
# The corrected actor is explicitly not relabelled as the identical original actor.
assert bind('scripts/engine/check-r17-resource-decode-delivery.mjs')!=fix['sha256']

def validate(report):
 assert report['domain']=='resource-decode' and report['status']=='OBSERVED' and report['qualification']=='NOT_EVALUATED'
 assert len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode())<=1048576
 sample=report['sample'];p=sample['preparation']
 assert sample['session'] and sample['executionRevision'] and p['projectRevision']
 assert p['version']=='native-resource-decode-preparation/1' and p['scope']=='synchronous-compiler-preparation'
 assert p['status']=='PREPARED' and p['operation']=='open'
 assert p['unavailable']==['window-decode','background-audio-decode','gpu-residency','backend-phases']
 c,n=p['compiler'],p['player']
 assert c['format']=='native-resource-preparation-phase-cost/1' and c['maxRecords']==256 and c['maxReturnedBytes']==524288
 assert n['format']=='native-player-image-preparation-cost/1' and n['maxRecords']==128 and n['maxReturnedBytes']==262144
 assert c['complete'] and c['droppedRecords']==0
 assert n['complete'] and n['droppedInspections']==n['unreportedInspections']==n['inFlightInspections']==0
 assert len(c['records'])<=256 and len(n['records'])<=128
 for r in c['records']:
  assert r['phase'] in ['audio-pcm-decode','ui-image-inspection','sprite-image-inspection','controller-glb-corner-admission']
  assert math.isfinite(r['elapsedMs']) and r['elapsedMs']>=0 and r['succeeded'] and r['references']
 for r in n['records']:
  assert r['phase']=='model-image-decode' and r['succeeded'] and not r['panicked'] and r['errorCode'] is None
  assert r['nestingDepth']==0 and r['inputRelation']=='resource'
  assert math.isfinite(r['elapsedMs']) and r['elapsedMs']>=0
  assert r['outputPayloadBytes']==r['elementCount']*4 and r['outputPayloadBytes']==1024
  assert any(r['resource']['id']==ref['id'] and r['resource']['path']==ref['path'] and r['resource']['sha256']==ref['expectedHash'] for row in c['records'] for ref in row['references'])

rows=raw(gates['current']);assert len(rows)==12
compiler_rows=player_rows=0
for row in rows:
 assert row['status']=='PASS'
 for report in [row['decode'],row['repeated']['value'],row['warmDecode']['value']]:validate(report)
 assert row['decode']==row['repeated']['value']
 for report in [row['decode'],row['warmDecode']['value']]:
  prep=report['sample']['preparation'];compiler_rows+=len(prep['compiler']['records']);player_rows+=len(prep['player']['records'])
  assert len(prep['compiler']['records'])==(6 if row['preset']=='mixed-images' else 1)
  assert len(prep['player']['records'])==(2 if row['preset']=='mixed-images' else 0)
  for r in prep['player']['records']:
   path=Path(row['root'])/r['resource']['path'];bind(path,r['resource']['sha256']);assert path.stat().st_size==r['inputBytes']
 assert row['start']['value']['sessionId']!=row['warm']['value']['sessionId']
 assert row['invalid']['error'] and row['state']['value']['sessionId']==row['start']['value']['sessionId']
 assert row['v2Stopped']['value']['status']=='NO_SESSION'
 assert row['unavailable']['value']['status']==row['stopped']['value']['status']=='UNAVAILABLE'
 assert row['disabled']['value']['status']=='DISABLED'
 assert row['systems']['value']['status']==row['fingerprints']['value']['status']=='OBSERVED'
 assert 'decode' not in row['fingerprints']['value']['sample']['preparation']
assert (compiler_rows,player_rows)==(54,12)
wire_count=0;wire_observed=0
for path in gates['current']['artifactHashes']:
 if path.endswith('wire.jsonl'):
  replies=[json.loads(line) for line in Path(path).read_text(encoding='utf-8').splitlines()]
  assert len({r['id'] for r in replies})==len(replies)
  wire_count+=len(replies)
  for reply in replies:
   value=reply.get('result',{}).get('structuredContent',{})
   if value.get('domain')=='resource-decode' and value.get('status')=='OBSERVED':validate(value);wire_observed+=1
assert wire_observed==24
image=raw(gates['image']);assert len(image)==4 and all(r['status']=='PASS' for r in image)
strict=next(r for r in image if r['id']=='strict');assert len(strict['rejected'])==25
actual=next(r for r in image if r['id']=='actual-images')
assert actual['reads']==2 and len(actual['compiler']['records'])==len(actual['player']['records'])==1
assert len(actual['compiler']['records'][0]['references'])==2
assert actual['failedPlayer']['records'][0]['succeeded'] is False and actual['failedPlayer']['records'][0]['outputPayloadBytes'] is None
bounds=next(r for r in image if r['id']=='bounds')
assert len(bounds['report']['records'])==128 and bounds['report']['droppedInspections']==32
assert bounds['unreported']['unreportedInspections']==1 and bounds['unreported']['inFlightInspections']==0
assert len(bounds['byteReport']['records'])<128 and bounds['byteReport']['droppedInspections']>0
life=raw(gates['lifecycle']);assert len(life)==6
for row in life:
 assert row['status']=='PASS'
 if 'preset' in row:
  assert row['open']['status']=='PREPARED' and row['failed']['status']=='FAILED' and row['failed']['projectRevision'] is None
  assert row['recovered']['status']=='PREPARED' and row['restore']['operation']=='restore' and row['closedClears']
 elif row['id']=='cache':assert len(row['cold']['compiler']['records'])==1 and row['warm']['compiler']['records']==row['warm']['player']['records']==[]
assert len(gates['legacyLifecycle']['cases'])==5 and len(gates['legacyCommands']['cases'])==9 and len(gates['compiler']['cases'])==9 and len(gates['guard']['cases'])==4
assert len(gates['imageInitial']['failures'])==1 and len(gates['imageInitial']['cases'])==4
assert e['static']['exitCode']==0
prepared=read(e['prepared']['path']);bind(e['prepared']['path'])
many(prepared['sources'].items());many(prepared['copied'].items());many(prepared['hashes'].items())
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
assert bind('target/debug/ai-game-player.exe')==bind(Path(prepared['applicationRoot'])/'bin/ai-game-player.exe')
controls=[]
for name,mutate in [('wrong-scope',lambda r:r['sample']['preparation'].update(scope='all-runtime-decodes')),('hide-player-inflight',lambda r:r['sample']['preparation']['player'].update(inFlightInspections=1)),('inflate-player-budget',lambda r:r['sample']['preparation']['player'].update(maxReturnedBytes=524288)),('rename-decode-phase',lambda r:r['sample']['preparation']['compiler']['records'][0].update(phase='gpu-upload'))]:
 value=copy.deepcopy(rows[0]['decode']);mutate(value)
 try:validate(value)
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['studio/compiler/'+name+'.ts' for name in ['native-player-image-cost','native-resource-preparation-cost','native-sprite-image-inspection','native-ui-image-inspection-v2','native-ui-images-v2','native-project-loader']]+['studio/runtime-host/'+name+'.ts' for name in ['native-resource-preparation-cost','native-project-session','native-session-host']]+['studio/workspace/runtime-control-service.ts','studio/workspace/runtime-session-worker.ts','studio/server/engine-mcp-server.ts']
bind(__file__)
result=dict(identity='r17-resource-decode-delivery-record/2',status='SCOPED_ORDINARY_PREPARATION_AND_PLAYER_IMAGE_DELIVERY_IMPLEMENTED',executions=str(ep),baselineFailures=12,initialFailures=12,correctedCurrentCases=12,compilerRecords=compiler_rows,playerRecords=player_rows,wireReplies=wire_count,wireObservedDecodeReports=wire_observed,imageCases=4,malformedResponseRejections=25,lifecycleCases=6,legacyLifecycleCases=5,legacyCommandCases=9,originalCompilerCases=9,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},bindings=bindings,corruptionControls=controls,scope='Explicit native-cost-observation/2 delivers synchronous compiler preparation and existing actual Player image inspector internals through registry/source MCP/private Rust-Electron MCP. v1 behavior retained; cache hits avoid decode while ordinary restart creates a fresh worker and legitimately repeats preparation.',limitations=['Window decoder selection, background audio ownership, GPU residency and backend phases remain unavailable; stdin preparation is not live playback coverage.','Compiler audio PCM, image roundtrip, GLB corner admission and Player image internal phases remain distinct. No extra Rust audio or full GLB decode is run to inflate coverage.','Original baseline actor remains FAIL 0/12; initial implementation reached actual reports but original actor still failed 0/12 on incorrect zero-work restart assumption. Explicit correction preserves both and separately proves same-cache reuse. Corrected actor is not the identical original baseline actor.','First new bound test expected 128 medium-metadata rows but the byte budget correctly stopped at 120. The original 3/4 result is preserved; short metadata now isolates the count limit and a separate large metadata case proves byte-first admission.','No GUI/device, observer overhead, whole-memory or performance qualification. Private test delivery does not install or replace the active client.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),wireReplies=wire_count)))
