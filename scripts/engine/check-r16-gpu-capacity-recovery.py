"""Independent query bytes, capacity, generation joins and original journey audit."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import struct
import tempfile
import zlib
from r16_gpu_close_audit import original_profile_audit

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()


def timestamps(rows, period):
    assert isinstance(period, (int,float)) and math.isfinite(period) and period>0
    previous = None
    nonzero = False
    for row in rows:
        a,b = row['rawStart'],row['rawEnd']
        assert isinstance(a,str) and isinstance(b,str) and a.isdecimal() and b.isdecimal()
        a,b = int(a),int(b)
        assert 0 <= a <= b < 2**64
        if previous is not None: assert a >= previous
        previous = b
        nonzero |= b > 0
        assert math.isclose(row['renderPassMs'],(b-a)*period/1e6,rel_tol=1e-12,abs_tol=1e-12)
    assert nonzero


def capacity_case(value):
    count = value['capacity']
    assert count in [1,2048,3600] and value['submittedPasses']==count+1
    gpu = value['report']
    assert gpu['status']=='INCOMPLETE' and gpu['reason']=='CAPACITY_OR_UNPRESENTED_SUBMISSION'
    assert gpu['capacity']==gpu['queryPairs']==count and gpu['omittedSubmissions']==1 and gpu['scopeErrors']==[]
    rows=gpu['samples']; assert len(rows)==count
    assert gpu['readback']=='AFTER_WINDOW_LOOP' and 0<=gpu['observerMs']<=500
    for index,row in enumerate(rows):
        assert row['presentSubmitted'] is False and row['deviceGeneration']==1
        assert row['observation']==dict(id=f'offscreen-capacity:{count}:{index}',deviceGeneration=1,
            scopeEpoch=1,tick=index,source='explicit-offscreen-fixture',projectId='gpu-capacity-probe')
    timestamps(rows,gpu['timestampPeriodNs'])


def recovery_case(raw):
    ended=[r for r in raw['trace'] if r['stage']=='window-loop-ended']; assert len(ended)==1
    details=ended[0]['details']; assert details['failure'] is None
    cpu,gpu=details['completeFrameTimings'],details['gpuFrameTimings']
    original_profile_audit()(cpu,True)
    assert cpu['unretainedUnsampled']['presentations']==0
    assert gpu['status']=='INCOMPLETE' and gpu['scopeErrors']==[] and gpu['omittedSubmissions']==0
    assert len(gpu['lostSegments'])==1
    lost=gpu['lostSegments'][0]
    assert lost['status']=='INCOMPLETE' and lost['reason']=='DEVICE_GENERATION_LOST_BEFORE_READBACK'
    assert lost['timestampPeriodNs'] is None and lost['omittedSubmissions']==0
    old,new=lost['samples'],gpu['samples']
    assert len(old)==lost['queryPairs']>0 and len(new)==gpu['queryPairs']>0
    assert lost['capacity']==gpu['capacity']==3600
    for row in old:
        assert row['rawStart'] is row['rawEnd'] is row['renderPassMs'] is None
        assert row['presentSubmitted'] is True and row['deviceGeneration']==1
    for row in new: assert row['presentSubmitted'] is True and row['deviceGeneration']==2
    timestamps(new,gpu['timestampPeriodNs'])
    events=[r for r in raw['trace'] if r['stage']=='present-submitted']
    def index(rows, observation):
        result={}
        for row in rows:
            item=observation(row); identity=item['id']
            assert isinstance(identity,str) and identity and identity not in result
            result[identity]=row
        return result
    by_cpu=index(cpu['rows'],lambda r:r['observation'])
    by_event=index(events,lambda r:r['details']['observation'])
    by_gpu=index(old+new,lambda r:r['observation'])
    assert by_cpu.keys()==by_event.keys()==by_gpu.keys()
    for identity,row in by_gpu.items():
        observed=row['observation']; c,e=by_cpu[identity],by_event[identity]
        assert observed==c['observation']==e['details']['observation']
        assert observed['deviceGeneration']==row['deviceGeneration']==c['deviceGeneration']
        assert observed['source']==c['source'] and observed['scopeEpoch']==c['scopeEpoch']
        assert observed['tick']==c['tick']==e['tick']
    assert {r['deviceGeneration'] for r in cpu['rows']}=={1,2}
    assert sum(r['deviceGeneration']==1 and r['sampled'] for r in cpu['rows'])==60
    assert max(by_event[r['observation']['id']]['sequence'] for r in old)<min(by_event[r['observation']['id']]['sequence'] for r in new)
    assert cpu['boundaries']['device-lost']==1 and cpu['boundaries']['device-recovery-completed']==1
    assert 0<=raw['close']['close']['completedMs']<=2000
    return dict(lostQueries=len(old),currentQueries=len(new),completeIdentityJoins=len(by_gpu),
        closeMs=raw['close']['close']['completedMs'],inputP95Ms=raw['p95UpperBoundMs'],
        lostRawTimestamps='NOT_AVAILABLE',overallGpuStatus='INCOMPLETE')


cap_path=ROOT/'artifacts/engine-functional/r16-gpu-capacity/run-zc2qko2a/result.json'
rec_path=ROOT/'artifacts/engine-functional/r16-gpu-live-recovery/run-w1mt05x7/result.json'
cap,rec=read(cap_path),read(rec_path)
assert cap['status']=='PASS_SCOPED_GPU_CAPACITY' and rec['status']=='COLLECTED_SCOPED_RECOVERY'
assert cap['changedInputs']==rec['changedInputs']==[] and rec['hardwareBefore']==rec['hardwareAfter']
hashes={}
for gate in [cap,rec]:
    for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
        assert digest(p)==h,p
        hashes[p]=h
assert [c['mode'] for c in cap['cases']]==['1','2048','3600']
for case in cap['cases']:
    assert case['exit']==0 and case['status']=='PASS' and case['stderr']==''
    assert json.loads(case['stdout'])==case['report']
    capacity_case(case['report'])
folder=Path(rec['destination']); raw=read(folder/'result.json')
assert rec['injection']=={'AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME':'60'}
launch=read(folder/'player-launch.json')
assert launch['actual']==launch['original']+['--profile-frames','3600'] and launch['mode']=='on'
summary=recovery_case(raw)

# Execute the unchanged original per-journey assertions. Its separate three-run
# suite count is not claimed by this deliberately single recovery control.
original=Path('scripts/engine/check-r16-player-input-latency-evidence.py')
syntax=ast.parse(original.read_text(encoding='utf8'))
pixel=next(n for n in syntax.body if isinstance(n,ast.FunctionDef) and n.name=='pixels')
exec(compile(ast.Module(body=[pixel],type_ignores=[]),str(original),'exec'))
body=next(n.body for n in syntax.body if isinstance(n,ast.Try))
start=next(i for i,n in enumerate(body) if isinstance(n,ast.Assign) and ast.unparse(n.targets[0])=='(p95s, maxima, identities, scales)')
assert isinstance(body[start+1],ast.For)
receipt={'cases':[{'details':dict(repetition=0,qualification='NOT_RUN',destination=str(folder),dpi=1,
    actions=20,p95UpperBoundMs=raw['p95UpperBoundMs'])}]}
bound={Path(p).resolve() for p in rec['artifactHashes']}
contract=read(ROOT/'docs/design/R16-MEASUREMENT-CONTRACT.json')
audit_scope=dict(globals())
exec(compile(ast.Module(body=body[start:start+2],type_ignores=[]),str(original),'exec'),audit_scope)
assert len(audit_scope['identities'])==1 and audit_scope['scales']=={1} and len(raw['actions'])==20

negatives=[]
for label in ['measured','missing-lost','reused-id','fabricated-old-zero','new-wrong-generation','missing-query']:
    altered=copy.deepcopy(raw)
    gpu=next(r for r in altered['trace'] if r['stage']=='window-loop-ended')['details']['gpuFrameTimings']
    if label=='measured':gpu['status']='MEASURED'
    elif label=='missing-lost':gpu['lostSegments']=[]
    elif label=='reused-id':gpu['lostSegments'][0]['samples'][0]['observation']['id']=gpu['samples'][0]['observation']['id']
    elif label=='fabricated-old-zero':gpu['lostSegments'][0]['samples'][0]['rawStart']='0'
    elif label=='new-wrong-generation':gpu['samples'][0]['deviceGeneration']=1
    elif label=='missing-query':gpu['samples'].pop()
    try:recovery_case(altered)
    except (AssertionError,KeyError,TypeError):negatives.append(label)
    else:raise AssertionError('CORRUPTION_ACCEPTED:'+label)
for label in ['false-capacity-pass','hide-overflow','wrong-boundary-id','missing-raw','invalid-period']:
    altered=copy.deepcopy(cap['cases'][-1]['report']); gpu=altered['report']
    if label=='false-capacity-pass':gpu['status']='MEASURED'
    elif label=='hide-overflow':gpu['omittedSubmissions']=0
    elif label=='wrong-boundary-id':gpu['samples'][2048]['observation']['id']=gpu['samples'][2047]['observation']['id']
    elif label=='missing-raw':gpu['samples'][2048]['rawEnd']=None
    elif label=='invalid-period':gpu['timestampPeriodNs']=float('nan')
    try:capacity_case(altered)
    except (AssertionError,KeyError,TypeError):negatives.append(label)
    else:raise AssertionError('CORRUPTION_ACCEPTED:'+label)
base=ROOT/'artifacts/engine-functional/r16-gpu-capacity-recovery'
base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='audit-',dir=base))
for p in [cap_path,rec_path,Path(__file__),original,ROOT/'docs/design/R16-MEASUREMENT-CONTRACT.json']:
    hashes[str(p.resolve())]=digest(p)
report=dict(identity='r16-gpu-capacity-recovery-evidence/1',status='PASS_SCOPED_CAPACITY_AND_RECOVERY',hashes=hashes,
    capacity=[dict(count=c['report']['capacity'],pairs=c['report']['report']['queryPairs'],omitted=1,
        observerMs=c['report']['report']['observerMs'],presentation='NOT_RUN_OFFSCREEN') for c in cap['cases']],
    recovery=summary,corruptionControls=negatives,
    originalAssertions=dict(source=str(original),lines=[body[start].lineno,body[start+1].end_lineno],journeys=1,threeJourneySuite='NOT_RUN'),
    scope='Real query capacity and explicit lost/new device-generation accounting plus original input/pixel/audio/user-close assertions. INCOMPLETE timing selections stay incomplete; no full R16/performance/Studio/compositor qualification.',
    qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
(out/'record.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out/'record.json'),status=report['status'],recovery=summary,corruptions=len(negatives))),flush=True)
