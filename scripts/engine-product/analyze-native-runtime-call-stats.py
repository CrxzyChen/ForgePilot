"""Category availability is not counter coverage: report absent counters explicitly."""
import copy,hashlib,json,pathlib,sys
folder=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw=read(folder/'result.json');gate=read(gate_path);trace=read(folder/'gpu-service-trace.json');config=read(folder/'gpu-service-config.json');seal=read(folder/'gpu-service-result.json')
def validate(r,c,s):
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
    assert 'cacheTaskCpu' not in r
    assert {'v8','disabled-by-default-v8.runtime_stats'}<=set(c['categories'])<=set(c['available'])
    assert s['status']=='SEALED' and not s['dataLossOccurred'] and s['markers']['inputs']==8 and s['markers']['restoredMessageData']
    assert 0<s['bytes']<=33554432 and len(s['usage'])<=64 and all(0<=x['percentFull']<.95 for x in s['usage'])
validate(raw,config,seal)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for name in ('result.json','gpu-service-trace.json','gpu-service-config.json','gpu-service-result.json'):assert gate['artifactHashes'][str(folder/name)]==sha(folder/name)
marks=[e for e in trace['traceEvents'] if e['name']=='n08-service-start'];assert len(marks)==1
first=marks[0];thread=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(first['pid'],first['tid'])]
last=[e for e in thread if e['name']=='n08-service-end'];assert len(last)==1 and first['ts']<last[0]['ts']
calls=[e for e in thread if e['name']=='v8.callFunction' and e['ph']=='X'];assert calls
counters=[e for e in trace['traceEvents'] if 'runtime-call-stats' in json.dumps(e)]
assert not counters,'Counter coverage now exists: inspect and add an explicit scoped counter decoder before claiming attribution.'
negative=[]
for name,edit in [('missing-category',lambda r,c,s:c['categories'].remove('disabled-by-default-v8.runtime_stats')),('trace-loss',lambda r,c,s:s.__setitem__('dataLossOccurred',True)),('profiler-enabled',lambda r,c,s:r.__setitem__('cacheTaskCpu',{})),('incomplete-inputs',lambda r,c,s:r['inputs'].pop())]:
    r,c,s=copy.deepcopy(raw),copy.deepcopy(config),copy.deepcopy(seal);edit(r,c,s)
    try:validate(r,c,s)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
contract=pathlib.Path('docs/development/contracts/N08-NATIVE-RUNTIME-CALL-STATS.json').resolve()
record=dict(identity='n08-native-runtime-call-stats-analysis/1',status='TRACE_CAPTURE_VALID_COUNTER_ATTRIBUTION_UNAVAILABLE',qualification='NOT_RUN',counterAttribution='NOT_AVAILABLE',requestedCategories=config['categories'],counterRecords=len(counters),renderer=dict(pid=first['pid'],tid=first['tid']),rendererV8CallFunctionSpans=len(calls),traceWindowMs=(last[0]['ts']-first['ts'])/1000,input=raw['measurement']['input'],retirement=raw['retirement'],negativeControls=negative,limitations=['Installed Electron lists and accepts runtime_stats category but this capture emitted no runtime-call-stats fields on any thread. Absence is not zero builtin cost. Build/configuration cause is not established.','V8 callFunction spans establish tracing activity, not per-builtin counter coverage. No CPU Profiler commands were added.','Full120diagnostic inputP95 is retained but cannot establish unprofiled improvement or complete N08qualification.'],references=['https://chromium.googlesource.com/v8/v8/+/main/docs/trace.md'],hashes={str(p):sha(p) for p in [folder/'result.json',folder/'gpu-service-trace.json',folder/'gpu-service-config.json',folder/'gpu-service-result.json',gate_path,contract,pathlib.Path(__file__).resolve()]})
out=folder/'native-runtime-call-stats-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),status=record['status'],counterRecords=0,v8Calls=len(calls),negativeControls=len(negative))))
