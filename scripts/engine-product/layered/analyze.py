"""N11 adapter: new run/source identity; original 51 business checks unchanged."""
from pathlib import Path
import argparse,copy,hashlib,importlib.util,json,sys,inspect
from sources import ROOT,sha,write_new
ORIGINAL=ROOT/'artifacts/instance-render-240-20261109'
sys.path.insert(0,str(ORIGINAL))
spec=importlib.util.spec_from_file_location('n11_preserved_analyzer',ORIGINAL/'analyze-replay-v3.py')
legacy=importlib.util.module_from_spec(spec);spec.loader.exec_module(legacy)
B=ROOT/'artifacts/engine-product/N11/ordinary'
read=lambda p:json.loads(Path(p).read_bytes())
context_path=ROOT/'artifacts/engine-product/N11/baseline-20261111/fixture-context.json'
context=read(context_path)
assert sha(Path(context['originalValidator']['path']))==context['originalValidator']['sha256']
preserved={name:hashlib.sha256(inspect.getsource(getattr(legacy,name)).encode()).hexdigest() for name in ('analyze','analyze_release','package_check','owner_check')}
def recording_duration(label,method,bound):
 path=B/f'recording-{label}.json';contract=read(path);expected=contract['methods'][label]
 assert method['mode']==expected['mode'] and method['frames']==contract['frameCapacity']==32768
 assert method['duration']==expected['duration']==79.5
 assert method['diagnostics']=={'renderTimeline':'off','workerProfile':False,'restoreProfile':False}
 assert method['recordingMethod']=={'path':str(path),'sha256':sha(path)}
 runner=ROOT/'scripts/engine-product/layered/ordinary.mjs'
 assert method['runnerSha256']==sha(runner)==bound['fixedInputs'][str(runner)]
 return 79.5
def source_check(folder,method,terminal,bound):
 from policy_receipt import read_receipt
 read_receipt(folder/'stderr.log','off')
 assert bound['version']=='n11-run-sources/1'
 assert sha(B/f"run-{method['label']}-sources.json")==terminal['sourceBindingSha256']
 assert sha(B/f"run-{method['label']}.log")==terminal['logSha256']
 assert bound['nativeBefore']==terminal['nativeAfter'] and bound['hostBefore']==terminal['hostAfter']
 assert terminal['sourcesUnchanged'] and not terminal['fixedInputMismatches']
 for p,h in bound['fixedInputs'].items():assert sha(Path(p))==h,p
 build_path=ROOT/bound['nativeBuild'];build=read(build_path)
 assert sha(build_path)==bound['nativeBuildSha256']
 assert build['version']=='n11-build/1' and build['buildProfile']=='release'
 assert build['terminal']=={'exit':0,'sourcesUnchanged':True,'mismatches':[]}
 assert build['sources']==bound['nativeBefore'] and build['sha256']==method['executableSha256']==terminal['exeSha256']
 assert sha(Path(method['executable']))==build['sha256']
 # The preserved validator includes delivery identity in its output only.
 # Supply the current build identity; never relabel a historical candidate.
 bound['candidateDelivery']={'version':'n11-current-build/1','path':str(build_path),'sha256':sha(build_path),'executableSha256':build['sha256']}
 declared=read(B/f"recording-{method['label']}.json")['methods'][method['label']]
 assert method['backendRequest']=={'environment':'AIGAME_GRAPHICS_BACKEND','value':'vulkan','expectedObservedBackend':'Vulkan','desiredMaximumFrameLatency':1}
 for field,environment,value in [('backendValidationRequest','AIGAME_BACKEND_VALIDATION','off'),('gpuPassProfileRequest','AIGAME_GPU_PASS_PROFILE','off'),('tailWarmupRequest','AI_GAME_PLAYER_TAIL_WARMUP',None)]:
  assert method[field]=={'environment':environment,'value':value}
 routing=read(folder/'profile-child-env-review.json')
 assert routing['status']=='PASS_ENVIRONMENT_ROUTING' and routing['windowCount']==1
 for ref in routing['logs']:assert sha(Path(ref['path']))==ref['sha256']
 windows=[v for v in routing['rows'] if v['kind']=='bounded-window']
 helpers=[v for v in routing['rows'] if v['kind']=='preparation-helper']
 queries=[v for v in routing['rows'] if v['kind']=='non-native']
 assert len(windows)==1 and windows[0]['isMainThread']
 assert windows[0]['gpuPassProfile']==declared['gpuPassProfile']=='off' and windows[0]['presentationPacing']=='uncapped'
 assert windows[0]['renderTimeline']==declared['diagnostic']=='off' and windows[0]['tailWarmup']==declared['tailWarmup']==None
 assert len(helpers)==routing['helperCount'] and all(v['renderTimeline']=='off' and v['tailWarmup'] is None and v['gpuPassProfile']=='off' and v['presentationPacing']=='monitor' for v in helpers)
 assert len(queries)==routing['nonNativeCount'] and len(routing['rows'])==len(windows)+len(helpers)+len(queries)
 assert all(v['executable']==method['executable'] and v['pid']>0 and v['spawnError'] is None for v in windows+helpers)
 assert all(v['gpuPassProfile']=='off' and v['presentationPacing']=='monitor' and v['environmentChanged'] is False and v['pid']>0 and v['spawnError'] is None for v in queries)
 fixture,result,npc=copy.deepcopy(context['fixture']),copy.deepcopy(context['result']),copy.deepcopy(context['npc'])
 assert method['source']==fixture['root'] and method['sources']==fixture['sources']
 assert sha(Path(method['fixtureBindingPath']))==method['fixtureBindingSha256']
 for p,h in fixture['sources'].items():
  assert sha(Path(fixture['root'])/p)==h and sha(Path(method['root'])/p)==h,p
 assert read(folder/'source-after.json')['unchanged']
 return fixture,result,npc
legacy.A=B
legacy.source_check=source_check
legacy.recording_duration=recording_duration
p=argparse.ArgumentParser();p.add_argument('labels',nargs='+');p.add_argument('--output',required=True);args=p.parse_args()
rows=[];failures=[]
for label in args.labels:
 try:
  row=legacy.analyze_release(label)
  failed=[key for key,value in row['checks'].items() if not value]
  row['status']='FAIL' if failed else 'PASS';row['failedChecks']=failed
  rows.append(row)
  if failed:failures.append({'label':label,'checks':failed})
 except Exception as error:
  import traceback
  failures.append({'label':label,'error':str(error),'trace':traceback.format_exc()})
report={'version':'n11-ordinary-validation/1','status':'FAIL' if failures else 'PASS','rows':rows,'failures':failures,
 'preservedBusinessFunctions':preserved,'originalAnalyzer':context['originalValidator'],
 'adapterSha256':sha(__file__),'fixtureContextSha256':sha(context_path),
 'scope':'Original business/geometry/save/lifecycle/interval assertions unchanged; source/method identity adapted to N11 current builds. Stable 60Hz/240FPS, complete-resource display, physical input and audibility NOT_QUALIFIED.'}
write_new(ROOT/args.output,report)
print(json.dumps({'status':report['status'],'rows':[{'label':x['label'],'checks':len(x['checks']),'failed':x['failedChecks']} for x in rows],'failures':failures},ensure_ascii=False))
raise SystemExit(0 if not failures else 1)
