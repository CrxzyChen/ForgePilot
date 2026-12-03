"""Exclusive wall attribution, with explicit native self uncertainty."""
import ast, collections, copy, json, math, pathlib, statistics, sys
source=pathlib.Path('scripts/engine-product/analyze-native-execution-cpu.py').resolve()
tree=ast.parse(source.read_text(encoding='utf8'));ns={}
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),ns)
read,sha,union,intersect,partition=[ns[n] for n in ('read','sha','union','intersect','partition')]
folder=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
raw=read(folder/'result.json');gate=read(gate_path);trace=read(folder/'gpu-service-trace.json');seal=read(folder/'gpu-service-result.json');fence=read(folder/'fence-callback-analysis.json');native=read(folder/'native-message-tasks-analysis.json')
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
for name in ('result.json','gpu-service-trace.json','gpu-service-result.json'):
 assert gate['artifactHashes'][str(folder/name)]==sha(folder/name)
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
thread=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(fence['renderer']['pid'],fence['renderer']['tid'])]
start,end=native['completeWindow'];spans=[e for e in thread if e.get('ph')=='X' and e.get('dur',0)>0 and e['ts']<end and e['ts']+e['dur']>start]
marks={e['name']:e['ts'] for e in thread if e['name'].startswith(('receiver-call-','native-data-'))}
report=seal['markers']['receiverScopes']
def validate(r,ms):
 assert r['identity']=='n08-receiver-native-scopes/1' and r['overflow']==0 and r['retired'] and 0<len(r['rows'])<=2048
 assert len([k for k in ms if k.startswith('receiver-call-')])==len(r['rows'])*2
 offsets=[];out=[]
 for i,row in enumerate(r['rows']):
  lo,hi=[ms[p+str(i)]for p in ('receiver-call-start:','receiver-call-end:')]
  assert not row['failed'] and start<=lo<=hi<=end and abs((hi-lo)/1000-(row['end']-row['begin']))<.002
  offsets.extend([lo-row['begin']*1000,hi-row['end']*1000]);out.append(dict(name='call:'+row['name'],ts=lo,dur=hi-lo))
 assert max(offsets)-min(offsets)<=2
 return out
calls=validate(report,marks);spans+=calls
for r in native['reads']:
 lo,hi=[marks[p+str(r['index'])]for p in ('native-data-start:','native-data-end:')]
 spans.append(dict(name='measured-message-data-getter',ts=lo,dur=hi-lo))
base_category=ns['category']
def category(e):
 tag=e.get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag','')
 if tag in ('blink.mojom.DevToolsSession','blink.mojom.DevToolsAgent'):return -1,'devtools_protocol_scope_not_product_work'
 if e['name'].startswith('call:'):return 5.5,e['name']
 return base_category(e)
ns['category']=category
waits=intersect(union([[s['cacheTaskEnd']-s['cacheWaitMs']*1000,s['cacheTaskEnd']]for s in fence['segments']]),[[start,end]])
whole=partition([[start,end]],spans);cache=partition(waits,spans)
grouped=collections.defaultdict(list)
for e in calls:grouped[e['name']].append(e['dur']/1000)
stats={k:dict(count=len(v),totalMs=sum(v),meanMs=statistics.mean(v),p95Ms=sorted(v)[math.ceil(.95*len(v))-1],maxMs=max(v))for k,v in grouped.items()}
negative=[]
for name,change in [('missing-span',lambda r,m:r['rows'].pop()),('bad-duration',lambda r,m:r['rows'][0].__setitem__('end',r['rows'][0]['end']+10)),('wrong-clock',lambda r,m:m.__setitem__('receiver-call-start:0',0)),('overflow',lambda r,m:r.__setitem__('overflow',1)),('not-retired',lambda r,m:r.__setitem__('retired',False))]:
 r,m=copy.deepcopy(report),copy.deepcopy(marks);change(r,m)
 try:validate(r,m)
 except (AssertionError,KeyError):negative.append(name)
 else:raise AssertionError(name)
synthetic=[dict(name=n,ts=a,dur=b-a)for n,a,b in [('FunctionCall',0,10),('call:outer',1,9),('call:inner',2,8),('SerializedScriptValueFactory::deserialize',3,7),('MinorGC',4,5)]]
assert partition([[0,10]],synthetic)['exclusiveMs']=={'callback_residual_not_native_self':.002,'call:outer':.002,'call:inner':.002,'deserialize_excluding_gc':.003,'gc':.001}
negative.append('nested-calls-decode-gc-exclusive-conservation')
# Preserve callback identities for source-map attribution using the same partition.
detail_code=source.read_text(encoding='utf8').replace("label=category(e)[1];name=e['name']","label=category(e)[1];name=json.dumps(dict(name=e['name'],args=e.get('args',{})),sort_keys=True)")
detail_tree=ast.parse(detail_code);d={}
exec(compile(ast.Module(body=[n for n in detail_tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),d);d['category']=category
details=d['partition'](waits,spans);assert details['exclusiveMs']==cache['exclusiveMs']
details['details']=[dict(r,category='js-callback-scope-not-native-self')for r in details['details']if r['category']=='callback_residual_not_native_self']
details['exclusiveMs']['js-callback-scope-not-native-self']=cache['exclusiveMs'].get('callback_residual_not_native_self',0)
paths=[folder/n for n in ('result.json','gpu-service-trace.json','gpu-service-result.json','fence-callback-analysis.json','native-message-tasks-analysis.json')]+[gate_path,source,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-RECEIVER-NATIVE-SCOPES.json').resolve()]
hashes={str(p):sha(p)for p in paths}
result=dict(identity='n08-receiver-native-scopes-analysis/1',qualification='NOT_RUN',status='CURRENT_EXCLUSIVE_CALL_NATIVE_BROWSER_PARTITION_VALIDATED',windowMs=(end-start)/1000,windowUs=[start,end],renderer=fence['renderer'],calls=stats,cacheWait=cache,window=whole,negativeControls=negative,excludedFences=fence['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],input=raw['measurement']['input'],retirement=raw['retirement'],hashes=hashes,limitations=['Call enclosures include native builtins and preemption; residual is not exact CPU self.','First eight traced inputs plus full120 scalar inputs; diagnostic timing is not ordinary qualification.','Explicit GC and deserialize have priority over innermost call scopes. No double counting.','No CPU profiler is started. DevTools protocol spans are separately classified.','Static source invariants do not independently prove temporal absence of flicker.'])
with (folder/'receiver-native-scopes-analysis.json').open('x',encoding='utf8') as f:json.dump(result,f,indent=2);f.write('\n')
with (folder/'native-wait-partition-analysis.json').open('x',encoding='utf8') as f:json.dump(dict(identity='n08-receiver-scopes-callbacks/1',cacheWaitUnion=details,hashes=hashes),f,indent=2);f.write('\n')
print(json.dumps(dict(windowMs=result['windowMs'],calls=stats,cache=cache['exclusiveMs'],window=whole['exclusiveMs'],controls=negative)))
