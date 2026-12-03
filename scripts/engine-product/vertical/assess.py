from pathlib import Path
import json,sys,re
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
base=ROOT/'artifacts/engine-product/N12';out=base/('vertical-acceptance-'+sys.argv[1]);evidence={}
def read(path,key,status='PASS'):
 p=ROOT/path;r=json.loads(p.read_bytes())
 if status is not None:assert r['status']==status,(path,r.get('status'))
 evidence[key]={'path':str(p.relative_to(ROOT)),'sha256':sha(p)};return r
def n12(path,key,status='PASS'):return read('artifacts/engine-product/N12/'+path,key,status)
native,host=native_sources(),host_sources()
audit=n12('vertical-audit-01/result.json','audit');assert audit['exactNativeAndHostUnchanged']
assert len(audit['retiredPathsChecked'])==495
matrix=n12('vertical-matrix-01/matrix.json','capabilities','PASS_DECLARATIONS_AND_OWNERS_RECONCILED');assert len(matrix['rows'])==22
layers=read('artifacts/engine-product/N11/boundaries-SeqHMX/result.json','layers');assert len(layers['cases'][1]['details'])==330
old=n12('desktop-platforms-validation-04/assessment.json','currentSourceBaseline','PASS_FUNCTIONAL_SOURCE_BOUND_WITH_RETAINED_BASELINES')
for row in audit['reusedCurrentEvidence'].values():assert sha(ROOT/row['path'])==row['sha256']
for prefix in ['windows','linux','macos']:
 for suffix in ['atlas','audio','rendering','input','headless','workbench','export','templates','source']:
  row=old['evidence'][prefix+'-'+suffix];assert sha(ROOT/row['path'])==row['sha256'];evidence['reused-'+prefix+'-'+suffix]=row
counts={};target_sources={}
for target in ['windows','linux','macos']:
 if target!='windows':
  n12(f'vertical-evidence-{target}-verified-01.json',target+'-archive')
  source=n12(f'vertical-target-{target}-01/sources.json',target+'-sources')
  assert source['native']==native and source['host']==host and not source['retiredProcesses']
  for path,digest in source['scripts'].items():assert sha(ROOT/path)==digest,path
  target_sources[target]=source['releasePlayerSha256']
 else:target_sources[target]=old['targets']['windows']['releasePlayerSha256']
 total=0
 for suite,attempt,number in [('physics','vertical-'+target+'-01',4),('navigation','vertical-'+target+'-01',4),('vertical-mixed',target+'-02' if target=='windows' else target+'-01',2)]:
  folder=f'{suite}-ordinary-{attempt}' if suite!='vertical-mixed' else f'{suite}-{attempt}'
  r=n12(folder+'/result.json',target+'-'+suite);assert len(r['cases'])==number and r['sourcesUnchanged'];assert r['binarySha256']==target_sources[target]
  assert r['scriptSha256']==sha(ROOT/('scripts/engine-product/vertical/mixed.mjs' if suite=='vertical-mixed' else f'scripts/engine-product/{suite}/ordinary.mjs'))
  assert r['fixtureSha256']==sha(ROOT/('scripts/engine-product/vertical/fixture.mjs' if suite=='vertical-mixed' else f'scripts/engine-product/{suite}/fixture.mjs'))
  for c in r['cases']:
   assert c['status']=='PASS' and c['retired'] and c['restored'] and c['frames']>0
   raw=c['report'].replace('\\','/');relative=raw.split('/artifacts/engine-product/N12/',1)[1]
   report=json.loads((base/relative).read_bytes());assert report['failure'] is None and all(report['retirement'].values()) and report['framesPresented']>0
   if suite=='vertical-mixed':
    assert report['nativeUiRetirement']['after']['closed']
    assert report['renderService']['staticResources']['afterRetirement']['glyphAtlas']['entries']==0
    assert any(s['visibilityWork']['mainSubmissions']>0 for s in report['renderService']['samples'])
  total+=number
 r=n12(f'vertical-export-{target}-01/result.json',target+'-new-exports');assert len(r['cases'])==3 and r['binarySha256']==target_sources[target]
 for c in r['cases']:assert c['status']=='PASS' and c['report']['ok'] and c['verified']['ok'] and c['verified']['trustedPlayerSha256']==target_sources[target]
 r=n12(f'vertical-generated-{target}-01/projects.json',target+'-source-projects',None);assert len(r['projects'])==3 and all(c['doctor']['ok'] for c in r['projects'])
 counts[target]={'newOrdinaryPlayerStudioCases':total,'newSourceProjectAdmission':3,'newExportAndExtractedStartup':3,'reusedHeadless':5,'fullWorkbench':'EXACT_SOURCE_BOUND_N12_11_REUSED'}
