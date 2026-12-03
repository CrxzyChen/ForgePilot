"""Retain the failed current pool window and its actual persistent owners."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
hashes={}


def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(p):
    p=(ROOT/p).resolve();hashes[str(p)]=sha(p)
    return json.loads(p.read_text(encoding='utf8'))


matrix_path=Path('artifacts/engine-product/N08/studio-startup-memory-matrix-do0nmsis/result.json')
integration_path=Path('artifacts/engine-product/N08/ui-canvas-pool-integration-on0mmv7e/result.json')
progress_path=Path('artifacts/engine-product/N08/ui-canvas-pool-progress-v70buad6/result.json')
owner_path=Path('artifacts/engine-product/N08/studio-owner-failure-0d9t4rsn/result.json')
matrix,progress,owners=bind(matrix_path),bind(progress_path),bind(owner_path)
assert matrix['status']=='INCOMPLETE_OR_FAILED' and matrix['notRunRepetitions']==[2,3]
assert matrix['changedInputs']==[] and matrix['environmentStable']
assert progress['fullWindowsPassed']==0 and progress['windows'][0]['completeSamples']==6115
assert owners['status']=='FAILED_WINDOW_OWNERS_CONFIRMED' and len(owners['comparisons'])==3
for p,h in owners['hashes'].items():assert sha(p)==h,p;hashes[p]=h
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';before=sha(plan_path)
verifier=ROOT/'scripts/engine-product/accept-memory-correction.py'
run=subprocess.run([sys.executable,'-X','utf8',str(verifier),str(ROOT/matrix_path),str(ROOT/integration_path)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
assert run.returncode!=0 and "assert matrix['status'] == 'PASS_SCOPED_MEMORY_CHECKS'" in run.stderr
assert sha(plan_path)==before
hashes[str(verifier)]=sha(verifier);bind(integration_path);hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='ui-canvas-pool-owner-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-canvas-pool-owner-progress/1',status='IMPLEMENTED_FAILED_NUMERIC_OWNERS_RECORDED',qualification='NOT_RUN',
    matrix=matrix_path.as_posix(),integration=integration_path.as_posix(),progress=progress_path.as_posix(),owners=owner_path.as_posix(),
    comparisons=owners['comparisons'],acceptanceNegative=dict(status='PASS_REJECTED_CURRENT_FAILED_MATRIX',exit=run.returncode,stdout=run.stdout,stderr=run.stderr,planUnchanged=True),
    hashes=hashes,limitations=[
        'Complete first window: 39 lifetimes, 4680 frames, 6115 samples, zero coverage failures. DPI1.5 private growth exceeds all four frozen indices; windows 2 and 3 were not run.',
        'GPU after-close endpoint growth 43.59375 MiB and renderer 7.28515625 MiB identify persistent process owners, not exact allocator causes.',
        'Empty canvas/context reuse is implemented and functionally verified, but this result does not establish a process memory improvement or a regression versus independent earlier windows.',
        'No unchanged numerical retry, budget relaxation, installation or publication. Listening stays deferred.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan=json.loads(plan_path.read_text(encoding='utf8'));task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
task['implementation']['remaining'].append('空画布池当前 do0nmsis 首窗完成 39 生命周期/4680 帧/6115 完整样本，但 DPI1.5 私有提交四项增长均超 30.72 MiB，正向所有者端点合计 51.4296875 MiB；后两窗未运行。停止后 GPU 端点 +43.59375 MiB、renderer +7.28515625 MiB，需基于当前候选继续核实 GPU 缓存/原生分配存续，不能用旧候选堆栈直接证明新失败，也不能重跑不变候选。验收器已实际拒绝该失败矩阵；上下文创建量减少不等同于内存修复。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'])))
