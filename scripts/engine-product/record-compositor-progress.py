"""Retain actual integration and the failed whole-window capacity qualification."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {}

def bind(p):
    p = Path(p).resolve(); hashes[str(p)] = sha(p); return read(p)

integration_path = ROOT/'artifacts/engine-product/N08/compositor-integration-jqao7ni5/result.json'
progress_path = ROOT/'artifacts/engine-product/N08/studio-startup-memory-progress-h4xyw3o3/result.json'
integration, progress = bind(integration_path), bind(progress_path)
for report in [integration, progress]:
    for p,h in report['hashes'].items(): assert sha(p) == h,p; hashes[p] = h
assert integration['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
matrix_path = ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-y4_96ra3/result.json'
matrix = bind(matrix_path)
assert matrix['status'] == 'INCOMPLETE_OR_FAILED' and matrix['notRunRepetitions'] == [2,3]
assert len(matrix['windows']) == 1 and matrix['changedInputs'] == [] and matrix['environmentStable']
row = matrix['windows'][0]; numeric = row['numeric']['numeric']
assert row['collected']['status'] == 'PASS_SAMPLED_WINDOW' and row['numeric']['status'] == 'FAIL_SCOPED_MEMORY_CHECKS'
assert numeric['errors'] == [] and numeric['failures'] == [dict(code='FAIL_PRIVATE_COMMIT_DRIFT',dpi=2,indices=['treeEndpoint','treeSlopeWindow','positiveOwnerEndpoints'])]
assert progress['windows'][0]['cycles'] == 39 and progress['windows'][0]['samples'] == 6101
cycles = bind(Path(row['collected']['directory'])/'cycles.json')
gpu = next(p for p in cycles[0]['afterClose'] if p['type'] == 'GPU')
native = next(p for p in cycles[0]['afterCloseTree']['processes'] if p['pid'] == gpu['pid'])
assert (native['pid'], native['birthFileTime100ns']) == (7128,'134367385274141519')
preserved = []
for relative, status in [
    ('artifacts/engine-product/N08/compositor-capacity-review-3aczea9v/result.json','FAIL'),
    ('artifacts/engine-product/N08/compositor-capacity-method-4_42q0ax/failure.json','PREPARATION_FAILED_NO_WORKLOAD')]:
    p = ROOT/relative; d = bind(p); assert d['status'] == status
    preserved.append(dict(path=str(p),status=status))
for relative in [
    'artifacts/engine-product/N08/compositor-capacity-review-3aczea9v/reviewer-before-optional-failure-fix.py',
    'artifacts/engine-product/N08/compositor-capacity-method-4_42q0ax/before-output-anchor-fix.py',
    'docs/development/contracts/N08-COMPOSITOR-STUDIO-QUALIFICATION.json',
    'docs/development/contracts/N08-COMPOSITOR-RESIDUAL-ATTRIBUTION.json']:
    p = ROOT/relative; hashes[str(p)] = sha(p)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='compositor-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='compositor-capacity-progress/1',status='INTEGRATED_NUMERIC_FAILURE_PRESERVED',qualification='NOT_RUN',
    integration=str(integration_path),matrix=str(matrix_path),progress=str(progress_path),
    gpuOwner=native,privateGroups=[g for g in numeric['groups'] if g['metric']=='privateBytes'],peaksMiB=numeric['peaksMiB'],
    preservedToolFailures=preserved,hashes=hashes,
    limitations=['Original functionality, complete sampling and peak reserve passed; private commit growth did not. No whole-window pass or numerical retry claimed.',
    'The short actual compositor mechanism proof does not establish complete-window GPU ownership or eliminate native allocator reservations.',
    'Nine separately sealed dumps on the changed candidate are diagnostic only. All earlier failures and external deferrals remain retained.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),integration_path.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-COMPOSITOR-RESIDUAL-ATTRIBUTION.json']))
prefix = '合成器 128 MiB 资源容量已进入普通主入口：'
task['implementation']['completed'] = [s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[prefix+'实际原生启动、3 生命周期/360 帧/6 像素对照、完整编辑审阅及逆向恢复、延迟异步观察器均通过。短机制对照保留相同可见资源与像素，DPI 2 tile 持有量从 141.61 降至 120.69 MiB；原 MCP 可执行内容未变，按明确范围复用控制证据。完整数值窗口仍失败，不计验收。']
task['implementation']['remaining'] = [s.replace('当前修正候选三窗口矩阵在第二窗数值失败后停止：','此前历史分段写入候选三窗口矩阵在第二窗数值失败后停止：') for s in task['implementation']['remaining'] if not s.startswith('合成器容量候选首窗')]
task['implementation']['remaining'].append('合成器容量候选首窗完成 39 生命周期/4680 帧/6101 完整采样；峰值 RSS/私有提交 946.16/896.94 MiB 通过，DPI 2 整树端点/斜率 33.92/31.66 MiB 仍超 30.72 MiB，GPU 端点增长 26.87 MiB。后两窗未运行；需按残余分配诊断定位，不能原样重采样或用局部机制通过代替整体验收。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'])))