typepath=base/'vertical-typecheck-01.log';diagnostics=re.findall(r'^([^\r\n(]+)\(\d+,\d+\): error (TS\d+):',typepath.read_text(encoding='utf8'),re.M)
assert [list(x) for x in diagnostics]==old['typescript']['diagnostics'];evidence['typecheck']={'path':str(typepath.relative_to(ROOT)),'sha256':sha(typepath)}
lock=n12('vertical-macos-after-todesk-02.json','remoteClosed',None);assert lock['exit']==0 and 'CGSSessionScreenIsLocked"=Yes' in lock['stdout']
plan=json.loads((ROOT/'docs/development/ENGINE-PLAN.json').read_bytes());tasks={t['id']:t for m in plan['milestones'] for t in m['tasks']}
for i in range(1,12):assert tasks[f'N12-{i:02d}']['status']=='DONE' and all(a['status']=='PASS' for a in tasks[f'N12-{i:02d}']['acceptance'])
out.mkdir();write_new(out/'acceptance.json',{'status':'PASS_FUNCTIONAL_SOURCE_BOUND_WITH_RETAINED_BASELINES','task':'N12-12','criteria':{'N12-12-A1':'PASS','N12-12-A2':'PASS','N12-12-A3':'PASS'},'newTargetCounts':counts,'currentSourceReuse':{'nativeFiles':len(native),'hostFiles':len(host),'sourceSha256':matrix['sourceSha256'],'rustPass':1748,'rustFail':0,'ignored':223,'ordinaryPlayer':51,'ordinaryStudio':51,'adr0029Cases':28,'privacyControls':88,'scope':'Exact source/tool/binary identity and reanalysis, not a new execution of these old suites. Fresh330 layer controls and30 new cross-target ordinary scenarios are separately recorded.'},'capabilities':{'windows':22,'linux':20,'macos':20,'notAdvertisedOnLinuxMac':['platform:clipboard','platform:gamepad-input'],'declarationIsNotDeviceEvidence':True},'retiredPaths':495,'changes':{'runtimeImplementation':'UNCHANGED','removedDuplicates':['Physics ordinary Windows process preflight','Navigation ordinary Windows process preflight'],'singleReplacement':'Existing desktop-platforms/processes.mjs; original process assertion and all business assertions preserved','correctedDocumentation':['ADR0029 current status','Five actual dependency rows: Interaction/Platform API/Drivers/Storage/Application']},'evidence':evidence,'retainedFailures':{'typescript':diagnostics,'originalGpu':'7PASS/1original shadow-orderFAIL; earlier source scope retained','historical':'All prior raw failures preserved; no new exemption','newFixture':'vertical-mixed-windows-01 correctly rejected audio declarations mislisted as builtins; fixture corrected, engine admission untouched','freeze':'vertical-before-01 partial ZIP fails pre1980 timestamp representation; vertical-before-02 preserves all source bytes'},'limits':matrix['globalLimits']+['Physical inputs/focus/audio quality/driver matrix/other architectures/Wayland/performance/durability remain independently unqualified','No signed installation/publication','Full Workbench and headless are source-bound N12-11 reuse; this task newly executes NativePreviewService and native build for the2D/3D/mixed slices'],'next':'N13_NOT_STARTED_PERFORMANCE_N08_09_INDEPENDENT'})
print('PASS N12-12 original3 criteria;30 fresh ordinary cases,9 source projects,9 exports; original assertions/failures/qualification preserved')
