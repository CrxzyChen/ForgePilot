import copy,hashlib,json,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v6';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','packaged','workbench','guiControls','client','oldClient','rendererClient','v5Commands','guard']:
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
for relative in ['scripts/engine/check-r17-player-diagnostic-commands-v6.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v6.json']:
 bind(relative,next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==ROOT/relative))
assert [c['id'] for c in old['cases']]==[c['id'] for c in gates['current']['cases']]

def renderer(report,started,root):
 assert report['version']=='native-player-diagnostic-session/6' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='post-submission-renderer-resource-budget' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert sample['protocol']=='native-player-control/5' and sample['owner']==started['playerOwner'] and sample['status']=='RENDERER_OBSERVED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-renderer-resources/2' and data['frame']>=1 and data['deviceGeneration']>=1 and data['qualification']=='NOT_EVALUATED'
 assert data['maxRecords']==256 and data['maxReturnedBytes']==524288 and len(data['records'])<=256
 assert data['ownedResourcePayloadBytes']>0 and data['staticAssetPayloadBytes']+sum(data['dynamicPayloadBytes'].values())==data['ownedResourcePayloadBytes']
 assert sum(r['payloadBytes'] for r in data['records'])==data['staticAssetPayloadBytes'] and data['complete'] and data['droppedRecords']==0
 assert data['unattributedRecords']==sum(not r['sources'] for r in data['records'])
 work=data['spriteWork'];a=work['bufferAllocations'];r=work['bufferReleases'];u=work['outputUploads'];b=work['outputBytes'];assert all(type(v)is int and 0<=v<=9007199254740991 for v in work.values())
 assert a%2==r%2==0 and r<=a and u>=a and data['dynamicPayloadBytes']['spriteInstances']==(a-r)*40
 assert 16*(u-a)<=b-40*a<=64*(u-a) and (b-40*a-16*(u-a))%48==0
 assert set(data['unaccountedCategories'])=={'other-ui-glyph-caches','transient-skinning-scratch','frame-targets','pipelines','driver-overhead'}
 assert len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288
 assert data['sourceTick'] is None or data['sourceTick']<=data['tick']
 for record in data['records']:
  for source in record['sources']:bind(root/source['path'],source['sha256'])
 if data['dynamicPayloadBytes']['controller']:
  assert any(r['payloadBytes']==0 and r['sources'] for r in data['records'])
 else:assert data['unattributedRecords']==31

def gpu(report,started):
 assert report['version']=='native-player-diagnostic-session/6' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='main-and-optional-shadow-render-pass-gpu-time' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert sample['protocol']=='native-player-control/5' and sample['owner']==started['playerOwner'] and sample['status']=='GPU_OBSERVED' and sample['error'] is None
 v=sample['data'];assert set(v)=={'format','tick','frame','deviceGeneration','backend','sourceTick','sourceSession','sourceGeneration','rawStart','rawEnd','mainRenderPassMs','timestampPeriodNs','presentSubmitted','scope','qualification','shadowRenderPass'}
 assert v['format']=='native-player-gpu-observation/2' and v['qualification']=='NOT_EVALUATED' and v['presentSubmitted'] is True and v['frame']>0 and v['deviceGeneration']>=1
 assert isinstance(v['rawStart'],str) and isinstance(v['rawEnd'],str) and 0<=int(v['rawStart'])<=int(v['rawEnd'])<2**64
 assert v['timestampPeriodNs']>0 and v['mainRenderPassMs']>=0 and v['mainRenderPassMs']==(int(v['rawEnd'])-int(v['rawStart']))*v['timestampPeriodNs']/1000000
 assert 'excludes uploads' in v['scope'] and v['sourceTick']<=v['tick'] and v['sourceSession'].startswith('session:')
 shadow=v['shadowRenderPass'];assert set(shadow)=={'status','rawStart','rawEnd','durationMs'}
 if shadow['status']=='MEASURED':
  assert isinstance(shadow['rawStart'],str) and isinstance(shadow['rawEnd'],str) and 0<=int(shadow['rawStart'])<=int(shadow['rawEnd'])<=int(v['rawStart'])
  assert shadow['durationMs']==(int(shadow['rawEnd'])-int(shadow['rawStart']))*v['timestampPeriodNs']/1000000
 else:assert shadow==dict(status='NOT_EXECUTED',rawStart=None,rawEnd=None,durationMs=None)
 assert len(json.dumps(v,separators=(',',':')).encode())<=16384 and len(json.dumps(report,separators=(',',':')).encode())<=1048576

