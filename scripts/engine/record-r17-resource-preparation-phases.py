import copy,hashlib,json,math,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'));bindings={}
def bind(path,expected=None):
 p=(ROOT/path).resolve()
 with p.open('rb') as stream:h=hashlib.file_digest(stream,'sha256').hexdigest()
 assert expected is None or expected==h,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
base=ROOT/'artifacts/engine-functional/r17-resource-preparation-phases';ep=base/'executions.json';e=read(ep);bind(ep);gates={}
for key in ['baseline','intermediateWiring','wiring','initialObserver','intermediateObserver','observer','audio','controller','cache','guard']:
 p=ROOT/e[key]['path'];g=read(p);bind(p)
 old=key in ['baseline','intermediateWiring','initialObserver','intermediateObserver']
 many([(p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()] if old else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());gates[key]=g
 assert e[key]['exitCode']==(1 if key=='baseline' else 0)
 if key!='cache':
  assert g['status']==('FAIL' if key=='baseline' else 'PASS') and g['skips']==g['changedInputs']==[]
  assert len(g['failures'])==(5 if key=='baseline' else 0)
assert [c['id'] for c in gates['baseline']['cases']]==[c['id'] for c in gates['wiring']['cases']]
actor=ROOT/'scripts/engine/check-r17-resource-preparation-phases.mjs';contract=ROOT/'docs/design/R17-RESOURCE-PREPARATION-PHASES-v1.json'
for p in [actor,contract]:bind(p,next(h for old,h in gates['baseline']['hashes'].items() if Path(old).resolve()==p))
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
for row in raw(gates['baseline']):assert row['status']=='FAIL' and (row.get('cold',row.get('records'))==[])
for row in raw(gates['wiring']):
 assert row['status']=='PASS'
 if 'preset' in row:assert len(row['cold'])==1 and row['warm']==[] and row['sameCachedDefinition'] is True
 elif row['id']=='image':assert len(row['records'])==1 and row['reads']==2
 else:assert len(row['records'])==4

def validate(report):
 assert report['format']=='native-resource-preparation-phase-cost/1'
 assert report['maxRecords']==256 and report['maxReturnedBytes']==524288
 assert len(report['records'])<=256 and report['complete']==(report['droppedRecords']==0)
 assert len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode('utf-8'))<=524288
 for r in report['records']:
  assert r['phase'] in ['audio-pcm-decode','ui-image-inspection','sprite-image-inspection','controller-glb-corner-admission']
  assert r['inputPath'] and r['inputBytes']>=0 and r['references']
  assert all(ref['id'] and ref['path'] and ref['expectedHash'] for ref in r['references'])
  assert math.isfinite(r['elapsedMs']) and r['elapsedMs']>=0
  if not r['succeeded']:assert r['outputBytes'] is None and r['elementCount'] is None
  if r['phase']=='controller-glb-corner-admission':assert r['outputBytes'] is None
rows=raw(gates['observer']);assert len(rows)==9
success=0;failure=0
for row in rows:
 assert row['status']=='PASS'
 if row.get('id')=='bounds':continue
 reports=[row[key] for key in ['cold','warm','report','good','failed'] if key in row]
 for report in reports:
  validate(report)
  for record in report['records']:
   success+=int(record['succeeded']);failure+=int(not record['succeeded'])
   if 'root' in row:
    path=Path(row['root'])/record['inputPath'];assert path.stat().st_size==record['inputBytes'];bind(path)
 if 'preset' in row:assert len(row['cold']['records'])==1 and row['warm']['records']==[]
 elif row['id']=='project-images':
  assert [r['phase'] for r in row['report']['records']]==['audio-pcm-decode']*4+['ui-image-inspection','sprite-image-inspection']
  assert all(r['outputBytes']==1024 and r['elementCount']==256 for r in row['report']['records'][4:])
 elif row['id']=='image-errors':
  assert row['reads']==2 and row['errorCode']=='NATIVE_UI_IMAGE_INVALID' and len(row['good']['records'])==1
  assert len(row['good']['records'][0]['references'])==2
 elif row['id']=='audio-alias':
  assert row['reads']==2 and len(row['report']['records'])==1 and len(row['report']['records'][0]['references'])==2
 elif row['id']=='audio-error':assert row['errorCode']=='NATIVE_AUDIO_WAVE_INVALID' and len(row['report']['records'])==1
 elif row['id']=='mesh':assert len(row['report']['records'])==4 and sum(r['elementCount'] for r in row['report']['records'])==1536
