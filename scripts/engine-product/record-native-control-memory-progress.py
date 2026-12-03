"""Preserve actual native/Electron failures without promoting partial evidence."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
path=Path(sys.argv[1]).resolve();numeric=read(path)
assert numeric['identity']=='engine-native-control-memory-result/1'
assert numeric['status'] in ('FAIL_CONTROL_NUMERIC_ENVELOPE','WITHIN_CONTROL_NUMERIC_ENVELOPE')
assert numeric['errors']==[] and len(numeric['cells'])==3
hashes={str(path):sha(path),**numeric['hashes']}
for p,h in hashes.items():assert sha(p)==h,p
capture=read(numeric['receipt']['path']);gate=read(capture['actorReceipt']['path'])
assert gate['status']=='PASS' and len(gate['cases'])==4 and all(c['status']=='PASS' for c in gate['cases'])
assert capture['coverage']['status']=='COMPLETE_SAMPLED_WINDOW'
assert capture['retirement']['status']=='OBSERVED_OWNERS_RETIRED'
cells=[{k:c[k] for k in ['preset','status','failures','growthRiskMiB','peaksMiB','groups','control']} for c in numeric['cells']]
out=Path(tempfile.mkdtemp(prefix='native-control-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
hashes[str(Path(__file__).resolve())]=sha(__file__)
out.write_text(json.dumps(dict(identity='engine-native-control-memory-progress/1',status='PARTIAL',qualification='NOT_RUN',
    numeric=str(path),numericStatus=numeric['status'],capture=numeric['receipt'],coverage=capture['coverage'],retirement=capture['retirement'],
    actualEntry='native aigame-mcp -> birth/image-verified Electron control process',functionalCases=4,cells=cells,hashes=hashes,
    limitations=['Actual native/Electron 2d control growth failure is preserved; earlier Node CLI passes do not qualify this entry.',
      'Studio full matrix, remaining host scopes, observer equivalence and long-run qualification remain incomplete.']),indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
label='原生 MCP/Electron 入口已实际测量：'
risks='/'.join(f"{max(c['growthRiskMiB'].values()):.2f}" for c in cells)
summary=label+f"2D/3D/mixed 三类工作负载及回收通过，{capture['coverage']['samples']} 个 100ms 采样完整；增长指标 {risks} MiB，2D 超过 20.48 MiB，保留失败，未完成资格。"
completed=task['implementation']['completed'];task['implementation']['completed']=[s for s in completed if not s.startswith(label)]+[summary]
remaining='原生 MCP/Electron 2D 控制进程私有提交增长超限需定位分配所有者并修复；不得用旧 Node CLI 通过或有利重采样替代。'
task['implementation']['remaining']=list(dict.fromkeys(task['implementation']['remaining']+[remaining]))
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status='PARTIAL',numeric=numeric['status'],taskStatus=task['status'])))
