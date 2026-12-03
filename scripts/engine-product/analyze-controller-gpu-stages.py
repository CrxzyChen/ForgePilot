"""Validate sequential GPU deformation/gather queries against ordinary all120 input evidence."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def stats(values):
    a=sorted(values)
    return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else dict(samples=0)


def finite(v):
    return isinstance(v,(int,float)) and math.isfinite(v)


def analyze(trace):
    assert trace['overflow']==0
    gpu=trace['gpu'];assert gpu['version']=='n08-controller-gpu-stages/1'
    fences={r[2]:r[1] for r in trace['rows'] if r[0]==1}
    assert len(fences)==trace['candidates']
    stages={}
    for name in ['deformation','gather']:
        stage=gpu[name]
        assert stage['version']=='n08-controller-gpu-timeline/1' and stage['status']=='MEASURED'
        assert not stage['errors'] and stage['live']==0 and stage['created']==stage['deleted']==len(stage['rows'])
        assert 0<len(stage['rows'])<=1024
        seen=set();measured=[];pending=[]
        for index,row in enumerate(stage['rows']):
            assert row['ordinal']==index+1 and row['status'] in ['MEASURED','PENDING','CANCELED']
            assert row['outputs']==128 and row['chunks']==1 and row['outputBytes']==row['firstGatherBytes']==3145728
            assert finite(row['beginMs']) and finite(row['endMs']) and 0<=row['beginMs']<=row['endMs']
            assert row['fenceId'] in fences and row['fenceId'] not in seen and row['endMs']<=fences[row['fenceId']]
            seen.add(row['fenceId'])
            if row['status']=='MEASURED':
                assert finite(row['nanoseconds']) and row['nanoseconds']>=0
                assert finite(row['resultAtMs']) and row['resultAtMs']>=row['endMs']
                measured.append(row)
            else:
                assert 'nanoseconds' not in row
                pending.append(row)
        assert measured
        stages[name]=dict(queries={k:stage[k] for k in ['created','deleted','live','availabilityChecks']},
            measured=len(measured),pending=pending,gpuMs=stats([r['nanoseconds']/1e6 for r in measured]),
            hostSubmissionMs=stats([r['endMs']-r['beginMs'] for r in stage['rows']]))
    first,second=gpu['deformation']['rows'],gpu['gather']['rows']
    assert len(first)==len(second)
    pairs=[]
    for a,b in zip(first,second):
        assert a['ordinal']==b['ordinal'] and a['fenceId']==b['fenceId']
        assert a['endMs']<=b['beginMs']
        if a['status']==b['status']=='MEASURED':
            pairs.append(dict(fenceId=a['fenceId'],deformationGpuMs=a['nanoseconds']/1e6,gatherGpuMs=b['nanoseconds']/1e6,
                deformationHostMs=a['endMs']-a['beginMs'],gatherHostMs=b['endMs']-b['beginMs']))
    assert pairs
    return dict(stages=stages,pairedMeasured=len(pairs),pairs=pairs)


path=pathlib.Path(sys.argv[1]).resolve();raw=json.loads(path.read_text(encoding='utf8'))
latency_path=path.parent/'input-latency-analysis.json';latency=json.loads(latency_path.read_text(encoding='utf8'))
stage_path=path.parent/'input-tail-stage-analysis.json';stage=json.loads(stage_path.read_text(encoding='utf8'))
assert latency['status']=='COLLECTION_VALIDATED' and latency['upperBoundMs']['samples']==120
assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3
for result in [latency,stage]:
    for p,expected in result['hashes'].items():
        assert sha(p)==expected,p
trace=raw['presentationInputTrace'];result=analyze(trace)
controls=[
 ('overflow',lambda t:t.__setitem__('overflow',1)),
 ('stage-unavailable',lambda t:t['gpu']['gather'].__setitem__('status','UNAVAILABLE')),
 ('live-query',lambda t:t['gpu']['deformation'].__setitem__('live',1)),
 ('query-leak',lambda t:t['gpu']['gather'].__setitem__('deleted',0)),
 ('wrong-work',lambda t:t['gpu']['gather']['rows'][0].__setitem__('outputs',127)),
 ('wrong-fence',lambda t:t['gpu']['gather']['rows'][0].__setitem__('fenceId',999999)),
 ('unpaired-query',lambda t:(t['gpu']['gather']['rows'].pop(),t['gpu']['gather'].__setitem__('created',len(t['gpu']['gather']['rows'])),t['gpu']['gather'].__setitem__('deleted',len(t['gpu']['gather']['rows'])))),
 ('overlapping-host-intervals',lambda t:t['gpu']['gather']['rows'][0].__setitem__('beginMs',t['gpu']['deformation']['rows'][0]['beginMs']-1)),
 ('negative-gpu',lambda t:t['gpu']['deformation']['rows'][0].__setitem__('nanoseconds',-1)),
 ('pending-with-result',lambda t:t['gpu']['gather']['rows'][0].__setitem__('status','PENDING')),
]
negative=[]
for name,mutate in controls:
    corrupted=copy.deepcopy(trace);mutate(corrupted)
    try:analyze(corrupted)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
files=[path,latency_path,stage_path,pathlib.Path(__file__),pathlib.Path('scripts/engine-product/controller-gpu-stage-observer.ts'),pathlib.Path('scripts/engine-product/controller-gpu-timeline-observer.ts'),pathlib.Path('docs/development/contracts/N08-CONTROLLER-GPU-STAGES.json')]
record=dict(identity='n08-controller-gpu-stages-analysis/1',status='MEASURED_NOT_QUALIFIED',raw=str(path),inputP95Ms=latency['upperBoundMs']['p95'],inputBudget=latency['budget'],
    negativeControls=negative,**result,limitations=['Two sequential queries add diagnostic overhead. GPU intervals include GPU scheduling inside their brackets; not pure shader or transfer duration.',
    'Host submission and GPU elapsed use different intervals/clocks. Do not subtract them, add quantiles or infer final machine instructions.',
    'First gather includes staging allocation if needed. One-chunk128output mixed fixture only. Not complete frame, default-path input or physical scanout qualification.'],hashes={str(p.resolve()):sha(p) for p in files})
out=path.parent/'controller-gpu-stages-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:v for k,v in record.items() if k not in ['pairs','hashes']}))
