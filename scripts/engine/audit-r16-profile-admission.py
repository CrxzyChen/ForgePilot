"""Independent raw reductions and legacy-preservation audit of profile admission."""
import ast,copy,hashlib,importlib.util,json,math,sys,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
path=Path(sys.argv[1]).resolve();report=read(path);ref=report['currentMemoryProfile'];profile_path=ROOT/ref['path'];profile=read(profile_path)
assert sha(profile_path)==ref['sha256'] and not report['changedInputs'] and report['formalAdmission'] is False
policy=read(ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json');metrics={m['id']:m for m in policy['metrics']}
hashes={**report['hashes'],**profile['hashes'],str(path):sha(path),str(profile_path):sha(profile_path),str(Path(__file__)):sha(__file__)}
baseline=ROOT/'artifacts/engine-functional/r16-profile-attachment/checks-8p3amgct/result.json';passed=ROOT/'artifacts/engine-functional/r16-profile-attachment/checks-pe88joah/result.json';original_controls=ROOT/'artifacts/engine-functional/r16-acceptance-v2/controls-vjdmhppe/result.json'
for p in [baseline,passed,original_controls]:
 r=read(p);hashes[str(p)]=sha(p)
 if p==baseline:assert r['status']=='FAIL' and len(r['cases'])==9 and all(c['status']=='FAIL' and 'AttributeError' in c['error'] for c in r['cases'])
 else:
  assert r['status']=='PASS' and all(c['status']=='PASS' for c in r['cases'])
  hashes.update(r['hashes'])
def verify(pair):p,h=pair;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(verify,hashes.items()))
before_path=baseline.parent/'adapter-source.py';before=before_path.read_text(encoding='utf-8');after=(ROOT/'scripts/engine/check-r16-acceptance-v2.py').read_text(encoding='utf-8');hashes[str(before_path)]=sha(before_path)
assert sha(before_path)==read(baseline)['hashes'][str(ROOT/'scripts/engine/check-r16-acceptance-v2.py')]
spec=importlib.util.spec_from_file_location('original_adapter',before_path);legacy=importlib.util.module_from_spec(spec);spec.loader.exec_module(legacy)
def functions(text):return {n.name:ast.get_source_segment(text,n) for n in ast.parse(text).body if isinstance(n,ast.FunctionDef)}
old,new=functions(before),functions(after)
for name in ['numeric_observation','layer_cases','audit']:assert old[name]==new[name]
expected_cases={'P85-02':'P85-02-C4','P86-01':'P86-01-C4','P86-02':'P86-02-C2'}
assert [r['task'] for r in report['tasks']]==list(expected_cases)
for task in report['tasks']:
 original=read(ROOT/task['originalReceipt']['path']);assert task['originalStatus']==original['status'] and task['originalFailures']==original.get('failures',[]) and task['originalSkips']==original.get('skips',[]) and task['originalChangedInputs']==original.get('changedInputs',[])
 assert len(task['policyCases'])==len(original['cases'])==4
 current=task['bindingAudit']['status']=='MATCH' and not original.get('changedInputs') and not original.get('skips')
 expected=legacy.layer_cases(task['task'],original,policy,current)
 assert [r['dimensions'] for r in task['policyCases']]==[r['dimensions'] for r in expected]
 assert task['currentProfileStatus']=='SCOPED_PROFILE_AVAILABLE_QUALIFICATION_INCOMPLETE' and task['formalAdmission'] is False
 for row,prior in zip(task['policyCases'],original['cases']):
  assert row['id']==prior['id'] and row['originalStatus']==prior['status'] and row['originalError']==prior.get('error')
  assert len(row['profileRefs'])==(1 if row['id']==expected_cases[task['task']] else 0)
  if row['profileRefs']:assert row['profileRefs'][0]['path']==ref['path'] and row['profileRefs'][0]['sha256']==ref['sha256'] and row['profileRefs'][0]['qualification']=='INCOMPLETE'
