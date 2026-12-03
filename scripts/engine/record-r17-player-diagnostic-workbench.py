import copy, hashlib, json, tempfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-workbench'
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h
 return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
e=read(BASE/'executions.json');bind(BASE/'executions.json');gates={}
for name in ['baseline','current','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][f],h) for f,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',{}).items())
 assert g['changedInputs']==g['skips']==[]
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 if name!='baseline':assert g['status']=='PASS' and g['failures']==[]
 gates[name]=g
b,c=gates['baseline'],gates['current']
assert len(b['cases'])==len(c['cases'])==2
assert [v['id'] for v in b['cases']]==[v['id'] for v in c['cases']]
assert b['status']=='FAIL' and all('Missing independent Run > Player diagnostics navigation' in v['error'] for v in b['cases'])
contract='docs/design/R17-PLAYER-DIAGNOSTIC-WORKBENCH-v1.json';bind(contract,b['hashes'][contract])
raw=read(next(p for p in c['artifactHashes'] if p.endswith('observations.json')))
assert len(raw)==2
def journey(row):
 assert row['status']=='PASS' and row['sourceUnchanged'] and row['projectCloseRetired']
 assert row['before']['runtime']==row['afterNavigation']['runtime']==row['afterDiagnostic']['runtime']
 assert row['before']['runtime']['status']=='stopped' and row['before']['runtime']['tick']==0
 assert row['opened']['title'] in row['recordPaths']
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
for row in raw:journey(row)
assert sorted(row['audio'] for row in raw)==['inventory','unavailable']
fixture=read('artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json')
for row in raw:
 f=next(f for f in fixture['cases'] if f['id']==row['id']);root=Path(f['root'])
 for p in root.rglob('*'):
  if p.is_file() and '.aigame' not in p.relative_to(root).parts:
   bind(Path(row['root'])/p.relative_to(root),fixture['hashes'][str(p)])
prepared=read(e['prepared']['path']);bind(e['prepared']['path'])
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
for field in ['sources','copied','hashes']:many(prepared[field].items())
for name in ['prepared','typecheck','lint','uiContract']:assert e[name]['exitCode']==0
assert len(gates['guard']['cases'])==4
for failure in e.get('preservedFailures',[]):
 bind(failure['path'])
 if failure.get('gate'):
  p=ROOT/failure['path'];g=read(p);assert g['status']=='FAIL'
  many((p.parent/g['sourceSnapshots'][f],h) for f,h in g['hashes'].items());many(g['artifactHashes'].items())
negative=[]
for name,mutate in [('forced-exit',lambda v:v['stopped'].update(forced=True)),('live-project-child',lambda v:v.update(projectCloseRetired=False)),('preview-started',lambda v:v['afterNavigation']['runtime'].update(tick=1)),('no-file-editor',lambda v:v['opened'].update(resourceEditor=False,modelEditor=False,sourceEditor=False))]:
 v=copy.deepcopy(raw[0]);mutate(v)
 try:journey(v)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
prior=read(e['priorGuiReceipt']);bind(e['priorGuiReceipt'])
# The current main/Workbench supersede those two historical source epochs.
changes=['studio/electron/renderer/Workbench.tsx','studio/electron/main.ts']
for p,h in prior['productChanges'].items():
 if p not in changes:bind(p,h)
many(prior['currentArtifacts'].items());bind(__file__)
r=dict(identity='r17-player-diagnostic-workbench-record/1',status='SCOPED_FULL_WORKBENCH_DIAGNOSTIC_JOURNEY_CHECKED',baselineMissingNavigationCases=2,fullWorkbenchJourneys=2,realPlayerStarts=4,normalExitWitnesses=2,projectCloseOwnedRetirements=2,resourceEditorsOpened=[r['opened'] for r in raw],runtimeUnchanged=True,reopenedSessionsEmpty=True,prepared=e['prepared']['path'],executions=str(BASE/'executions.json'),screenshots=[p for p in c['artifactHashes'] if p.endswith('.png')],productChanges={p:bind(p) for p in changes},currentArtifacts=prior['currentArtifacts'],bindings=bindings,corruptionControls=negative,preservedFailures=e.get('preservedFailures',[]),scope='Actual full App/Workbench/main/preload/registry opens Player diagnostics through the Run menu without starting Studio preview. Two real project journeys start/read/open a real resource editor/return/audio/normal-stop. Each also starts a new Player, closes the project through the menu, verifies exact child and scratch retirement and reopens with no old session.',limitations=['CDP DOM activation and screenshots are not physical input, monitor or hardware DPI qualification.','Project-close retirement observes exact owned process disappearance and scratch deletion, not an independently captured graceful-exit witness. Explicit normal stop has the actual witness and exit0.','Existing development UI2 no-AI mode is preserved on project reopen. No new AI chat, installed-client replacement or publication.','Resource actions open the existing matching resource document and Inspector. Fixture preview placeholders are not image/model rendering acceptance.','No complete three-preset authoring journey, GPU/backend or complete file/field/Tick attribution, observer overhead, memory/performance qualification. Second physical audio output remains deferred.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=bind(out),bindings=len(bindings)-1,controls=len(negative))))