def validate(report,started):
 assert report['version']=='native-player-diagnostic-session/6' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='launch-project-and-player-lifetime' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert set(sample)=={'protocol','requestId','owner','status','qualification','data','error'}
 assert sample['owner']==started['playerOwner'] and sample['protocol']=='native-player-control/5' and sample['status']=='OBSERVED' and sample['qualification']=='NOT_EVALUATED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['records'] and len(data['records'])+data['inFlightRecords']<=256 and data['complete']==(data['inFlightRecords']==0 and data['droppedRecords']==0)
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288 and len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 for record in data['records']:
  assert record['resource']['id']=='content:sha256/'+record['resource']['sha256'] and record['elapsedMs']>=0
  assert record['succeeded'] and record['errorCode'] is None and not record['panicked']
def stopped(value,started):
 assert value['sessionId']==started['sessionId'] and value['playerOwner']==started['playerOwner'] and value['version']=='native-player-diagnostic-session/6'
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
  gpu(row['gpu']['value'],row['start']['value'])
  assert row['staleGpu']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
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
 assert row['started']['version']=='native-player-diagnostic-session/6'
 assert '精灵实例驻留' in row['rendererText'] and '本设备代际累计' in row['rendererText'] and 'Sprite 实例缓冲' not in row['rendererText']
 assert all(s in row['gpuText'] for s in ['主渲染 Pass','不是整帧耗时','原始 GPU 时间戳','设备代际'])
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
gui=raw(gates['guiControls']);assert gui['status']=='PASS' and len(gui['cases'])==21 and all(c['status']=='PASS' for c in gui['cases'])
expected=['duplicate-start-preparation-cancel-late-start','project-switch-late-read-and-tab-does-not-stop-host','failed-close-retained-and-explicit-force-confirmation','old-version-never-labeled-normal-close','late-status-cannot-overwrite-new-start','audio-error-retained-and-explicit-revision-retry','version2-renderer-unavailable','manual-renderer-read-and-unknown-costs-visible','late-renderer-discarded-and-zero-static-not-total-cost','version3-gpu-unavailable-with-renderer-still-available','manual-gpu-read-with-explicit-exclusions','absent-shadow-is-not-zero','measured-shadow-and-original-u64-visible','late-gpu-reply-discarded-on-owner-change','gpu-unavailable-shown-without-automatic-retry','project-switch-discards-late-gpu','closed-gpu-snapshot-labeled-historical','sprite-payload-and-cumulative-work-explicit','minimum-260px-panel-and-keyboard-focus','renderer-260px-at-150-content-zoom','gpu-raw-integers-at-260px-150-content-zoom']
assert [c['id'] for c in gui['cases']]==expected
for c in gui['cases'][-3:-1]:assert c['geometry']['width']==260 and c['geometry']['scroll']<=c['geometry']['client']+1
assert gui['cases'][-3]['geometry']['focusVisible']
assert gui['cases'][-1]['geometry']['scroll']<=gui['cases'][-1]['geometry']['client']+1
assert len([p for p in gates['guiControls']['artifactHashes'] if p.endswith('.png')])==4
client=gates['client'];assert len(client['cases'])==6 and client['cases'][0]['details']['negativeControls']==28 and client['cases'][0]['details']['nativeSnapshots']==4 and client['cases'][0]['details']['integerDeltaAboveSafeNumber']
assert client['cases'][1]['details']['automaticRetries']==0 and client['cases'][1]['details']['unsupportedPreserved'] and client['cases'][1]['details']['timeoutPreserved'] and client['cases'][3]['details']['legacyWrites']==0 and client['cases'][4]['details']['lateReplyDiscarded']
assert len(gates['oldClient']['cases'])==6 and len(gates['rendererClient']['cases'])==5 and len(gates['v5Commands']['cases'])==4 and len(gates['guard']['cases'])==4
for row in raw(gates['v5Commands']):
 for k in ['stop','finalStop']:
  v=row[k]['value'];assert v['version']=='native-player-diagnostic-session/5' and v['graceful'] and not v['forced'] and v['exitCode']==0 and v['closeWitness']['teardownComplete']
 assert row['renderer']['value']['sample']['status']=='RENDERER_OBSERVED'
