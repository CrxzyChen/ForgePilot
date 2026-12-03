"""Record bounded ordinary-input CPU hotspots without granting qualification."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


raw_path = bind(base / 'input-capture-page-prepared-oTqFtN/capture-Z7qWFx/result.json')
analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
raw, analysis = read(raw_path), read(analysis_path)
assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
assert raw['retirement'] == {'checked': 13, 'alive': []}
assert raw['webglContext']['desynchronized'] is False
assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
for p, expected in analysis['hashes'].items():
    assert sha(p) == expected, p
    bind(p)
gate_path = bind(root / 'artifacts/engine-functional/N08/input-cpu-phases/run-BeiAIO/result.json')
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert gate['skips'] == gate['failures'] == gate['changedInputs'] == []
for p, expected in gate['artifactHashes'].items():
    assert sha(p) == expected, p
    bind(p)
cpu = raw['cpuPhases']
assert sha(cpu['path']) == cpu['sha256']
rows = read(bind(cpu['path']))
assert len(rows) == 128
for row in rows:
    assert abs(sum(row['phases'].values()) - row['elapsedMs']) < .001
assert sum(not r['work'].get('retained_picture') for r in rows) == 123
contract = bind(root / 'docs/development/contracts/N08-INPUT-CPU-PHASES.json')
for row in read(contract)['sources']:
    assert sha(row['path']) == row['sha256'], row['path']
    bind(row['path'])
previous = bind(base / 'draw-cutover-experiments-s1pjruxq/result.json')
for pattern in ['input-cpu-phases-*.log']:
    for p in base.glob(pattern):
        bind(p)
for name in ['prepare-input-cpu-phases.mjs', 'capture-input-cpu-phases.mjs']:
    bind(root / 'scripts/engine-product' / name)
# Do not re-run the already rejected local-bound scalar experiment unchanged.
prior_kernel = bind(root / 'artifacts/engine-functional/N08/skin-bounds-local/run-VFkFun/result.json')
prototype = read(prior_kernel)['cases'][1]['details']
assert prototype['currentMilliseconds']['p50'] > prototype['originalMilliseconds']['p50']
bind(base / 'skin-bounds-local-rejected.ts')
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='input-cpu-phases-progress-', dir=base))
report = dict(identity='n08-input-cpu-phases-progress/1', status='HOTSPOTS_MEASURED_NOT_QUALIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    raw=str(raw_path), analysis=str(analysis_path), gate=str(gate_path), cpuPhases=cpu,
    inputUpperBoundMs=analysis['upperBoundMs'], inputBudget=analysis['budget'],
    findings=[
        '128 terminal completed frames include123 ordinary transactions; CPU elapsedP95=18.9ms,resources_cameraP95=11.7ms and selected_output_acquireP95=6.7ms.',
        'Subcosts overlap phases. The ring does not cover all120inputs; these are CPU active submission/validation durations excluding async suspension, not GPU time or scanout.',
        'Instrumented120input P95=142.9537ms includes all observer costs; budgetFAIL. Do not subtract instrumentation or compare it as a causal production regression against107.0856ms baseline.',
        'Production sources were unchanged. Existing numeric local-bound prototype was already rejected with slower paired timings; do not repeat it unchanged.',
    ],
    next='Split selected-output acquisition into CPU admission, GPU submission, actual readback, numeric validation and commit in a bounded test-build-only observer. Preserve complete original GPU and numeric validation. Choose a production change only after attribution; retained main queue cap and normal composition stay enabled.',
    limitations=['N08-02 remains IMPLEMENTING; all three acceptance entries remain NOT_RUN.',
        'Owner confirmed no whole-window flicker; listening and administrator heap privilege deferrals remain.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('input-cpu-phases-progress-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐普通120输入路径的有界CPU热点采集：末尾128个完整画面中123个普通事务，CPU活跃时间P95=18.9ms，资源/相机阶段P95=11.7ms，嵌套动画输出获取P95=6.7ms；仅诊断构建启用原128行环，生产源码不变。带观测输入P95=142.9537ms仍FAIL，13进程正常回收，未扣观测成本或提升资格。历史局部bounds数值循环已因更慢撤回，不重复相同实验；下一步细分输出获取中的提交、回读、校验与提交成本。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), ordinaryFrames=123, inputBudget=analysis['budget'])))
