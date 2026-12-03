"""Bind the adopted duplicate-proof removal and keep the input budget failure explicit."""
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


previous = bind(base / 'current-renderer-cpu-progress-26pgwifp/result.json')
contract = bind(root / 'docs/development/contracts/N08-PRIVATE-OWNERSHIP-PROOF.json')
spec = read(contract)
for row in spec['sources']:
    assert sha(bind(row['snapshot'])) == row['sha256']
windows = []
for label, folder in [
    ('prior-original-standard', 'input-capture-page-prepared-fmBq4x/capture-fSXDwQ'),
    ('prior-original-all120', 'input-capture-page-prepared-fmBq4x/capture-MmCPE3'),
    ('single-proof-standard', 'input-capture-page-prepared-NHem9h/capture-6rFDjc'),
    ('single-proof-all120', 'input-capture-page-prepared-NHem9h/capture-pp3My7'),
]:
    raw_path = bind(base / folder / 'result.json')
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['budget'] == 'FAIL' and analysis['upperBoundMs']['samples'] == 120
    assert len(analysis['negativeControls']) == 5 and raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    assert raw['presentationInputTrace']['overflow'] == 0
    window = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], budget=analysis['budget'],
        warmup=analysis['warmup'], commits=analysis['commits'])
    stage_path = raw_path.parent / 'input-tail-stage-analysis.json'
    if stage_path.exists():
        stage = read(bind(stage_path))
        assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
        for p, expected in stage['hashes'].items():
            assert sha(p) == expected, p
            bind(p)
        window['stages'] = stage['stages']
    windows.append(window)

gates = []
for name in ['unit', 'original-immutable', 'original-delta', 'membership', 'worker-fields',
             'port-current-fixed', 'refresh', 'input', 'tail']:
    log = bind(base / ('private-ownership-proof-' + name + '.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json')
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['skips'] and not gate['failures'] and not gate['changedInputs']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    for p, expected in gate['artifactHashes'].items():
        assert sha(p) == expected, p
        bind(p)
    gates.append(dict(log=name, path=str(path), scope=gate['scope'], cases=gate['cases'], skips=0))

unit = next(g for g in gates if g['log'] == 'unit')['cases']
assert len(unit) == 5
work = unit[0]['details']
assert work['snapshots'] == 137 and work['completeValuesEqual']
assert work['original'] == {'adds': 97356, 'freezes': 32452}
assert work['current'] == {'adds': 64904, 'freezes': 32452}
timing = unit[-1]['details']
assert timing['original']['samples'] == timing['current']['samples'] == 30
assert timing['current']['p50'] < timing['original']['p50']
port = next(g for g in gates if g['log'] == 'port-current-fixed')['cases'][-1]['details']
assert port['actualNodeMessageChannel'] and port['completeStatesEqual'] == 451 and port['ticks'] == 450
for p in base.glob('private-ownership-proof-*.log'):
    bind(p)
bind(pathlib.Path(spec['sources'][0]['snapshot']).parent / 'port-adapter-before-anchor-fix.mjs')
for name in ['check-private-ownership-proof.mjs', 'check-private-ownership-port-regression.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='private-ownership-proof-progress-', dir=base))
sources = []
for row in spec['sources']:
    p = bind(row['path'])
    snapshot = out / p.name
    shutil.copyfile(p, snapshot)
    bind(snapshot)
    sources.append(dict(path=str(p), snapshot=str(snapshot), sha256=sha(p)))
report = dict(identity='n08-private-ownership-proof-progress/1',
    status='ORDINARY_SINGLE_PRIVATE_PROOF_ADOPTED_INPUT_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    productionSources=sources, gates=gates, windows=windows, work=work,
    pairedCpu={k: v for k, v in timing.items() if k != 'samples'},
    verification=dict(typecheck=dict(status='PASS', log=str(base / 'private-ownership-proof-types.log')),
        targetedLint=dict(status='PASS', log=str(base / 'private-ownership-proof-lint.log'))),
    findings=[
        'Private receiver reuses the existing module-private deep-frozen proof instead of inserting the same object into a redundant per-subscriber owned WeakSet. No new proof registration API or retained graph; visiting/cycle checks, prototypes, eager Object.values enumeration, controller numeric admission and generic detached copier are unchanged.',
        '136actualworker ticks compare137whole publications including controller transition. Both implementations freeze32452nodes; WeakSet registrations fall97356to64904, exactly32452duplicate registrations removed. Failed roots remain unproved and successful children retain their valid proof.',
        'Sparse/named arrays, hidden/symbol/inherited keys, shared references, negative zero, cross-private-owner reuse,10failure cases and mutable generic detachment pass. Original96tick immutable and96tick delta checks,32commit membership checks,136tick Worker and450tick actual MessageChannel complete-value checks pass without skips.',
        'Original port-field test initially rejects an obsolete runtime build hash. Adapter binds the already built current runtime receipt and keeps every original assertion. Its first missing-anchor assertion failure is preserved; corrected adapter passes5cases including451complete states. No runtime reinstall/rebuild/publication.',
        'Paired30fresh-graph CPU samples excluding clone have median6.6718to6.25205ms andP9514.1873to13.3437ms. This is local diagnostic work only; it does not establish input-latency causality or retained-heap qualification.',
        'Ordinary120input P95=103.6017ms; all120trace P95=102.7148ms. BothFAIL100ms, including all observation time.13processes retire in each window. These are two current measurements, not proof of a stable end-to-end speedup.',
        'All120trace inputToStoreP95=39.1ms,storeToFrameP95=0.3ms,frameToDrawP95=42.5ms,inputToDrawP95=75.2ms. Quantiles are not additive; diagnostic callback and GPU-validation spans are not complete frame qualification.',
    ],
    next='Continue from the current single-proof path. Investigate recurring visibility/draw-state CPU work and input-to-store scheduling with source-bound attribution; keep exact scalar/mutable-input/resource invalidation semantics and measure ordinary input. Do not revive reverted GPU overlap, cutover, uniform-storage or for-in variants without new evidence.',
    limitations=['N08-02 remains IMPLEMENTING with all three acceptance items NOT_RUN; full-frame and100msinput qualification incomplete.',
        'No physical scanout, retained-heap or cross-profile qualification claimed. Normal composition and owner-confirmed no flicker remain; N06 listening and administrator heap terminal deferrals unchanged.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('private-ownership-proof-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通私有端口接收路径复用既有深度冻结证明，删除重复的每订阅WeakSet登记：136实际Tick/137完整发布值一致，冻结仍32452次，弱集合登记97356→64904。循环/非法原型/冻结失败/稀疏命名数组/跨私有订阅复用/普通可变副本等边界通过；原不可变与增量发布、Worker136Tick、真实MessageChannel450Tick和刷新拒绝均通过。保留旧二进制绑定失败和适配器锚点失败，更新回执后原5项断言通过。局部配对CPU中位6.6718→6.25205ms；普通120输入P95=103.6017ms，全量追踪102.7148ms均仍FAIL，不据此宣布稳定收益或资格。')
task['implementation']['remaining'][0] = '继续从已集成的单份私有冻结证明路径缩短输入延迟。当前两轮120输入P95=103.6017/102.7148ms，均超100ms；全量input→storeP95=39.1ms，store→frame=0.3ms，frame→draw=42.5ms。针对当前样本中的可见性/绘制状态重复CPU工作及输入到store等待继续定位，保留精确数值、可变输入、资源失效与失败处理；不重复无新证据的重叠/候选切换/uniform/for-in实验，不挑历史最低值。整帧、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), inputBudget='FAIL')))