assert success==15 and failure==2
bounds=next(r for r in rows if r.get('id')=='bounds')
for name in ['countReport','hugeReport','nestedReport','failed']:validate(bounds[name])
assert bounds['calls']==300 and bounds['hugeCalls']==2 and bounds['nestedCalls']==280 and bounds['errorIdentity'] is True
assert len(bounds['countReport']['records'])==256 and bounds['countReport']['droppedRecords']==44
assert len(bounds['nestedReport']['records'])==256 and bounds['nestedReport']['droppedRecords']==24
assert bounds['hugeReport']['records']==[] and bounds['hugeReport']['droppedRecords']==2
assert len(gates['wiring']['cases'])==5 and len(gates['observer']['cases'])==9
assert len(gates['audio']['cases'])==3 and len(gates['controller']['cases'])==3 and len(gates['guard']['cases'])==4
assert gates['cache']['correctness']=='PASS' and len(gates['cache']['checks'])==9 and gates['cache']['cacheHitJsonParses']==0
assert e['static']['exitCode']==0
controls=[]
for name,source,mutate in [('hide-drops',bounds['countReport'],lambda r:r.update(complete=True)),('invent-failed-output',bounds['failed'],lambda r:r['records'][0].update(outputBytes=0)),('mislabel-full-mesh',rows[0]['cold'],lambda r:r['records'][0].update(phase='full-mesh-decode')),('inflate-budget',rows[0]['cold'],lambda r:r.update(maxReturnedBytes=1048576))]:
 corrupted=copy.deepcopy(source);mutate(corrupted)
 try:validate(corrupted)
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['studio/compiler/native-resource-preparation-cost.ts','studio/compiler/native-audio-v2.ts','studio/compiler/native-ui-images-v2.ts','studio/compiler/native-ui-catalog.ts','studio/compiler/native-ui-bundle-v3.ts','studio/compiler/native-controller-resources.ts','studio/compiler/native-project-loader.ts']
# The frozen ordinary v1 selection still cannot falsely advertise this partial observer.
previous=read('artifacts/engine-functional/r17-cost-commands/record-h3_sj1c7/record.json')
for p,h in previous['productChanges'].items():bind(p,h)
bind(__file__)
result=dict(identity='r17-resource-preparation-phases-record/1',status='SCOPED_COMPILER_RESOURCE_PHASES_IMPLEMENTED',executions=str(ep),baseline=e['baseline']['path'],wiring=e['wiring']['path'],observer=e['observer']['path'],baselineFailures=5,wiringCases=5,observerCases=9,successfulOperations=15,failedOperations=2,controlledCallbacks=582,originalAudioCases=3,originalControllerCases=3,originalCacheChecks=9,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},bindings=bindings,corruptionControls=controls,scope='Caller-owned optional compiler resource preparation phases: actual PCM decode, installed UI/sprite image inspection round trips, and GLB semantic corner parsing. Actual shared decodes have declared semantic owners, warm definition reuse does not force re-decode, reports and default authority remain independent.',limitations=['Image elapsed includes process startup/IPC/codec/inspection validation; not internal codec CPU time. Independent UI bundle admission is outside this phase.', 'GLB corner admission is not complete mesh/material/texture decoding and reports outputBytes=null; no fabricated heap usage.', 'Declared alias owners are not proof every alias passed admission. The image/audio alias probes count supplied read callbacks, not OS read syscalls.', 'Player internal decoders, GPU residency and backend phases remain pending. Ordinary native-cost-observation/1 resource-decode is still explicitly unavailable; no new versioned command delivery or private bundle update this stage.', 'No observer overhead, whole-memory/GC, GUI/device or performance qualification. Controlled limit callbacks are not hardware/media capacity tests.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=base));path=out/'record.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),successfulOperations=success,failedOperations=failure)))
