import copy,hashlib,json,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v3';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','packaged','workbench','guiControls','client','oldClient','v2Commands','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',{}).items())
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 assert g['changedInputs']==g['skips']==[];gates[name]=g
 if name!='baseline':assert g['status']=='PASS' and g['failures']==[] and all(c['status']=='PASS' for c in g['cases'])
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
old=gates['baseline'];assert old['status']=='FAIL' and len(old['cases'])==len(old['failures'])==4
for row in raw(old):
 assert row['status']=='FAIL' and len(row['requests'])==3 and row['start']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
 assert row['initial']['value']['state']=='IDLE' and 'sessionId' not in row['start'].get('value',{})
for relative in ['scripts/engine/check-r17-player-diagnostic-commands-v3.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v3.json']:
 bind(relative,next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==ROOT/relative))
assert [c['id'] for c in old['cases']]==[c['id'] for c in gates['current']['cases']]

def renderer(report,started,root):
 assert report['version']=='native-player-diagnostic-session/3' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='post-submission-renderer-resource-budget' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert sample['protocol']=='native-player-control/2' and sample['owner']==started['playerOwner'] and sample['status']=='RENDERER_OBSERVED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-renderer-resources/1' and data['frame']>=1 and data['deviceGeneration']>=1 and data['qualification']=='NOT_EVALUATED'
 assert data['maxRecords']==256 and data['maxReturnedBytes']==524288 and len(data['records'])<=256
 assert data['ownedResourcePayloadBytes']>0 and data['staticAssetPayloadBytes']+sum(data['dynamicPayloadBytes'].values())==data['ownedResourcePayloadBytes']
 assert sum(r['payloadBytes'] for r in data['records'])==data['staticAssetPayloadBytes'] and data['complete'] and data['droppedRecords']==0
 assert data['unattributedRecords']==sum(not r['sources'] for r in data['records'])
 assert set(data['unaccountedCategories'])=={'sprite-instance-buffers','other-ui-glyph-caches','transient-skinning-scratch','frame-targets','pipelines','driver-overhead'}
 assert len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288
 assert data['sourceTick'] is None or data['sourceTick']<=data['tick']
 for record in data['records']:
  for source in record['sources']:bind(root/source['path'],source['sha256'])
 if data['dynamicPayloadBytes']['controller']:
  assert any(r['payloadBytes']==0 and r['sources'] for r in data['records'])
 else:assert data['unattributedRecords']==31

def validate(report,started):
 assert report['version']=='native-player-diagnostic-session/3' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='launch-project-and-player-lifetime' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert set(sample)=={'protocol','requestId','owner','status','qualification','data','error'}
 assert sample['owner']==started['playerOwner'] and sample['protocol']=='native-player-control/2' and sample['status']=='OBSERVED' and sample['qualification']=='NOT_EVALUATED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['records'] and len(data['records'])+data['inFlightRecords']<=256 and data['complete']==(data['inFlightRecords']==0 and data['droppedRecords']==0)
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288 and len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 for record in data['records']:
  assert record['resource']['id']=='content:sha256/'+record['resource']['sha256'] and record['elapsedMs']>=0
  assert record['succeeded'] and record['errorCode'] is None and not record['panicked']
def stopped(value,started):
 assert value['sessionId']==started['sessionId'] and value['playerOwner']==started['playerOwner'] and value['version']=='native-player-diagnostic-session/3'
 assert value['state']=='CLOSED' and value['forced'] is False and value['graceful'] is True and value['exitCode']==0 and value['errorCode'] is None and not value['disposalFallback']
 witness=value['closeWitness'];assert set(witness)=={'teardownComplete','tick','workerReleased','audioReleased','rendererReleased','windowReleased'}
 assert type(witness['tick']) is int and witness['tick']>=0 and all(v is True for k,v in witness.items() if k!='tick')
