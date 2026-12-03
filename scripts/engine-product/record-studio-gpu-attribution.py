"""Record nine complete allocator brackets without erasing numeric failure."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
analysis_path = ROOT / 'artifacts/engine-product/N08/studio-gpu-attribution-NfKWTE/gpu-allocation-analysis.json'
analysis = read(analysis_path)
assert analysis['status'] == 'ANALYZED_DIAGNOSTIC' and len(analysis['samples']) == 9
hashes = dict(analysis['hashes'])
for p, expected in hashes.items():
    assert sha(p) == expected, p
report_path = analysis_path.parent / 'result.json'
report = read(report_path)
assert report['status'] == 'COLLECTED_DIAGNOSTIC' and report['completedCycles'] == 39 and report['workloadStatus'] == 'PASS'
failure_path = ROOT / 'artifacts/engine-functional/N08/studio-native-memory-attribution/run-Pljgza/result.json'
failure = read(failure_path)
assert failure['status'] == 'FAIL' and len(failure['failures']) == 1
snapshot = failure_path.parent / 'check-before-ready-fix.mjs'
source = ROOT / 'scripts/engine-product/check-studio-native-memory-attribution.mjs'
expected = [h for p, h in failure['hashes'].items() if Path(p).resolve() == source]
assert len(expected) == 1 and sha(snapshot) == expected[0]
baseline_path = ROOT / 'artifacts/engine-product/N08/studio-compositor-before-f13lwuqw/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL_SELECTED_RESOURCE_CAPACITY'
for item in list(baseline['snapshots'].values()) + baseline['references']:
    p = item.get('snapshot', item.get('path'))
    assert sha(p) == item['sha256']; hashes[p] = item['sha256']
for p in [Path(__file__), analysis_path, report_path, failure_path, snapshot, baseline_path]:
    hashes[str(p)] = sha(p)
rows = [dict(cycle=s['cycle'], dpi=s['dpi'], tileAccounting=s['tileAccounting'],
    gpuPrivateMiB=s['roles']['GPU']['nativeBoundaryPrivateMiB']) for s in analysis['samples']]
out = Path(tempfile.mkdtemp(prefix='studio-gpu-attribution-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='studio-gpu-attribution-progress/1', status='PARTIAL', qualification='NOT_RUN',
    analysis=str(analysis_path), rows=rows, preservedCollectorFailure=str(failure_path), proposedCapacityBaseline=str(baseline_path), hashes=hashes,
    limitations=['All 39 original lifetimes and nine separate native-dump brackets completed; this diagnostic does not qualify memory.',
        'Same-DPI in-use compositor resources stay fixed while reusable holdings vary. GPU malloc also grows about 11-13 MiB in its separate view.',
        'The full failed private-commit growth was not reproduced or completely decomposed; the numeric failure remains.',
        'The 128 MiB internal resource policy is being tested before ordinary-entry integration; adopted total-memory budgets remain unchanged.',
        'Initial collector preflight timed out before its first boundary; the generated entry awaited app readiness at module evaluation. Callback-based startup then passed both actual tracing and provider-failure checks.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix(), 'docs/development/contracts/N08-STUDIO-COMPOSITOR-CAPACITY.json']))
task['implementation']['completed'].append('GPU 原生归因完成 39 生命周期/4680 帧和九个独立封口记录；DPI 2 可见 tile 固定 53.41 MiB，可复用部分约 83–96 MiB，GPU malloc 独立视图增长约 11–13 MiB。原增长失败未被完整解释，诊断不计数值通过；首次采集工具启动超时及修正后两项自检均保留。')
task['implementation']['remaining'] = [s.replace('分配路径仍待九个预定边界的独立原生记录归因', '九个原生记录已补齐，当前验证固定合成器资源容量及实际入口接线') for s in task['implementation']['remaining']]
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'])))
