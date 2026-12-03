"""Preserve the ordinary successful-load trace's newly observed scheduler defect."""
from pathlib import Path
import hashlib,json
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-REPLACEMENT-SCHEDULE-WAIT.json'
c=read(contract);path=root/c['observedBaseline'];r=read(path);binding=root/c['baselineBuild'];b=read(binding)
assert r['status']=='PASS_ORDINARY_REPLACEMENT_NOT_PERFORMANCE'
assert sha(b['executable'])==b['executableSha256']
rows=[v for v in r['controlReplies'] if v['state']['overloaded']]
assert len(rows)==9
assert all(v['state']['replacementPreparation']['pending'] and v['state']['tick']==121 and not v['state']['failed'] and v['state']['deliveryBudget']['overload'] is None for v in rows)
report=dict(identity='replacement-wait-failure-baseline/1',status='FAIL_SPURIOUS_TICK_OVERLOAD_DURING_ORDERED_REPLACEMENT',
    samples=rows,scope='Load eventually installs and retires; the previous journey checker did not assert absence of this spurious scheduling transition.',
    evidence=[dict(path=str(p),sha256=sha(p)) for p in [path,binding,contract,Path(__file__)]],build=binding.as_posix())
out=path.parent/'schedule-wait-failure.json';assert not out.exists();out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),status=report['status'],overloadSamples=len(rows))))
