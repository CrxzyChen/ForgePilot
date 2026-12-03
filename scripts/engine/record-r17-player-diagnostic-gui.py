import copy,hashlib,json,tempfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-gui';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
e=read(BASE/'executions.json');bind(BASE/'executions.json');gates={}
for name in ['baseline','current','controls','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][f],h) for f,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());assert g['skips']==g['changedInputs']==[]
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 if name!='baseline':assert g['status']=='PASS' and g['failures']==[]
 gates[name]=g
old=gates['baseline'];assert old['status']=='FAIL' and len(old['cases'])==1 and 'Could not resolve "./studio/electron/renderer/PlayerDiagnosticPanel.tsx"' in old['cases'][0]['error']
contract='docs/design/R17-PLAYER-DIAGNOSTIC-GUI-v1.json';bind(contract,old['hashes'][contract]);assert old['cases'][0]['id']==gates['current']['cases'][0]['id']
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
real=raw(gates['current']);assert real['status']=='PASS' and len(real['cases'])==2 and real['errors']==[] and real['bridgeRejections']==3 and len(real['calls'])==12
def stopped(v):
 assert v['version']=='native-player-diagnostic-session/2' and v['state']=='CLOSED' and v['graceful'] is True and v['forced'] is False and v['exitCode']==0
 assert v['closeWitness']['teardownComplete'] is True and all(v['closeWitness'][k] is True for k in ['audioReleased','workerReleased','rendererReleased','windowReleased'])
owners=set();sessions=set();layouts=[]
for row in real['cases']:
 stopped(row['status']);owners.add(row['status']['playerOwner']);sessions.add(row['status']['sessionId'])
 assert [r['zoom'] for r in row['layouts']]==[1,1.5]
 for l in row['layouts']:
  assert l['right']<=l['width']+1 and l['scroll']<=l['client']+1 and l['buttonFont']=='10px' and l['border']=='solid' and l['background']=='rgb(13, 17, 24)' and l['focused'] and 0<l['rows']<=256
  assert '本次快照完整' in l['text'] and '不代表整帧性能' in l['text'];layouts.append({k:l[k] for k in ['zoom','width','right','scroll','client','background','buttonFont','rows']})
 calls=[c for c in real['calls'] if c['root']==row['root']];assert calls[0]['command']=='player.diagnostics.status' and calls[0]['value']['state']=='IDLE'
 assert calls[1]['command']=='player.diagnostics.start' and calls[1]['input']['version']=='native-player-diagnostic-session/2'
 assert calls[2]['command']=='player.diagnostics.read' and calls[2]['input']['sessionId']==row['status']['sessionId']
 sample=calls[2]['value']['sample'];assert sample['owner']==row['status']['playerOwner'] and sample['status']=='OBSERVED' and sample['qualification']=='NOT_EVALUATED'
 for record in sample['data']['records']:
  bind(Path(row['root'])/record['resource']['path'],record['resource']['sha256']);assert record['succeeded'] and record['errorCode'] is None
 assert calls[-1]['command']=='player.diagnostics.stop';stopped(calls[-1]['value'])
assert len(owners)==len(sessions)==2
audio=[c['value']['audio'] for c in real['calls'] if c['command']=='player.diagnostics.audio'];assert len(audio)==4 and audio[-1] is None
assert audio[1]['error']['code']=='NATIVE_AUDIO_INVENTORY_STALE' and audio[2]['error'] is None and audio[2]['devices']
controlled=raw(gates['controls']);assert controlled['status']=='PASS' and len(controlled['cases'])==7 and all(c['status']=='PASS' for c in controlled['cases']) and all(c['controlled'] for c in controlled['calls'])
geom=controlled['cases'][-1]['geometry'];assert geom['width']==260 and geom['scroll']<=geom['client']+1 and geom['focusVisible'] and geom['outline']=='rgb(73, 205, 221)'
assert any(c['input'].get('mode')=='force' for c in controlled['calls'])
build=read(e['build']['path']);bind(e['build']['path']);assert build['status']=='PASS_BUILD_ONLY' and build['installed'] is False
many(build['hashes'].items());many(build['artifacts'].items())
assert any(p.replace('\\','/').endswith('/main/main.js') for p in build['artifacts']) and any('/renderer/' in p.replace('\\','/') and p.endswith('.js') for p in build['artifacts'])
for key in ['build','typecheck','lint','uiContract']:assert e[key]['exitCode']==0
assert len(gates['guard']['cases'])==4
# Harness failures remain preserved, with source/binary snapshots; they are not product PASS evidence.
correction=read(e['actorCorrection']);bind(e['actorCorrection']);bind(correction['original']);bind(BASE/'main-before-ready-correction.mjs')
for p in [correction['failure'],correction['secondFailure'],correction['thirdFailure'],*e['focusCorrection']['failures']]:
 g=read(p);bind(p);assert g['status']=='FAIL' and g['failures']
 many(((ROOT/p).parent/g['sourceSnapshots'][f],h) for f,h in g['hashes'].items());many(g['artifactHashes'].items())
prior=read(e['priorHostReceipt']);bind(e['priorHostReceipt'])
for field in ['productChanges','currentArtifacts']:many(prior[field].items())
changes=['studio/electron/player-diagnostic-bridge.ts','studio/electron/renderer/PlayerDiagnosticPanel.tsx','studio/electron/renderer/player-diagnostic-panel.css','studio/electron/renderer/Workbench.tsx','studio/electron/main.ts','studio/electron/preload.ts','studio/electron/contracts.ts']
workbench=(ROOT/changes[3]).read_text(encoding='utf-8');assert '<PlayerDiagnosticPanel key={workspace.root} projectRoot={workspace.root}' in workbench and 'void openFile(file)' in workbench
negative=[]
for name,mutate in [('forced-normal-exit',lambda v:v.update(forced=True)),('nonzero-exit',lambda v:v.update(exitCode=1)),('missing-release',lambda v:v['closeWitness'].update(audioReleased=False))]:
 value=copy.deepcopy(real['cases'][0]['status']);mutate(value)
 try:stopped(value)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
bind(__file__)
result=dict(identity='r17-player-diagnostic-gui-record/1',status='SCOPED_PLAYER_DIAGNOSTIC_PANEL_IMPLEMENTED',executions=str(BASE/'executions.json'),baselineMissingComponentCases=1,realPlayerJourneys=2,realIpcCalls=12,normalExits=2,audioInventoryRecovery=1,audioUnavailableCases=1,layouts=layouts,controlledUiCases=7,minimumPanelWidth=260,keyboardFocus='Electron sendInputEvent Tab; cyan focus-visible confirmed',bridgeRejections=3,dependencyGuardCases=4,workbenchIntegration='ACTUAL_RENDERER_AND_MAIN_BUILD_ONLY_FULL_JOURNEY_NOT_RUN',build=e['build']['path'],screenshots=[p for name in ['current','controls'] for p in gates[name]['artifactHashes'] if p.endswith('.png')],productChanges={p:bind(p) for p in changes},currentArtifacts=prior['currentArtifacts'],bindings=bindings,corruptionControls=negative,actorCorrections=e['actorCorrection'],scope='Workbench Game Runtime now contains an independent Player diagnostic panel backed by project-checked trusted preload IPC and the existing v2 owner. Two real isolated Electron panel journeys render bounded CPU decode records, open resource callbacks, query audio and stop normally; seven controlled interactions cover cancellation, stale responses, force confirmation, old v1 behavior, revision errors and narrow keyboard layout.',limitations=['Actual production panel/preload/bridge/registry/Player were exercised in isolated Electron. Full Workbench entry is built and source-wired but its complete integrated journey is NOT_RUN.','Most clicks use DOM activation; the focus check uses Electron keyboard injection. Neither is physical OS input. 150% is Electron content zoom, not a second physical monitor/DPI qualification.','Resource buttons invoke the actual Workbench file action in source; isolated panel tests verify callbacks, not complete editor opening in Workbench.','Controlled IPC cases and fake device are UI behavior evidence, not real additional windows or physical device switching.','No GPU/backend or complete file/field/Tick attribution, observer overhead, whole-memory/performance, audio signal/second endpoint qualification. No installed application update or release.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(negative))))
