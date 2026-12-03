"""Frozen behavioral checks for the raw numeric profile evaluator, not qualification."""
import copy,hashlib,importlib.util,json,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
MODULE=ROOT/'scripts/engine/r16_raw_profile_evaluator.py'
CONTRACT=ROOT/'docs/testing/R16-RAW-PROFILE-EVALUATOR-v2.json'
POLICY=ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
policy=json.loads(POLICY.read_text(encoding='utf-8'))
base=ROOT/'artifacts/engine-functional/r16-raw-profile-evaluator';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='checks-',dir=base));cases=[]
def case(name,fn):
 try:fn();cases.append({'id':name,'status':'PASS'})
 except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
def rejects(fn):
 try:fn()
 except ValueError:return
 raise AssertionError('Invalid input admitted')
try:
 spec=importlib.util.spec_from_file_location('r16_raw_profile',MODULE);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
 def metric(name,values):return m.summarize('R16.'+name,values,policy)
 def stats():
  r=metric('frameProcessingP95Ms',list(range(1,25)));assert r['p95']==23 and r['selected']==23 and r['exceedanceCount']==8 and r['verdict']=='FAIL'
  b=metric('frameProcessingP95Ms',[16.7]*100);assert b['exceedanceCount']==0 and b['verdict']=='WITHIN_RECORDED_LIMIT'
 case('nearest-rank-boundary-and-exceedances',stats)
 def layers():
  assert metric('gpuMainPassP95Ms',[9]*100)['verdict']=='ALLOCATION_EXCEEDED'
  assert metric('postCycleRssGrowthMiB',[33])['verdict']=='ALERT'
  assert metric('postCycleRssGrowthMiB',[-10])['verdict']=='BELOW_ALERT'
  assert metric('playerPeakRssMiB',[1025])['verdict']=='FAIL'
  assert metric('glyphEntries',[2049])['verdict']=='FAIL'
 case('policy-categories-and-capacity-preserved',layers)
 for label,value in [('bool',True),('nan',float('nan')),('infinity',float('inf')),('null',None),('negative-time',-1)]:
  case('reject-'+label,lambda value=value:rejects(lambda:metric('frameProcessingP95Ms',[value])))
 case('reject-empty',lambda:rejects(lambda:metric('frameProcessingP95Ms',[])))
 case('reject-unknown-metric',lambda:rejects(lambda:metric('invented',[1])))
 def weighted():
  r=m.cpu_per_tick([{'cpuMicros':9000,'ticks':1},{'cpuMicros':9000,'ticks':9}],policy)
  assert r['selected']==1.8 and r['ticks']==10 and r['verdict']=='WITHIN_ALLOCATION'
 case('cpu-tick-weighting',weighted)
 case('reject-cpu-zero-ticks',lambda:rejects(lambda:m.cpu_per_tick([{'cpuMicros':1,'ticks':0}],policy)))
 snapshots=[{'ordinal':0,'processes':[{'pid':1,'birth':'a','rssMiB':100},{'pid':2,'birth':'b','rssMiB':1}]},{'ordinal':1,'processes':[{'pid':1,'birth':'a','rssMiB':1},{'pid':2,'birth':'b','rssMiB':100}]}]
 def peaks():
  r=m.coherent_peaks(snapshots,'observed-electron-subset');assert r['peakObservedSumMiB']==101 and sum(p['maxRssMiB'] for p in r['perProcess'])==200 and r['qualification']=='INCOMPLETE'
 case('coherent-peak-not-sum-of-peaks',peaks)
 bad=copy.deepcopy(snapshots);bad[0]['processes'].append(bad[0]['processes'][0])
 case('reject-duplicate-process',lambda:rejects(lambda:m.coherent_peaks(bad,'observed-electron-subset')))
 bad_ord=copy.deepcopy(snapshots);bad_ord[1]['ordinal']=0
 case('reject-duplicate-boundary',lambda:rejects(lambda:m.coherent_peaks(bad_ord,'observed-electron-subset')))
 bad_rss=copy.deepcopy(snapshots);bad_rss[0]['processes'][0]={'pid':1,'birth':'a','peakRssMiB':100}
 case('reject-peak-only-process-counter',lambda:rejects(lambda:m.coherent_peaks(bad_rss,'observed-electron-subset')))
 def births():
  changed=copy.deepcopy(snapshots);changed[1]['processes'][0]['birth']='new';assert len(m.coherent_peaks(changed,'subset')['perProcess'])==3
 case('process-births-not-pooled',births)
 case('reject-reversed-clock',lambda:rejects(lambda:m.elapsed_ms('200','100')))
 case('reject-rounded-ns-clock',lambda:rejects(lambda:m.elapsed_ms(100.0,200.0)))
 def grouping():
  groups=[{'id':'bad','host':'Player','dpi':1,'repetition':0,'observation':False,'series':{'R16.frameProcessingP95Ms':[20]*100}},{'id':'good','host':'Player','dpi':1,'repetition':1,'observation':False,'series':{'R16.frameProcessingP95Ms':[1]*100}}]
  r=m.evaluate_groups(groups,policy,['unmeasured GPU/compositor association']);assert r['groups'][0]['metrics'][0]['verdict']=='FAIL' and r['groups'][1]['metrics'][0]['verdict']=='WITHIN_RECORDED_LIMIT' and r['qualification']=='INCOMPLETE' and r['formalAdmission'] is False
 case('independent-run-failure-not-diluted',grouping)
 def pass_not_qualified():
  r=m.evaluate_groups([{'id':'one','host':'Player','dpi':1,'repetition':0,'observation':False,'series':{'R16.closeMaxMs':[1]}}],policy,[]);assert r['qualification']=='INCOMPLETE' and 'NUMERIC_LAYER_ONLY' in r['gaps']
 case('all-numeric-pass-never-qualifies',pass_not_qualified)
 case('reject-changed-policy-bytes',lambda:rejects(lambda:m.load_policy(POLICY,'0'*64)))
except Exception:cases.append({'id':'evaluator-import','status':'FAIL','error':traceback.format_exc()})
bindings={str(p):sha(p) for p in [Path(__file__),CONTRACT,POLICY]+([MODULE] if MODULE.exists() else [])}
for p in bindings:(out/Path(p).name).write_bytes(Path(p).read_bytes())
result={'identity':'r16-raw-profile-evaluator-checks/1','status':'PASS' if cases and all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'bindings':bindings,'qualification':'NOT_RUN','formalAdmission':False}
(out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(out/'result.json'),'status':result['status'],'passed':sum(c['status']=='PASS' for c in cases),'total':len(cases)}))
raise SystemExit(0 if result['status']=='PASS' else 1)
