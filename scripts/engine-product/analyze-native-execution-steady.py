"""Keep profiler startup explicit and supplement with the bracketed stable window."""
import ast, copy, hashlib, json, pathlib, sys
root=pathlib.Path.cwd();source=root/'scripts/engine-product/analyze-native-execution-cpu.py'
# Reuse the validated pure functions without running the previous CLI or rewriting its output.
tree=ast.parse(source.read_text(encoding='utf8'));pure=ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[])
ns={};exec(compile(pure,str(source),'exec'),ns)
folder=pathlib.Path(sys.argv[1]).resolve();read=ns['read'];sha=ns['sha'];union=ns['union'];intersect=ns['intersect'];partition=ns['partition']
original=read(folder/'native-execution-cpu-analysis.json')
for p,h in original['hashes'].items(): assert sha(p)==h,p
trace=read(folder/'gpu-service-trace.json');cpu=read(folder/'cache-task.cpuprofile');fence=read(folder/'fence-callback-analysis.json');native=read(folder/'native-message-tasks-analysis.json')
start,end=original['windowUs'];spans,brackets=ns['spans_for'](trace,original['renderer'],start,end,native['reads'])
base_category=ns['category']
def category(e):
    tag=e.get('args',{}).get('chrome_mojo_event_info',{}).get('mojo_interface_tag','')
    if tag in ('blink.mojom.DevToolsSession','blink.mojom.DevToolsAgent'): return -1,'devtools_protocol_scope_not_product_work'
    return base_category(e)
ns['category']=category
windows,anomalies=ns['sample_windows'](cpu,brackets)
waits=union([[s['cacheTaskEnd']-s['cacheWaitMs']*1000,s['cacheTaskEnd']] for s in fence['segments']])
stable=[[brackets['start'][1],brackets['end'][0]]];assert start<=stable[0][0]<stable[0][1]<=end
program=intersect(windows['program'],waits);stable_waits=intersect(waits,stable)
groups={name:partition(intersect(intersect(ws,waits),stable),spans) for name,ws in windows.items()}
whole_program=partition(program,spans);whole_cache=partition(waits,spans)
assert abs(whole_program['totalMs']-original['groups']['program']['totalMs'])<.00001
protocol=[e for e in spans if category(e)[0]==-1]
assert protocol
startup=[e for e in protocol if brackets['start'][0]<=e['ts'] and e['ts']+e['dur']<=brackets['start'][1]]
assert startup
longest=max(startup,key=lambda e:e['dur']);assert longest['dur']>100000
controls=[]
# The explicit tag, not generic mojo dispatch or message size, establishes this scope.
fake=dict(name='Receive mojo message',ts=0,dur=10,args={'chrome_mojo_event_info':{'mojo_interface_tag':'blink.mojom.DevToolsSession'}})
assert partition([[0,10]],[fake])['exclusiveMs']=={'devtools_protocol_scope_not_product_work':.01};controls.append('explicit-devtools-tag')
wrong=copy.deepcopy(fake);wrong['args']['chrome_mojo_event_info']['mojo_interface_tag']='application';assert category(wrong)[1]=='dispatch_residual';controls.append('application-message-not-devtools')
nested=[fake,dict(name='FunctionCall',ts=2,dur=5),dict(name='MinorGC',ts=3,dur=1)]
assert partition([[0,10]],nested)['exclusiveMs']=={'devtools_protocol_scope_not_product_work':.01};controls.append('protocol-children-not-double-counted')
assert intersect([[0,20]],[[5,15]])==[[5,15]];controls.append('stable-cohort-clipping')
record=dict(identity='n08-native-execution-steady/1',status='DEVTOOLS_SCOPE_EXPLICIT_AND_STABLE_SUPPLEMENT_VALIDATED',qualification='NOT_RUN',original=str(folder/'native-execution-cpu-analysis.json'),originalProgram=whole_program,originalCache=whole_cache,stableBoundsUs=stable[0],stableDurationMs=(stable[0][1]-stable[0][0])/1000,stableGroups=groups,stableCache=partition(stable_waits,spans),stableWindow=partition(stable,spans),profilerStartupDevToolsSpan=longest,controls=controls,limitations=['Original untrimmed results are retained. Stable supplement starts after Profiler.start acknowledgement and stops before Profiler.stop; it is a different explicit cohort, not replacement qualification.','DevTools interface tag proves diagnostic protocol scope. Its longest span falls inside the Profiler.start bracket; this strongly identifies profiler startup overhead, not a product stall.','CPU weights and wall trace scopes are estimates of overlap; stable scopes still contain sampling/observer overhead. Callback residual is not proven native self CPU.','Program samples do not encompass all native execution: getter or JavaScript samples can overlap deserialize. Compare the complete exclusive wall partition too.'],hashes={str(p):sha(p) for p in [folder/'native-execution-cpu-analysis.json',folder/'gpu-service-trace.json',folder/'cache-task.cpuprofile',folder/'fence-callback-analysis.json',folder/'native-message-tasks-analysis.json',source,pathlib.Path(__file__).resolve()]})
out=folder/'native-execution-steady-analysis.json'
with out.open('x',encoding='utf8') as f: json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),startupMs=longest['dur']/1000,stableDurationMs=record['stableDurationMs'],program=groups['program']['exclusiveMs'],cache=record['stableCache']['exclusiveMs'])))