owners=set();sessions=set();requests=0;wire_count=0;rows=[];inventories=0;stale=0
for name,total in [('current',4),('packaged',2)]:
 g=gates[name];assert len(g['cases'])==total
 for row in raw(g):
  rows.append(row);assert row['status']=='PASS';requests+=len(row['requests'])
  assert row['initial']['value']['state']=='IDLE' and row['invalid']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
  for sk,rk,ck in [('start','read','stop'),('restart','newRead','finalStop')]:
   start=row[sk]['value'];assert start['state']=='RUNNING' and start['diagnosticState']=='attached' and not start['forced'] and not start['graceful'] and start['closeWitness'] is None and start['errorCode'] is None
   assert start['sessionId'].startswith('player:') and start['playerOwner'].startswith('session:') and re.fullmatch('[a-f0-9]{64}',start['projectRevision'])
   assert 0<start['copiedFiles']<=4096 and 0<start['copiedBytes']<=512*1024*1024
   owners.add(start['playerOwner']);sessions.add(start['sessionId']);validate(row[rk]['value'],start);stopped(row[ck]['value'],start)
   for record in row[rk]['value']['sample']['data']['records']:
    p=Path(row['root'])/record['resource']['path'];bind(p,record['resource']['sha256']);assert p.stat().st_size==record['inputBytes']
  renderer(row['renderer']['value'],row['start']['value'],Path(row['root']))
  assert row['staleRenderer']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
  discovery=row['discovery']['value'];assert discovery['sessionId']==row['start']['value']['sessionId'] and discovery['playerOwner']==row['start']['value']['playerOwner'] and discovery['source']=='attach-snapshot'
  if discovery['audio'] is not None:
   inventories+=1;first=row['audio']['value'];assert first['source']=='request-reply' and first['audio']['hostSession']==discovery['audio']['hostSession']
   if 'audioRetry' in row:
    stale+=1;assert first['audio']['error']['code']=='NATIVE_AUDIO_INVENTORY_STALE'
   final=row.get('audioRetry',row['audio'])['value']['audio'];assert final['error'] is None and final['devices'] and final['protocol']=='native-audio-device/1'
  assert row['badAudio']['error']['code']=='PLAYER_CONTROL_PROTOCOL' and row['staleAudio']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
  assert row['busy']['error']['code']=='PLAYER_DIAGNOSTIC_BUSY' and row['stale']['error']['code']==row['oldStop']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and row['closedRead']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_CLOSED'
  if row['entry']!='human-service':
   wire=[json.loads(l) for l in (Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl').read_text().splitlines()];assert len(wire)==len(row['requests']);wire_count+=len(wire)
   for reply,call in zip(wire,row['requests']):
    assert reply['result']['structuredContent']==call.get('error',call.get('value')) and bool(reply['result'].get('isError'))==('error' in call)
    assert len(json.dumps(reply,separators=(',',':'),ensure_ascii=False).encode())+1<=3*1048576+8192
assert len(rows)==6 and len(owners)==len(sessions)==12 and inventories==3
def journey(row):
 assert row['status']=='PASS' and row['sourceUnchanged'] and row['projectCloseRetired']
 assert row['before']['runtime']==row['afterNavigation']['runtime']==row['afterDiagnostic']['runtime']
 assert row['before']['runtime']['status']=='stopped' and row['before']['runtime']['tick']==0
 assert row['started']['version']=='native-player-diagnostic-session/3'
 assert row['opened']['title'] in row['rendererPaths']
 assert all(s in row['rendererText'] for s in ['资源载荷','不是物理显存','观察 Tick 不等于上传 Tick','动态资源分组合计','未计量'])
 # This journey opens a renderer source; CPU decode rows are a different set.
 assert any(row['opened'][k] for k in ['resourceEditor','modelEditor','sourceEditor'])
 assert row['playerBeforeResource']==row['started']['sessionId']
 s=row['stopped'];assert s['state']=='CLOSED' and s['graceful'] and not s['forced'] and s['exitCode']==0
 assert all(s['closeWitness'][k] is True for k in ['teardownComplete','audioReleased','workerReleased','rendererReleased','windowReleased'])
 assert row['disposeStarted']['sessionId']!=row['started']['sessionId']
 assert row['ownedProcess']['ParentProcessId']==row['mainPid']
 assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
 assert row['afterReopen']['runtime']['status']=='stopped'
 assert row['geometry']['scroll']<=row['geometry']['client']+1
 assert row['applicationExit']['code']==0 and not row['applicationExit'].get('cleanupTimedOut')
 assert row['cleanup']==[]

wb=raw(gates['workbench']);assert len(wb)==2
for row in wb:journey(row)
assert sorted(r['audio'] for r in wb)==['inventory','unavailable']
assert '不代表资源总成本为 0' in next(r for r in wb if r['id']=='controller-full-models')['rendererText']
fixture=read('artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json')
for row in wb:
 f=next(f for f in fixture['cases'] if f['id']==row['id']);root=Path(f['root'])
 for p in root.rglob('*'):
  if p.is_file() and '.aigame' not in p.relative_to(root).parts:bind(Path(row['root'])/p.relative_to(root),fixture['hashes'][str(p)])
gui=raw(gates['guiControls']);assert gui['status']=='PASS' and len(gui['cases'])==11 and all(c['status']=='PASS' for c in gui['cases'])
expected=['duplicate-start-preparation-cancel-late-start','project-switch-late-read-and-tab-does-not-stop-host','failed-close-retained-and-explicit-force-confirmation','old-version-never-labeled-normal-close','late-status-cannot-overwrite-new-start','audio-error-retained-and-explicit-revision-retry','version2-renderer-unavailable','manual-renderer-read-and-unknown-costs-visible','late-renderer-discarded-and-zero-static-not-total-cost','minimum-260px-panel-and-keyboard-focus','renderer-260px-at-150-content-zoom']
assert [c['id'] for c in gui['cases']]==expected
for c in gui['cases'][-2:]:assert c['geometry']['width']==260 and c['geometry']['scroll']<=c['geometry']['client']+1
assert gui['cases'][-2]['geometry']['focusVisible']
assert len([p for p in gates['guiControls']['artifactHashes'] if p.endswith('.png')])==3
client=gates['client'];assert len(client['cases'])==5 and client['cases'][0]['details']['negativeControls']==27 and client['cases'][0]['details']['nativeSnapshots']==4
assert client['cases'][1]['details']['automaticRetries']==0 and client['cases'][3]['details']['legacyWrites']==0 and client['cases'][4]['details']['lateReplyDiscarded']
assert len(gates['oldClient']['cases'])==6 and len(gates['v2Commands']['cases'])==4 and len(gates['guard']['cases'])==4
for row in raw(gates['v2Commands']):
 for k in ['stop','finalStop']:
  v=row[k]['value'];assert v['version']=='native-player-diagnostic-session/2' and v['graceful'] and not v['forced'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
for name in ['prepared','workbenchPrepared']:
 prepared=read(e[name]['path']);bind(e[name]['path']);assert e[name]['exitCode']==0 and prepared['installed'] is False and prepared['activeClientReplaced'] is False
 for field in ['sources','copied','hashes']:many(prepared[field].items())
assert all(v['exitCode']==0 for v in e['static'].values())
for row in e['historicalNotes']:
 if 'path' in row:bind(row['path'])
for path in e['visualReview']['screenshots']:bind(path)
native=read(e['priorNativeReceipt']);bind(e['priorNativeReceipt'])
for field in ['productChanges','currentArtifacts']:many(native[field].items())
controls=[]
for name,mutate,check,base in [
 ('wrong-resource-total',lambda v:v['sample']['data'].update(ownedResourcePayloadBytes=0),lambda v:renderer(v,rows[0]['start']['value'],Path(rows[0]['root'])),rows[0]['renderer']['value']),
 ('missing-unaccounted-categories',lambda v:v['sample']['data'].update(unaccountedCategories=[]),lambda v:renderer(v,rows[0]['start']['value'],Path(rows[0]['root'])),rows[0]['renderer']['value']),
 ('forced-normal-stop',lambda v:v['stopped'].update(forced=True),journey,wb[0]),
 ('project-child-not-retired',lambda v:v.update(projectCloseRetired=False),journey,wb[0])]:
 v=copy.deepcopy(base);mutate(v)
 try:check(v)
 except (AssertionError,TypeError):controls.append(name)
 else:raise AssertionError(name)
changes=['studio/contracts/native-player-renderer.ts','studio/contracts/native-player-control.ts','studio/runtime-host/adapters/native-player-control-client.ts','studio/workspace/player-diagnostic-service.ts','studio/commands/player-diagnostic-commands.ts','studio/server/mcp-wire-admission.ts','studio/server/engine-mcp-server.ts','studio/electron/renderer/PlayerDiagnosticPanel.tsx','studio/electron/renderer/PlayerRendererResources.tsx','studio/electron/renderer/player-diagnostic-panel.css']
bind(__file__)
result=dict(identity='r17-player-diagnostic-commands-record/3',status='SCOPED_RENDERER_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED',executions=str(ep),baselineVersionFailures=4,humanSourceCases=4,packagedCases=2,ownedPlayerStarts=12,observedReplies=12,rendererReplies=6,gracefulStops=12,commandRequests=requests,mcpWireReplies=wire_count,audioInventorySuccesses=inventories,explicitAudioRevisionRetries=stale,fullWorkbenchJourneys=2,workbenchPlayerStarts=4,workbenchNormalExitWitnesses=2,workbenchProjectCloseOwnedRetirements=2,controlledGuiCases=11,controlledProtocolCases=5,protocolNegativeControls=27,originalControlHostCases=6,originalV2CommandCases=4,originalV2OwnedStartsAndStops=8,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},currentArtifacts=native['currentArtifacts'],bindings=bindings,corruptionControls=controls,screenshots=e['visualReview']['screenshots'],scope='Explicit session/3 selects native control/2 and exposes bounded manual renderer resource reads through the human registry, source and isolated packaged MCP, and actual full Workbench. Ownership/version/request/schema/accounting validation, source-document actions, late-reply rejection and scoped latest-only UI are verified. Session/2 and control/1 regressions remain explicit.',limitations=['Renderer payload is the existing resource-budget accounting, not physical VRAM, GPU execution duration or upload Tick; dynamic ownership groups are not per-resource attribution. Excluded categories and unknown source records remain visible.','Two real full-Workbench fixture journeys are diagnostic navigation, resource-document and lifetime checks, not three-preset complete authoring acceptance. Project-close retirement observes exact owned process and scratch disappearance; only explicit normal stop has a separately captured release witness and exit0.','Eleven controlled GUI cases include fake IPC and immutable native snapshots; content zoom and CDP screenshots do not establish physical DPI or extra real Player journeys.','Audio covers inventory, not physical signal quality or the deferred second output. Observer overhead, whole-memory and performance qualification remain open.','Private builds stayed under artifacts; active installed client unchanged. Historical failures retained; formal original cases and 33/48 progress unchanged.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),requests=requests,wireReplies=wire_count)))
