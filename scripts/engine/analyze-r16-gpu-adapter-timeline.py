"""Place recorded adapter counters around the existing conservative QPC markers."""
import base64
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
bindings={}


def bind(path,expected=None):
    path=Path(path).resolve()
    with path.open('rb') as stream:digest=hashlib.file_digest(stream,'sha256').hexdigest()
    assert expected is None or digest==expected,str(path)
    bindings[str(path)]=digest
    return path


def read(path):return json.loads(bind(path).read_text(encoding='utf8'))


def phase(timestamp,start,end):
    if timestamp < start*10:return 'before'
    if (start+1)*10 <= timestamp < end*10:return 'inside'
    if timestamp >= (end+1)*10:return 'after'
    return 'boundary-uncertain'


gate_path=Path(sys.argv[1]).resolve();gate=read(gate_path);out=gate_path.parent
assert gate['status']=='PASS' and len(gate['cases'])==4
for path,digest in {**gate['hashes'],**gate['artifactHashes']}.items():bind(path,digest)
adapter_map=read(out/'adapter-map.json')
raw_root=ROOT/'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr'
host=read(raw_root/'result.json');trace=read(raw_root/'trace.json')
probe=bind(raw_root/'probe.mjs').read_text(encoding='utf8')
clock=read(ROOT/'artifacts/engine-functional/r16-native-gpu-clock/run-jm6snxwi/result.json')
clock_raw=ROOT/'artifacts/engine-functional/r16-native-gpu-clock/run-jm6snxwi/raw/native-result.json'
bind(clock_raw,clock['artifactHashes'][str(clock_raw)])
header=read(clock_raw);data=base64.b64decode(header['headerBase64'])
assert header['timestampMode']=='RAW_ORIGINAL_CLOCK'
assert int.from_bytes(data[256:264],'little')==10000000 and int.from_bytes(data[272:276],'little')==1
bridge=read(ROOT/'artifacts/engine-functional/r16-display-present-bridge/run-c10s5jm4/result.json')
assert bridge['status']=='PASS'
starts=[e for e in trace['traceEvents'] if e.get('name')=='r16-measured-start']
ends=[e for e in trace['traceEvents'] if e.get('name')=='r16-measured-end']
assert len(starts)==len(ends)==1
start,end=starts[0],ends[0]
assert start['pid']==end['pid'] and start['tid']==end['tid'] and start['ts']<end['ts']
assert any(p['pid']==start['pid'] and p['type']=='Tab' for p in host['metrics'])
bound=ROOT/'artifacts/engine-functional/r16-gpu-allocation-events/run-39_rdj26/allocation-coverage-raw.json'
coverage=read(bound)
assert coverage['targetPid']==adapter_map['target']['pid']
grouped=defaultdict(list)
for row in coverage['targetRecords']:
    if row['task'] not in [219,223]:continue
    v=row['values'];grouped[(row['task'],str(v['pDxgAdapter']),v['PhysicalAdapterIndex'],v['MemorySegmentGroup'])].append(row)
chains=[]
for chain in adapter_map['counterChains']:
    key=(chain['task'],chain['adapter'],chain['physicalAdapterIndex'],chain['segmentGroup'])
    rows=sorted(grouped[key],key=lambda r:(r['timestamp'],r['index']))
    old,new=('OldUsage','NewUsage') if chain['task']==219 else ('OldCommitment','Commitment')
    assert len(rows)==chain['records'] and rows[0]['values'][old]==chain['firstOld'] and rows[-1]['values'][new]==chain['lastNew']
    phases=Counter(phase(r['timestamp'],start['ts'],end['ts']) for r in rows)
    assert sum(phases.values())==len(rows)
    before=[r for r in rows if phase(r['timestamp'],start['ts'],end['ts'])=='before']
    inside=[r for r in rows if phase(r['timestamp'],start['ts'],end['ts'])=='inside']
    chains.append({**chain,'phaseCounts':dict(phases),'firstUpdateRelativeToStartUs':rows[0]['timestamp']/10-start['ts'],
        'lastUpdateRelativeToStartUs':rows[-1]['timestamp']/10-start['ts'],
        'lastReportedBeforeStart':None if not before else {'index':before[-1]['index'],'value':before[-1]['values'][new]},
        'lastReportedInside':None if not inside else {'index':inside[-1]['index'],'value':inside[-1]['values'][new]},
        'quietRemainderBeforeEndUs':max(0,end['ts']-rows[-1]['timestamp']/10),
        'lastReportedNotDirectBoundaryMeasurement':True})
assert len(chains)==8
assert [phase(t,10,20) for t in [99,100,109,110,199,200,209,210]]==['before','boundary-uncertain','boundary-uncertain','inside','inside','boundary-uncertain','boundary-uncertain','after']
warm=probe.index("report.warm=await sample('warm',120,120)")
info=probe.index("report.gpuInfo=await app.getGPUInfo('complete')")
tracing=probe.index("await command('Tracing.start'")
measured=probe.index("report.measured=await sample('measured',600,600)")
assert warm<info<tracing<measured
bind(__file__)
report={'identity':'r16-gpu-adapter-timeline/1','status':'PASS','qualification':'NOT_RUN',
    'cases':[{'id':name,'status':'PASS'} for name in ['bound-adapter-counter-trace-clock-and-renderer-markers','every-counter-update-classified-with-conservative-boundaries','recorded-probe-order-and-eight-boundary-control-values']],
    'markers':{'start':start,'end':end,'spanUs':end['ts']-start['ts'],'uncertaintyPerMarkerUs':1,'fittedOffset':False},
    'counterChains':chains,
    'probeOrder':['120warmTicks-and-callbacks','WPR-CAPTURING','complete-GPU-info-request','warm-process-sample-and-capturePage','Chromium-trace-start','measured600Ticks-and-callbacks'],
    'interpretation':'The recorded Intel usage/commitment rise starts before the measured marker and ends about0.53seconds after it,followed by about9.97seconds without further Intel counter updates. CompleteGPUInfo occurred between warm sampling and measured tracing,but call start/end were not timestamped here. Temporal order is not proof that this API caused the allocations. Do not attribute this historical initialization-shaped activity to a current sustained leak or add these counters to processRSS.',
    'limits':'Historical trace predates later product fixes. Counter data is not a current lifecycle qualification; original84.30859375MiBFAIL remains. A stable reported counter does not prove no private-heap growth. Two adapters have no unique host name and remain unnamed in the source map; all8used counterchains have explicit identity matches.',
    'bindings':bindings}
path=out/'adapter-timeline-analysis.json';path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'analysis':str(path),'cases':len(report['cases']),'bindings':len(bindings),'markerSpanUs':report['markers']['spanUs'],'boundaryUncertainEvents':sum(r['phaseCounts'].get('boundary-uncertain',0) for r in chains)}))
