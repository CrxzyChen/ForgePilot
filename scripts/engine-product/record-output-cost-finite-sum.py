"""Bind measured output costs, equivalent CPU optimization and failed input budgets."""
import datetime
import hashlib
import json
import pathlib
import re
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


previous = bind(base / 'input-cpu-phases-progress-0nn12_7f/result.json')
selection_path = bind(base / 'finite-sum-candidate-qttfz7bu/selection.json')
selection = read(selection_path)
spec = read(bind(root / 'docs/development/contracts/N08-FLOAT32-FINITE-SUM.json'))
assert sha(spec['source']) == sha(selection['candidate']) == selection['sha256']
assert sha(spec['snapshot']) == spec['sha256']
bind(spec['source']); bind(spec['snapshot']); bind(selection['candidate'])
windows = []
for label, folder in [
    ('output-cost-diagnostic-original', 'input-capture-page-prepared-eleIOZ/capture-tz9Jzq'),
    ('finite-sum-candidate', 'input-capture-page-prepared-yCFxYh/capture-Q78gTy'),
    ('adjacent-original-control', 'input-capture-page-prepared-hikAqH/capture-BKCFyO'),
]:
    raw_path = bind(base / folder / 'result.json')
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
    row = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], budget=analysis['budget'],
        warmup=analysis['warmup'], commits=analysis['commits'])
    if 'outputCost' in raw:
        for key in ['outputCost', 'cpuPhases']:
            item = raw[key]
            assert sha(item['path']) == item['sha256']
            bind(item['path']); row[key] = item
        output_rows = read(raw['outputCost']['path'])
        assert len(output_rows) == 128 and sum(r['fresh'] > 0 for r in output_rows) == 34
        for item in output_rows:
            if not item['deferred']:
                assert item['requests'] == item['fresh'] == item['bytes'] == 0
    windows.append(row)

gates = []
for name in ['input-output-cost-capture.log', 'input-output-cost-capture-empty-fix.log',
    'finite-sum-threshold.log', 'finite-sum-original.log', 'finite-sum-paired.log',
    'finite-sum-paired-isolated.log', 'finite-sum-gpu.log',
    'finite-sum-input.log', 'finite-sum-original-input.log']:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json'); gate = read(path)
    assert not gate['skips'] and not gate['changedInputs']
    failed = [c for c in gate['cases'] if c['status'] != 'PASS']
    assert len(failed) == len(gate['failures'])
    assert (gate['status'] == 'PASS') == (not failed)
    for p, expected in gate['artifactHashes'].items():
        assert sha(p) == expected, p
        bind(p)
    gates.append(dict(log=name, path=str(path), scope=gate['scope'], status=gate['status'],
        cases=gate['cases'], failures=len(failed), skips=0))
paired = next(g for g in gates if g['log'] == 'finite-sum-paired-isolated.log')['cases'][1]['details']
assert paired['current']['p50'] < paired['original']['p50']
gpu = next(g for g in gates if g['log'] == 'finite-sum-gpu.log')['cases'][0]['details']
assert len(gpu['cases']) == 10 and gpu['actualFieldsCompared'] == 3145728 and gpu['multichunkFieldsCompared'] == 6291456
assert gpu['ownedAfterClose'] == gpu['blockingWaits'] == 0 and gpu['fullOutputValidation']
for name in ['N08-INPUT-OUTPUT-COST.json', 'N08-FLOAT32-FINITE-SUM.json']:
    bind(root / 'docs/development/contracts' / name)
for folder in ['input-output-cost-before-empty-fix-yguppfnj', 'finite-sum-before-lxnlfvmg', 'finite-sum-candidate-qttfz7bu']:
    for p in (base / folder).rglob('*'):
        if p.is_file():
            bind(p)
for pattern in ['input-output-cost-*.log', 'finite-sum-*.log']:
    for p in base.glob(pattern):
        bind(p)
