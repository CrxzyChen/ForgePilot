"""Retain the interrupted ordinary window; never qualify partial throughput."""
import hashlib,json,statistics
from pathlib import Path
base=Path('artifacts/engine-product/N08')
path=base/'studio-engine-profile-prepared-a3Vgyb/capture-4LHeux/result.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
r=read(path);ledger=read(path.parent/'ledger.json')['report']
assert r['status']=='FAIL' and r['cleanupExit']==dict(code=0,signal=None)
assert not r.get('forcedCleanup')
assert r['progress']==dict(status='COLLECTING',frames=3060,nativeTick=3796,runtimeStatus='paused')
overload=r['failedRuntime']['hostScheduleOverload'];assert overload['initialDebtNs']==122267635 and overload['tick']==3796
assert ledger['status']=='COMPLETE' and ledger['closed'] and ledger['omitted']==0 and ledger['failure'] is None
commits=ledger['commits'];clock=ledger['completionClock']['commits'];assert [r['tick'] for r in commits]==list(range(1,3797))==[r['tick'] for r in clock]
tail=[]
for i in range(len(commits)-3,len(commits)):
 gap=(int(clock[i]['completedAtNs'])-int(clock[i-1]['completedAtNs']))/1e6
 sim=commits[i]['simulationMs'];tail.append(dict(tick=commits[i]['tick'],commitGapMs=gap,simulationMs=sim,remainingIntervalMs=gap-sim))
result=dict(identity='n08-pose-dependency-overload/1',decision='ORDINARY_WINDOW_FAILED_NO_ADOPTION',completedDraws=3060,requiredDraws=4200,
    overload=overload,tail=tail,tailSum={k:sum(r[k] for r in tail) for k in ['commitGapMs','simulationMs','remainingIntervalMs']},
    qualification='NOT_RUN',ordinaryAdopted=False,scope='Remaining interval combines all work and waiting outside the current simulation timer; not pure GPU, scheduling or encoding time. Partial draws cannot satisfy full-window qualification.',
    hashes={str(p.resolve()):sha(p) for p in [path,path.parent/'ledger.json',Path(__file__)]})
(base/'pose-dependency-overload-analysis.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(result,indent=2))