for name in ['prepared','workbenchPrepared']:
 prepared=read(e[name]['path']);bind(e[name]['path']);assert e[name]['exitCode']==0 and prepared['installed'] is False and prepared['activeClientReplaced'] is False
 for field in ['sources','copied','hashes']:many(prepared[field].items())
assert all(v['exitCode']==0 for v in e['static'].values())
for item in e['static'].values():
 if 'path' in item:
  bind(item['path']);static=read(item['path']);assert static['exitCode']==0
  bind(Path(item['path']).parent/'typecheck.log');bind(Path(item['path']).parent/'tsconfig.json')
for row in e['historicalNotes']:
 if 'path' in row:
  bind(row['path'])
  if row.get('gateFailure'):
   path=ROOT/row['path'];failed=read(path);assert failed['status']=='FAIL'
   many((path.parent/failed['sourceSnapshots'][f],h) for f,h in failed['hashes'].items());many(failed['artifactHashes'].items())
for path in e['visualReview']['screenshots']:bind(path)
native=read(e['nativeChecks']);bind(e['nativeChecks']);assert native['changedInputs']==[]
many(native['hashes'].items());native_artifacts={native['binary']['path']:native['binary']['sha256']};many(native_artifacts.items())
for row,expected in zip(native['commands'],[11,6,None]):
 assert row['exitCode']==0;bind(row['log'],row['sha256'])
 if expected is not None:assert f"test result: ok. {expected} passed; 0 failed; 0 ignored;" in (ROOT/row['log']).read_text()
assert len(native['commands'])==3
native_current=read(e['nativeCurrent']);bind(e['nativeCurrent']);assert native_current['status']=='PASS' and len(native_current['cases'])==2
many(native_current['hashes'].items());many(native_current['artifacts'].items())
for row in native_current['cases']:
 assert row['status']=='PASS' and row['exitCode']==0 and row['readerErrors']==[] and row['close']['data']['teardownComplete']
 assert len(row['rendererSnapshots'])==2
 for sample in row['rendererSnapshots']:
  w=sample['spriteWork'];assert sample['dynamicPayloadBytes']['spriteInstances']==(w['bufferAllocations']-w['bufferReleases'])*40
  assert sample['ownedResourcePayloadBytes']==sample['staticAssetPayloadBytes']+sum(sample['dynamicPayloadBytes'].values())
 # GUI-only neutral fixture has live sprite buffers; 3D fixture has no sprite draws.
 assert (row['rendererSnapshots'][0]['dynamicPayloadBytes']['spriteInstances']>0)==(row['id']=='ui-sprite-audio')
nb=read(e['nativeBaseline']);bind(e['nativeBaseline']);assert nb['status']=='FAIL' and len(nb['cases'])==2
many(((ROOT/e['nativeBaseline']).parent/nb['sourceSnapshots'][path],h) for path,h in nb['hashes'].items());many(nb['artifacts'].items())
# The corrected baseline used the previously built binary. Its captured working
# source was already under construction and is not a compiled-source claim.
prior=read(e['baselineBinaryOrigin']);bind(e['baselineBinaryOrigin'])
old_binary=next(h for p,h in prior['hashes'].items() if (ROOT/p).resolve()==ROOT/'target/debug/ai-game-player.exe')
assert nb['hashes'][str(ROOT/'target/debug/ai-game-player.exe')]==old_binary
for row in nb['cases']:
 assert row['status']=='FAIL' and row['exitCode']==1 and row['requests']==[]
 assert '--profile-frames' not in row['args'] and '--smoke' in row['args']
 assert ((ROOT/e['nativeBaseline']).parent/row['id']/'stderr.jsonl').read_text().strip()=='[player] PLAYER_CONTROL_SELECTION'
