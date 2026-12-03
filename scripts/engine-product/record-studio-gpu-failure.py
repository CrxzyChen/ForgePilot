"""Keep the completed numeric failure and its measured owner attribution."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
matrix_path = ROOT / 'artifacts/engine-product/N08/studio-startup-memory-matrix-qo6edyy8/result.json'
progress_path = ROOT / 'artifacts/engine-product/N08/studio-startup-memory-progress-7vixzneg/result.json'
contract_path = ROOT / 'docs/development/contracts/N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json'
matrix, progress = read(matrix_path), read(progress_path)
assert matrix['status'] == 'INCOMPLETE_OR_FAILED' and matrix['notRunRepetitions'] == [3]
assert matrix['windows'][0]['numeric']['status'] == 'PASS_SCOPED_MEMORY_CHECKS'
failed = matrix['windows'][1]
assert failed['numeric']['status'] == 'FAIL_SCOPED_MEMORY_CHECKS'
assert progress['windows'][1]['cycles'] == 39 and progress['windows'][1]['samples'] == 6052
hashes = dict(progress['hashes'])
for p, expected in hashes.items():
    assert sha(p) == expected, p
cycles_path = Path(failed['collected']['directory']) / 'cycles.json'
cycles = read(cycles_path)
gpu = next(p for p in cycles[0]['afterClose'] if p['type'] == 'GPU')
native = next(p for p in cycles[0]['afterCloseTree']['processes'] if p['pid'] == gpu['pid'])
assert (native['pid'], native['birthFileTime100ns']) == (20412, '134367364177775590')
for p in [Path(__file__), matrix_path, progress_path, contract_path, cycles_path]:
    hashes[str(p)] = sha(p)
out = Path(tempfile.mkdtemp(prefix='studio-gpu-failure-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='studio-gpu-growth-failure/1', status='PRESERVED_NUMERIC_FAILURE', qualification='NOT_RUN',
    matrix=str(matrix_path), progress=str(progress_path), gpuOwner=native, gpuRole=gpu,
    failedGroups=[g for g in failed['numeric']['numeric']['groups'] if g['metric'] == 'privateBytes'],
    nextDiagnostic=str(contract_path), hashes=hashes,
    limitations=['GPU process ownership is measured. A compositor/Skia/native allocator cause is not established by process counters alone.',
                 'Window 1 remains one scoped pass; window 2 fails; window 3 is not run. No unchanged numerical retry.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix(), contract_path.relative_to(ROOT).as_posix()]))
task['implementation']['remaining'] = [s for s in task['implementation']['remaining'] if not s.startswith('历史分段写入修正后的新构建正执行')]
task['implementation']['remaining'].append('当前修正候选三窗口矩阵在第二窗数值失败后停止：两窗功能与采样完整，第一窗通过；第二窗 DPI 1/2 整树私有提交斜率 39.54/81.02 MiB 超过 30.72 MiB。GPU 进程在 DPI 2 端点增长 55.84 MiB，分配路径仍待九个预定边界的独立原生记录归因；第三窗未运行，不重复取有利样本。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], taskStatus=task['status'])))