assert profile['summary']['timelineSamples']==17401 and profile['summary']['cycles']==117 and not profile['numericFailures']
matrix=read(profile['matrix']);expected_groups={};raw_peaks=[]
def reduction(row,values):
 ordered=sorted(values);metric=metrics[row['metric']];assert row['threshold']==metric['activeValue']
 assert row['count']==len(values) and row['min']==ordered[0] and row['max']==row['selected']==ordered[-1]
 for q in [50,95,99]:assert row['p'+str(q)]==ordered[max(0,math.ceil(len(ordered)*q/100)-1)]
 assert row['exceedanceCount']==sum(v>metric['activeValue'] for v in values)
 expected=('ALERT' if ordered[-1]>metric['activeValue'] else 'BELOW_ALERT') if metric['category']=='DIAGNOSTIC_ALERT' else ('FAIL' if ordered[-1]>metric['activeValue'] else 'WITHIN_RECORDED_LIMIT')
 assert row['verdict']==expected
for w,p in zip(matrix['windows'],profile['windows']):
 root=Path(w['directory']);assert p['repetition']==w['repetition'] and p['dpiScope']['kind']=='MIXED_DPI_WINDOW' and 'dpi' not in p
 assert p['parent']=={'pid':w['launch']['pid'],'birth':w['launch']['birth']}
 values=[]
 with (root/'timeline/samples.jsonl').open(encoding='utf-8') as f:
  for i,line in enumerate(f):
   raw=json.loads(line);obs=raw['sample']['observation'];value=sum(n['rssBytes'] for n in obs['processes'])/1048576
   row=p['coherentProcessMetrics']['boundaries'][i];assert row['ordinal']==i and row['observedSumRssMiB']==value and row['processCount']==len(obs['processes']);values.append(value)
 assert len(p['coherentProcessMetrics']['boundaries'])==len(values);reduction(p['peak'],values);raw_peaks.append(max(values))
 cycles=read(root/'cycles.json')
 for dpi in [1,1.5,2]:
  warm=next(c for c in reversed(cycles[:9]) if c['liveTransitionDpi']==dpi)
  close=[c['closeMs'] for c in cycles if c['liveTransitionDpi']==dpi]
  growth=[(c['afterCloseTree']['rssBytes']-warm['afterCloseTree']['rssBytes'])/1048576 for c in cycles[9:] if c['liveTransitionDpi']==dpi]
  expected_groups[(w['repetition'],dpi)]={'R16.closeMaxMs':close,'R16.postCycleRssGrowthMiB':growth}
groups=profile['cycleNumericGroups']['groups'];assert len(groups)==9
for g in groups:
 assert g['observation'] is True
 values=expected_groups[(g['repetition'],g['dpi'])];assert {m['metric'] for m in g['metrics']}==set(values)
 for m in g['metrics']:reduction(m,values[m['metric']])
assert max(raw_peaks)==profile['summary']['maximumSampledTreeRssMiB']==1017.1015625
# Independent corruption probes ensure warmup closes cannot disappear and policy thresholds cannot be replaced.
negative=0
for row,values,field,value in [(profile['windows'][0]['peak'],[b['observedSumRssMiB'] for b in profile['windows'][0]['coherentProcessMetrics']['boundaries']],'threshold',2048),(groups[0]['metrics'][0],expected_groups[(groups[0]['repetition'],groups[0]['dpi'])]['R16.closeMaxMs'],'count',10)]:
 reduction(row,values)
 changed=copy.deepcopy(row);changed[field]=value
 try:reduction(changed,values)
 except AssertionError:negative+=1
assert negative==2
out=Path(tempfile.mkdtemp(prefix='admission-audit-',dir=path.parent));result={'identity':'r16-profile-admission-audit/1','status':'PASS_SCOPED_PROFILE_ADMISSION','report':str(path),'profile':ref,'summary':profile['summary'],'diagnosticAlerts':len(profile['diagnosticAlerts']),'legacyCasesPreserved':12,'newAttachmentControls':9,'originalAdapterControls':25,'independentCorruptionControls':negative,'hashes':hashes,'qualification':'INCOMPLETE','formalAdmission':False}
(out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'path':str(out/'result.json'),'sha256':sha(out/'result.json'),'bindings':len(hashes),'summary':result['summary'],'diagnosticAlerts':result['diagnosticAlerts']},ensure_ascii=False))
