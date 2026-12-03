"""Partition sampled program weights within the same stable React/call scopes."""
import ast,copy,json,pathlib,sys
source=pathlib.Path('scripts/engine-product/analyze-native-execution-cpu.py').resolve();tree=ast.parse(source.read_text(encoding='utf8'));ns={}
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),ns)
read,sha,union,intersect,partition=[ns[n]for n in ('read','sha','union','intersect','partition')]
folder=pathlib.Path(sys.argv[1]).resolve();stable=read(folder/'react-stable-cpu-analysis.json');native=read(folder/'native-message-tasks-analysis.json');fence=read(folder/'fence-callback-analysis.json');trace=read(folder/'gpu-service-trace.json');cpu=read(folder/'cache-task.cpuprofile');seal=read(folder/'gpu-service-result.json');scopes=read(folder/'receiver-native-scopes-analysis.json')
for report in (stable,native,fence,scopes):
 for p,h in report['hashes'].items():assert sha(p)==h,p
start,end=native['completeWindow'];spans,brackets=ns['spans_for'](trace,fence['renderer'],start,end,native['reads']);windows,anomalies=ns['sample_windows'](cpu,brackets)
assert stable['boundsUs']==[brackets['start'][1],brackets['end'][0]] and len(anomalies)==len(stable['timestampAnomalies'])
thread=[e for e in trace['traceEvents']if(e.get('pid'),e.get('tid'))==(fence['renderer']['pid'],fence['renderer']['tid'])];marks={e['name']:e['ts']for e in thread if e['name'].startswith('receiver-call-')}
rows=seal['markers']['receiverScopes']['rows'];counts={}
for i,r in enumerate(rows):
 lo,hi=[marks[p+str(i)]for p in ('receiver-call-start:','receiver-call-end:')];assert start<=lo<=hi<=end and abs((hi-lo)/1000-(r['end']-r['begin']))<.002
 spans.append(dict(name='call:'+r['name'],ts=lo,dur=hi-lo));counts[r['name']]=counts.get(r['name'],0)+1
names=['targets.select','targets.serializeObjects','targets.serializeAnimations','targets.serializeModels']
assert all(counts.get(n,0)>0 for n in names)and len({counts[n]for n in names})==1
base=ns['category']
def category(e):
 tag=e.get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag','')
 if tag in ('blink.mojom.DevToolsSession','blink.mojom.DevToolsAgent'):return -1,'devtools_protocol_scope_not_product_work'
 if e['name'].startswith('call:'):return 5.5,e['name']
 return base(e)
ns['category']=category
stable_window=[stable['boundsUs']];react=intersect(union([[r['start'],r['end']]for r in stable['callbacks']]),stable_window);waits=intersect(union([[r['cacheTaskEnd']-r['cacheWaitMs']*1000,r['cacheTaskEnd']]for r in fence['segments']]),stable_window)
program=intersect(windows['program'],stable_window);program_react=intersect(program,react);program_cache=intersect(program,waits);program_react_cache=intersect(program_react,waits)
groups={name:partition(w,spans)for name,w in [('programStable',program),('programReact',program_react),('programCache',program_cache),('programReactCache',program_react_cache),('allReact',react),('allReactCache',intersect(react,waits))]}
expected=next(r for r in stable['rankedReactSelf']if r['source']=='(program)')['weightsMs'];assert abs(groups['programReact']['totalMs']-expected['react'])<.00001 and abs(groups['programReactCache']['totalMs']-expected['reactCache'])<.00001
for name,group in groups.items():assert abs(sum(group['exclusiveMs'].values())-group['totalMs'])<.00001,name
checks=['exact current thread and performance-mark clocks','selection and three serialization scopes all observed in equal counts','program weights match independent stable source-map analyzer','all partitions conserve unioned weights','startup and stop excluded by explicit brackets']
synthetic=[dict(name=n,ts=a,dur=b-a)for n,a,b in [('FunctionCall',0,10),('call:targets.select',1,9),('call:targets.serializeAnimations',3,7),('MinorGC',4,5)]]
assert partition([[0,10]],synthetic)['exclusiveMs']=={'callback_residual_not_native_self':.002,'call:targets.select':.004,'call:targets.serializeAnimations':.003,'gc':.001};checks.append('nested serialization GC excluded without double counting')
paths=[folder/n for n in ('react-stable-cpu-analysis.json','native-message-tasks-analysis.json','fence-callback-analysis.json','receiver-native-scopes-analysis.json','gpu-service-trace.json','gpu-service-result.json','cache-task.cpuprofile')]+[source,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-RESOURCE-SERIALIZATION-SCOPES.json').resolve()]
r=dict(identity='n08-resource-program-scopes/1',status='STABLE_PROGRAM_RESOURCE_SERIALIZATION_OVERLAP_VALIDATED',qualification='NOT_RUN',stableBoundsUs=stable['boundsUs'],counts=counts,groups=groups,checks=checks,anomalies=anomalies,limitations=['Program weights overlapping explicit calls identify wall scope, not exact native self CPU.','Serialization enclosures include iterator expansion and model sorting where present; allocation/GC is subtracted only when explicit trace scopes exist.','Original full profile and all input failures remain; stable supplementary cohorts are not ordinary performance qualification.'],hashes={str(p):sha(p)for p in paths})
with(folder/'resource-program-scopes-analysis.json').open('x',encoding='utf8')as f:json.dump(r,f,indent=2);f.write('\n')
print(json.dumps(dict(counts=counts,groups={k:dict(totalMs=v['totalMs'],exclusiveMs=v['exclusiveMs'])for k,v in groups.items()})))
