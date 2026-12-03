"""Keep functional success separate from the predeclared promotion decision."""
from pathlib import Path
import copy,hashlib,json,math

ROOT=Path.cwd();BASE=ROOT/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def measure(a,b):
    rates=[]
    for index,r in enumerate([a,b]):
        assert r['status']=='PASS' and r['sourcePreserved']
        assert r['exit']==dict(code=0,signal=None) and r['retirement']==dict(checked=11,alive=[])
        assert len(r['negativeControls'])==12 and len(set(r['negativeControls']))==12
        assert r['cpuChecks']['status']=='PASS' and len(r['cpuChecks']['cases'])==15
        assert all(c['status']=='PASS' for c in r['cpuChecks']['cases'])
        assert r['glAttributes']['preserveDrawingBuffer'] and not r['glAttributes']['desynchronized']
        assert r['ledger']['report']['status']=='COMPLETE'
        assert len(r['runningProcesses']['nativeIdentities'])==1 and '--run-loop' in r['runningProcesses']['nativeIdentities'][0]['args']
        assert r['cpuAfter']['enabled']==bool(index)
        assert r['measurement']['drawCallbacks']==4200 and r['draws']['failedDraws']==0
        rows=r['draws']['frames'];assert len(rows)==4200
        times=[v['drawStartMs'] for v in rows]
        assert all(math.isfinite(v) for v in times) and all(x<y for x,y in zip(times,times[1:]))
        rates.append(3600e3/(times[4199]-times[599]))
    assert a['measurement']['profile']==b['measurement']['profile']
    work=b['cpuAfter']['work'];assert work['attempts']==work['prepared']+work['failed'] and work['failed']==0
    assert work['consumed']>0 and work['prepared']==work['consumed']+work['discarded']+(work['retainedRequests']>0)
    assert 0<=work['retainedRequests']<=128 and work['jointCornerTransforms']>0
    gain=rates[1]/rates[0]-1
    return dict(baselineSuccessfulCallbacksPerSecond=rates[0],candidateSuccessfulCallbacksPerSecond=rates[1],
        relativeGain=gain,requiredGain=.05,decision='ELIGIBLE_FOR_INPUT_ABBA' if gain>=.05 else 'REJECT_INSUFFICIENT_WINDOW_BENEFIT',
        work=work,scope='3600 consecutive successful EngineViewport CPU callbacks after600warm; includes explicit pixel reuse. Not physical presents or GPU frame completion.')

if __name__=='__main__':
    paths=[BASE/'studio-engine-profile-prepared-gHR0TC/capture-rY9xKJ/result.json',BASE/'studio-engine-profile-prepared-NfNmbv/capture-6yU7ix/result.json']
    a,b=map(read,paths);result=measure(a,b)
    mutations=[('missing-frame',lambda r:r['draws']['frames'].pop()),('reversed-time',lambda r:r['draws']['frames'][650].update(drawStartMs=0)),
        ('lost-process',lambda r:r['retirement']['alive'].append(1)),('lost-negative',lambda r:r['negativeControls'].pop()),
        ('lost-check',lambda r:r['cpuChecks']['cases'].pop()),('unsafe-context',lambda r:r['glAttributes'].update(desynchronized=True)),
        ('zero-use',lambda r:r['cpuAfter']['work'].update(consumed=0)),('unbounded-cache',lambda r:r['cpuAfter']['work'].update(retainedRequests=129)),
        ('unbalanced-work',lambda r:r['cpuAfter']['work'].update(prepared=1)),('wrong-arm',lambda r:r['cpuAfter'].update(enabled=False))]
    rejected=[]
    for name,mutate in mutations:
        changed=copy.deepcopy(b);mutate(changed)
        try:measure(a,changed)
        except AssertionError:rejected.append(name)
        else:raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result.update(identity='n08-cpu-preparation-analysis/1',status='ANALYZED',negativeControls=rejected,
        productionAdopted=False,inputQualification='NOT_RUN_WINDOW_BENEFIT_REJECTED',measurements=[a['measurement'],b['measurement']],
        hashes={str(p.resolve()):sha(p) for p in [Path(__file__),*paths,ROOT/'docs/development/contracts/N08-CPU-PREPARATION-AHEAD.json']})
    path=BASE/'cpu-preparation-analysis.json';assert not path.exists();path.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(path),decision=result['decision'],relativeGain=result['relativeGain'],negativeControls=len(rejected))))