sprite=read(e['spriteHost']);bind(e['spriteHost']);assert sprite['status']=='PASS' and len(sprite['cases'])==4 and sprite['failures']==sprite['skips']==sprite['changedInputs']==[]
many(sprite['hashes'].items());assert len(sprite['cases'][1]['details']['negativeCases'])==22
before=read(BASE/'before/manifest.json');bind(BASE/'before/manifest.json')
for row in before:bind(row['snapshot'],row['sha256'])
assert (ROOT/'crates/player/src/player_control_stdio_tests.rs').read_text().startswith((ROOT/next(r['snapshot'] for r in before if r['path']=='crates/player/src/player_control_stdio_tests.rs')).read_text())
for path in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json']:bind(path,next(r['sha256'] for r in before if r['path']==path))
controls=[]
for name,mutate,check,base in [
 ('gpu-duration-not-from-raw',lambda v:v['sample']['data'].update(mainRenderPassMs=v['sample']['data']['mainRenderPassMs']+1),lambda v:gpu(v,rows[0]['start']['value']),rows[0]['gpu']['value']),
 ('shadow-duration-not-from-raw',lambda v:v['sample']['data']['shadowRenderPass'].update(durationMs=v['sample']['data']['shadowRenderPass']['durationMs']+1),lambda v:gpu(v,next(r['start']['value'] for r in rows if r['gpu']['value']['sample']['data']['shadowRenderPass']['status']=='MEASURED')),next(r['gpu']['value'] for r in rows if r['gpu']['value']['sample']['data']['shadowRenderPass']['status']=='MEASURED')),
 ('absent-shadow-cannot-claim-zero',lambda v:v['sample']['data']['shadowRenderPass'].update(durationMs=0),lambda v:gpu(v,next(r['start']['value'] for r in rows if r['gpu']['value']['sample']['data']['shadowRenderPass']['status']=='NOT_EXECUTED')),next(r['gpu']['value'] for r in rows if r['gpu']['value']['sample']['data']['shadowRenderPass']['status']=='NOT_EXECUTED')),
 ('unpresented-gpu-success',lambda v:v['sample']['data'].update(presentSubmitted=False),lambda v:gpu(v,rows[0]['start']['value']),rows[0]['gpu']['value']),
 ('forced-normal-stop',lambda v:v['stopped'].update(forced=True),journey,wb[0]),
 ('project-child-not-retired',lambda v:v.update(projectCloseRetired=False),journey,wb[0])]:
 v=copy.deepcopy(base);mutate(v)
 try:check(v)
 except (AssertionError,TypeError):controls.append(name)
 else:raise AssertionError(name)
changes=['crates/player/src/main.rs','crates/player/src/player_control_stdio.rs','crates/player/src/renderer_diagnostics.rs','studio/electron/renderer/PlayerRendererResources.tsx','studio/contracts/native-player-renderer.ts','studio/contracts/native-player-control.ts','studio/runtime-host/adapters/native-player-control-client.ts','studio/workspace/player-diagnostic-service.ts','studio/server/engine-mcp-server.ts','studio/electron/renderer/PlayerDiagnosticPanel.tsx']
assert client['cases'][-1]['details']['negativeControls']==19 and client['cases'][-1]['details']['integerShadowDeltaAboveSafeNumber']
bind(__file__)
result=dict(identity='r17-player-diagnostic-commands-record/6',status='SCOPED_SPRITE_RESOURCE_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED',executions=str(ep),baselineVersionFailures=4,nativeBaselineVersionFailures=2,humanSourceCases=4,packagedCases=2,ownedPlayerStarts=12,rendererReplies=6,gpuReplies=6,gracefulStops=12,commandRequests=requests,mcpWireReplies=wire_count,fullWorkbenchJourneys=2,workbenchPlayerStarts=4,controlledGuiCases=21,spriteSchemaCases=4,spriteSchemaNegativeControls=22,originalControlHostCases=6,originalRendererHostCases=5,originalGpuHostCases=6,originalV5CommandCases=4,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},currentArtifacts=native_artifacts,bindings=bindings,corruptionControls=controls,screenshots=e['visualReview']['screenshots'],scope='Explicit session/6 selects control/5 and resources/2. Sprite instance/affine resident payload and cumulative per-device allocation, retirement and upload counters delivered through actual human/source/isolated MCP and full Workbench. Old versions retain their schemas; GPU main/shadow version2 retained.',limitations=['Per-resource file/field/upload-Tick attribution, other unobserved categories, physical VRAM and complete GPU/backend timing remain unqualified.','Controlled GUI uses fake IPC; actual independent Workbench and native windows are separately verified. Narrow/150% content zoom is not physical DPI qualification.','Corrected native rejection baseline binds the prior sprite-repair binary; captured partially edited source was not built and is not source-to-binary qualification. The first conflicting --profile-frames probe is preserved but not adopted as version-only baseline.','First Workbench screenshots did not show the new resource section; original functional passes preserved and v2 capture scrolls that section into view.','Observer overhead, memory/performance and second physical audio endpoint remain incomplete or deferred. No installation or active-client replacement.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),requests=requests,wireReplies=wire_count)))