for name in ['prepare-input-output-cost.mjs', 'capture-input-output-cost.mjs', 'check-float32-finite-sum.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='output-cost-finite-sum-progress-', dir=base))
shutil.copyfile(spec['source'], out / 'skin-output-numeric-kernel.ts')
bind(out / 'skin-output-numeric-kernel.ts')
report = dict(identity='n08-output-cost-finite-sum-progress/1', status='FINITE_SUM_CPU_REDUCTION_IMPLEMENTED_INPUT_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    selectedProduction=dict(path=spec['source'], sha256=sha(spec['source']), snapshot=str(out / 'skin-output-numeric-kernel.ts')),
    selection=str(selection_path), windows=windows, gates=gates,
    isolatedPairedCpu={k: v for k, v in paired.items() if k != 'samples'},
    findings=[
        'Test-build pool cost ring captures128completed batches,34withfreshGPUoutputs: admissionP95=2.3ms,submissionP95=2.2ms,readbackP95=2.5ms,numericP95=2.7ms,commitP95=0.1ms. These independent quantiles must not be added.',
        'First collector rejected valid synchronous empty held-frame batches after120inputs. Failure preserved; nondeferred allowed only withrequests=fresh=bytes=0, andrawrows now savedbefore validation.',
        'Production changes only16finite-lane checks to finite binary64sum of actualFloat32lanes. FiniteFloat32 sums cannot overflow binary64;NaN/infinityincludingoppositesigns remainnonfinite. Sentinel,errororder,directionthresholds andpartialboundswrites unchanged.',
        'Original310numeric and20721threshold cases plus3212immediate-baseline comparisons pass. OriginalactualGPU10subchecks compare3145728normal and6291456multichunkfields,fullvalidation andzeroownedresources retained.',
        'Isolated40paired128output49152vertexbatches: median0.72225to0.6252625ms,P950.824975to0.6902625ms. Earlier concurrent-check benchmark retained separately; isolated timings supportlocalCPUreduction only.',
        'Candidateordinary120inputP95=126.1331ms; adjacentoriginal=166.8121ms. BothFAIL100ms. Difference is not assigned causally to a~0.1ms microkernel change; historical107.0856ms is not a stablecurrentclaim.',
    ],
    next='Reduce repeated actor/group palette admission and exact byte-key preparation while retaining immutable ownership, per-frame versions, generic mutable-caller checks and full actual GPU validation. Then measure current ordinary entry; do not keep changing poll timing or reuse historical minimum as current qualification.',
    limitations=['No full-frame, physical scanout or100msinput qualification achieved; all N08-02 acceptance remains NOT_RUN.',
        'Owner-confirmed normal-composition no-flicker behavior retained. Listening and administrator heap privilege deferrals remain.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('output-cost-finite-sum-progress-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('细分普通输入下动画输出获取成本：末尾128批次含34个新GPU输出，准入/提交/回读/数值校验P95分别2.3/2.2/2.5/2.7ms。生产Float32全字段有限性检查改为等价binary64求和判断，保留全部16字段、原阈值、失败顺序和部分bounds更新；原310/20721及新增3212项数值对照、真实GPU10项和零残留通过。隔离40组配对微基准中位0.72225→0.6252625ms，仅确认局部CPU减负。普通120输入候选P95=126.1331ms、相邻原实现166.8121ms均FAIL；不把差值或历史最低107.0856ms视为稳定输入收益。保留采集器误拒同步空批次的首次失败及修正。')
task['implementation']['remaining'][0] = '继续在主画面队列限制、正常合成和完整GPU校验下降低输入尾延迟并完成资格。当前已采用Float32有限性等价减负，实际120输入P95=126.1331ms，100ms预算FAIL；相邻原实现166.8121ms显示较大运行波动，历史107.0856ms不是当前稳定值。下一步减少同角色/兼容骨骼组palette准入及字节key重复工作，保持私有所有权、版本失效和普通可变调用者原校验；不得扣观测耗时。整帧、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), inputBudget='FAIL')))
