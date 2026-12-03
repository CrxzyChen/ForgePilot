"""Record paired allocator evidence without changing numeric acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
analysis_path = Path(sys.argv[1]).resolve()
analysis = read(analysis_path)
assert analysis['identity'] == 'stable-shell-gpu-pairs-analysis/1'
assert analysis['status'] == 'ANALYZED_DIAGNOSTIC' and analysis['qualification'] == 'NOT_RUN'
for p, h in analysis['hashes'].items():
    assert sha(p) == h, p
receipt_path = analysis_path.parent/'result.json'
receipt = read(receipt_path)
assert receipt['status'] == 'COLLECTED_DIAGNOSTIC' and receipt['completedCycles'] == 39
assert receipt['workloadStatus'] == 'PASS' and receipt['changedInputs'] == []
baseline_path = Path(receipt['baseline'])
baseline = read(baseline_path)
assert baseline['status'] == 'INCOMPLETE_OR_FAILED' and len(baseline['windows']) == 3
assert [w['numeric']['status'] for w in baseline['windows']] == ['PASS_SCOPED_MEMORY_CHECKS', 'PASS_SCOPED_MEMORY_CHECKS', 'FAIL_SCOPED_MEMORY_CHECKS']
assert baseline['notRunRepetitions'] == []
assert [(s['cycle'], s['phase']) for s in analysis['samples']] == [(c, p) for c in [6, 18, 36] for p in ['before-close', 'after-close']]
rows = []
for sample in analysis['samples']:
    gpu = sample['roles']['GPU']
    nodes = {n['name']: n for n in gpu['allocators']}
    rows.append(dict(cycle=sample['cycle'], phase=sample['phase'], dpi=sample['dpi'],
        privateBoundaryMiB=gpu['nativeBoundaryPrivateMiB'], tileMiB={k: v/1048576 for k, v in sample['tileAccounting']['bytes'].items()},
        mallocViewMiB=nodes['malloc']['bytes']['size']/1048576,
        partitionAllocatedObjectsMiB=nodes['malloc/partitions/allocator']['bytes']['allocated_objects_size']/1048576,
        skiaResourcesMiB=nodes['skia/gpu_resources']['bytes']['size']/1048576,
        imageGroups=[{k: v for k, v in group.items() if k != 'members'} for group in sample['gpuImageGroups']]))
live = [r for r in rows if r['phase'] == 'before-close']
closed = [r for r in rows if r['phase'] == 'after-close']
assert len({r['tileMiB']['inUse'] for r in live}) == len({r['tileMiB']['inUse'] for r in closed}) == 1
canvas_groups = lambda row: [g for g in row['imageGroups'] if any(label.startswith('CanvasResourceRaster_') for label in g['childDebugLabels'])]
assert all(sum(g['count'] for g in canvas_groups(r)) == 102 for r in live)
assert all(not canvas_groups(r) for r in closed)
out = Path(tempfile.mkdtemp(prefix='stable-shell-gpu-pairs-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='stable-shell-gpu-pairs-progress/1', status='COMPLETE_DIAGNOSTIC_NUMERIC_PENDING', qualification='NOT_RUN',
    analysis=str(analysis_path), baseline=str(baseline_path), verifiedInputCount=len(analysis['hashes']), rows=rows,
    hashes={str(p): sha(p) for p in [analysis_path, receipt_path, baseline_path, Path(__file__).resolve()]},
    conclusions=[
        'All 39 original lifetimes / 4680 frames / forty assertions completed; six separately sealed phase-addressable dumps verified persistent owners and allocator aliases.',
        'Each paused sample has 102 canvas-backed images, approximately 5.963 MiB; none remain in its after-close dump. This does not support a missing game-canvas retirement fix.',
        'Visible tile payload is constant within each phase: 43.53125 MiB before Stop, 29.578125 MiB after Stop. Closed total tile payload is 79.640625 / 104.296875 / 79.640625 MiB, so its endpoint returns despite a larger intermediate cache.',
        'GPU private boundary is 308.23046875 / 355.05078125 / 341.6328125 MiB after Stop. Its residual endpoint does not equal live resource growth; malloc and allocator reservation require separate interpretation.',
        'The independent malloc view increases about 14.316 MiB between closed endpoints, while the real partition allocated-object subview increases about 1.685 MiB. These nested/overlapping views cannot be added or equated to OS commit.',
        'No numeric rerun, product cache purge, GC or acceptance relaxation occurred. The original third-window failure and hearing deferral remain unchanged.'
    ])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence'] + [out.relative_to(ROOT).as_posix(), 'docs/development/contracts/N08-STABLE-SHELL-GPU-PAIRS.json']))
task['implementation']['completed'].append('当前稳定 DOM 候选完成 39 生命周期/4680 帧及六份暂停/关闭分配记录：三组各 102 个画布图像在正常 Stop 后均消失，可见 tile 分别固定 43.53125/29.578125 MiB。关闭后的总 tile 为 79.640625/104.296875/79.640625 MiB，首尾相同而中段缓存升高；GPU 私有提交首尾仍增 33.4023 MiB。已核对身份、别名和全部输入，不将诊断计作内存验收。')
task['implementation']['remaining'].append('成对分配证据见 '+out.relative_to(ROOT).as_posix()+'：当前没有游戏画布未回收的证据；GPU 私有提交与已释放/复用资源并不同步，malloc 独立视图约增 14.316 MiB，但实际 partition 对象子视图仅约增 1.685 MiB，不能相加或据此声称全部归因。继续减少重复分配并验证原入口，不原样重跑数值窗口。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'])))
