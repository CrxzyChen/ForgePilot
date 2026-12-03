"""Stable wall-time partition, separate from sampled program weights."""
import ast,json,pathlib,sys
source=pathlib.Path('scripts/engine-product/analyze-native-execution-cpu.py').resolve()
tree=ast.parse(source.read_text(encoding='utf8'));ns={}
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),ns)
read,sha,union,intersect,partition=[ns[n]for n in ('read','sha','union','intersect','partition')]
folder=pathlib.Path(sys.argv[1]).resolve()
names=['react-stable-cpu-analysis.json','native-message-tasks-analysis.json','fence-callback-analysis.json','receiver-native-scopes-analysis.json','gpu-service-trace.json','gpu-service-result.json']
stable,native,fence,program,trace,seal=[read(folder/n)for n in names]
for report in (stable,native,fence,program):
 for p,h in report['hashes'].items():assert sha(p)==h,p
start,end=native['completeWindow'];spans,brackets=ns['spans_for'](trace,fence['renderer'],start,end,native['reads'])
bounds=[brackets['start'][1],brackets['end'][0]];assert bounds==stable['boundsUs']
marks={e['name']:e['ts']for e in trace['traceEvents']if(e.get('pid'),e.get('tid'))==(fence['renderer']['pid'],fence['renderer']['tid'])and e['name'].startswith('receiver-call-')}
for i,row in enumerate(seal['markers']['receiverScopes']['rows']):
 lo,hi=[marks[p+str(i)]for p in ('receiver-call-start:','receiver-call-end:')]
 assert start<=lo<=hi<=end and abs((hi-lo)/1000-(row['end']-row['begin']))<.002
 spans.append(dict(name='call:'+row['name'],ts=lo,dur=hi-lo))
base=ns['category']
def category(e):
 tag=e.get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag','')
 if tag in ('blink.mojom.DevToolsSession','blink.mojom.DevToolsAgent'):return -1,'devtools_protocol_scope_not_product_work'
 if e['name'].startswith('call:'):return 5.5,e['name']
 return base(e)
ns['category']=category
waits=intersect(union([[r['cacheTaskEnd']-r['cacheWaitMs']*1000,r['cacheTaskEnd']]for r in fence['segments']]),[bounds])
groups={k:partition(w,spans)for k,w in [('stable',[bounds]),('cache',waits)]}
for k,g in groups.items():assert abs(g['totalMs']-stable['totals'][k]['wallMs'])<.00001
for g in groups.values():assert abs(sum(g['exclusiveMs'].values())-g['totalMs'])<.00001
# Scope totals cannot stand in for savings, and callback residual cannot become native CPU.
synthetic=[dict(name=n,ts=a,dur=b-a)for n,a,b in [('FunctionCall',0,20),('SerializedScriptValueFactory::deserialize',2,12),('MinorGC',4,6),('call:targets.select',13,18),('call:targets.serializeAnimations',15,17)]]
assert partition([[0,20]],synthetic)['exclusiveMs']=={'callback_residual_not_native_self':.005,'deserialize_excluding_gc':.008,'gc':.002,'call:targets.select':.003,'call:targets.serializeAnimations':.002}
assert intersect([[0,30]],[[10,20]])==[[10,20]]
paths=[folder/n for n in names]+[source,pathlib.Path(__file__).resolve()]
patches=union([[e['ts'],e['ts']+e['dur']]for e in spans if e['name']=='call:apply.patch']);
patch_stable=intersect(patches,[bounds]);patch_cache=intersect(patch_stable,waits)
groups['patchStable']=partition(patch_stable,spans);groups['patchCache']=partition(patch_cache,spans)
cpu=read(folder/'cache-task.cpuprofile');windows,anomalies=ns['sample_windows'](cpu,brackets)
groups['patchProgram']=partition(intersect(windows['program'],patch_stable),spans)
assert len(anomalies)==len(stable['timestampAnomalies'])
counts={n:sum(r['name']==n for r in seal['markers']['receiverScopes']['rows'])for n in ['apply.patch','patch.drawables','patch.changedOwn','patch.stableMap','patch.freezeArray','patch.controller']}
assert all(v>0 for v in counts.values()) and len(set(counts.values()))==1,counts
assert abs(sum(e['dur']for e in spans if e['name']=='call:apply.patch')/1000-program['calls']['call:apply.patch']['totalMs'])<.00001
paths.append(folder/'cache-task.cpuprofile');paths.append(pathlib.Path('docs/development/contracts/N08-PATCH-INNER-SCOPES.json').resolve())
result=dict(identity='n08-patch-inner-wall/1',counts=counts,status='PATCH_INNER_STABLE_WALL_AND_PROGRAM_SCOPES_VALIDATED',qualification='NOT_RUN',boundsUs=bounds,groups=groups,checks=['same current thread and clock','excludes profiler startup and stop','wall union matches independent stable analyzer','all exclusive partitions conserve wall duration','synthetic nested GC and serialization subtract without double count','synthetic startup and stop clipping','positive equal stage counts on actual observed stable delta path','patch wall sums match independent receiver analysis','program timestamp anomalies retained identically'],limitations=['Totals are accumulated across the diagnostic window, not one input latency.','Zero duration scopes are below clock resolution, not proven free.','ChangedOwn includes Map construction, insertion and complete changed-entry ownership; exact builtin self costs are not separated.','GC and decoding are explicit trace wall scopes; native instructions and preemption are not separated.','Browser and callback scope overlap does not establish counterfactual savings.','Only first eight inputs have detailed instrumentation; full 120 input budget failure is preserved.'],hashes={str(p):sha(p)for p in paths})
with(folder/'patch-inner-wall-analysis.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps({k:dict(totalMs=g['totalMs'],exclusiveMs=g['exclusiveMs'])for k,g in groups.items()}))
