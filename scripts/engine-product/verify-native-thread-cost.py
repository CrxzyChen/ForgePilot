"""Verify the new bounded diagnostic evidence after board synchronization."""
from pathlib import Path
import hashlib,json,sys
root=Path.cwd()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
progress_path=Path(sys.argv[1]).resolve()
progress=read(progress_path)
assert progress['status']=='MEASURED_DIAGNOSTIC_60HZ_UNQUALIFIED'
assert progress['productionChanged'] is False and progress['qualification']=='NOT_RUN'
aliases={r['original']:r for r in read(progress['snapshots'])}
historical=[]
for p,h in progress['hashes'].items():
    if sha(p)==h:continue
    assert p in aliases,p
    row=aliases[p]
    assert row['sha256']==h==sha(row['snapshot']),p
    historical.append(row)
assert len(progress['windows'])==3
for window in progress['windows']:
    analysis=read(window['analysis'])
    gate=read(window['gate'])
    assert analysis['windowStatus']==gate['status']==window['windowStatus']
    assert not gate['skips'] and len(gate['cases'])==1
    assert analysis['retirement']['alive']==[]
    assert analysis['recordedTicks']+analysis['unobservedFinalTicks']==analysis['commits']
    assert analysis['traceBytes']<=65536 and analysis['recordedBlocks']<=120
assert progress['parity']['ticks']==600 and progress['parity']['variants']==3 and progress['parity']['retired']==3
plan=read(root/'docs/development/ENGINE-PLAN.json')
tasks=[t for m in plan['milestones'] for t in m['tasks']]
task=next(t for t in tasks if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert progress_path.relative_to(root).as_posix() in task['evidence']
base=root/'artifacts/engine-product/N08'
logs={}
for name in ['native-thread-cost-sync.log','native-thread-cost-planning.log','native-thread-cost-lint.log']:
    p=base/name;logs[str(p)]=sha(p)
assert not (base/'native-thread-cost-lint.log').read_text(encoding='utf-8-sig').strip()
planning=(base/'native-thread-cost-planning.log').read_text(encoding='utf-8-sig')
planning_rows=[json.loads(line) for line in planning.splitlines() if line.startswith('{"identity"')]
assert len(planning_rows)==1
planning_result=planning_rows[0]
assert planning_result['status']=='PASS_PLAN_AND_ISOLATION'
assert (planning_result['tasks'],planning_result['acceptance'],planning_result['accepted'])==(27,81,20)
record=dict(identity='n08-native-thread-cost-final-verification/1',status=progress['status'],
            progress=str(progress_path),progressSha256=sha(progress_path),verifiedBindings=len(progress['hashes']),
            productionChanged=False,qualification='NOT_RUN',windows=[w['windowStatus'] for w in progress['windows']],
            historicalPlanAliases=historical,logs=logs,remaining='N08-02 IMPLEMENTING; previous overload and60Hz qualification unresolved.')
path=base/'native-thread-cost-final-verification.json'
path.write_text(json.dumps(record,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=record['verifiedBindings'],status=record['status'])))
