"""Bind immutable projection work reduction and both ordinary-window failures."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import statistics
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key = lambda p: os.path.normcase(os.path.abspath(p))

@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

sha = lambda p: digest(key(p))
hashes, archives = {}, {}
def include(p):
    hashes[str(p)] = sha(p)

frozen_path = root/'artifacts/engine-product/N08/render-projection-before-1txnfqra/result.json'
for r in read(frozen_path)['sources']:
    assert sha(r['snapshot']) == r['sha256']
    archives[(key(r['source']), r['sha256'])] = r['snapshot']
    include(r['snapshot'])
include(frozen_path)
first_checker = root/'artifacts/engine-product/N08/check-render-projection-ownership-first.mjs'
archives[(key(root/'scripts/engine-product/check-render-projection-ownership.mjs'), sha(first_checker))] = str(first_checker)
include(first_checker)

def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(sha, [p for p in mapping if pathlib.Path(p).exists()]))
    for p, h in mapping.items():
        if pathlib.Path(p).exists() and sha(p) == h:
            include(p)
        else:
            archived = archives.get((key(p), h))
            assert archived and sha(archived) == h, (p, h)
            include(archived)

previous = 'artifacts/engine-product/N08/render-port-fields-progress-xszl5jb4/result.json'
bind(read(previous)['hashes'])
include(previous)
gates = []
for task, run, statuses in [
    ('projection-work', 'run-i7FJsO', ['PASS']),
    ('projection-work', 'run-Jc5XJX', ['PASS']),
    ('render-projection-ownership', 'run-ErPuXb', ['FAIL', 'PASS', 'PASS']),
    ('render-projection-ownership', 'run-I6BhmD', ['PASS', 'PASS', 'PASS']),
    ('input-composed-marker', 'run-lX9bMO', ['FAIL']),
    ('input-composed-marker', 'run-N23VMU', ['FAIL']),
]:
    path = root/f'artifacts/engine-functional/N08/{task}/{run}/result.json'
    g = read(path)
    assert [c['status'] for c in g['cases']] == statuses
    assert g['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == statuses.count('FAIL')
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    gates.append(dict(path=str(path), status=g['status'], cases=g['cases']))

regression_path = root/'artifacts/r10-native-render-work-v1/run-0AG3lj/result.json'
regression = read(regression_path)
assert regression['correctness'] == 'PASS' and regression['qualification'] == 'NOT_RUN'
assert regression['stableOrderComparedEntries'] == 16384
assert regression['structuralAndRecovery'] and regression['directAndWorkerRestore']
bind({r['path']: r['sha256'] for r in regression['sources']})
include(regression_path)
# Preserve earlier successful assertion receipt but mark its pre-helper source as superseded.
include(root/'artifacts/r10-native-render-work-v1/run-vIQnUl/result.json')

windows = []
for folder in ['capture-6nDX3S', 'capture-Yi2NN7']:
    path = root/'artifacts/engine-product/N08/input-composed-marker-prepared-SZVxyL'/folder
    raw, analysis = read(path/'result.json'), read(path/'cold-worker-analysis.json')
    assert raw['status'] == 'FAIL' and raw['inputs'] == []
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
    assert len(analysis['negativeControls']) == 5
    bind(analysis['hashes'])
    include(path/'cold-worker-analysis.json')
    selected = [r for r in analysis['pairs'] if 121 <= r['tick'] <= 130]
    windows.append(dict(raw=str(path/'result.json'), overload=raw['failedRuntime']['hostScheduleOverload'], pairedTicks=len(analysis['pairs']),
        dynamicMedian={k: statistics.median(r[k] for r in selected) for k in ['requestMs','projectionMs','poseCompletionMs','mainReplyMs','publishMs','permitMs']} if selected else None))
for folder in ['studio-engine-profile-prepared-9FQZaM', 'input-composed-marker-prepared-SZVxyL']:
    path = root/f'artifacts/engine-product/N08/{folder}/prepared.json'
    p = read(path)
    for field in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        bind(p[field])
    include(path)

headless = []
for folder in ['projection-work-SIlQgx', 'projection-work-cNSOzL']:
    path = root/f'artifacts/engine-product/N08/{folder}/rows.json'
    rows = [r for r in read(path) if 122 <= r['tick'] <= 180]
    assert len(rows) == 59
    headless.append(dict(path=str(path), median={k:statistics.median(r.get(k,0) for r in rows) for k in ['preparedWorld','controllerRender','audio','uiState','advanceMs']}))
for p in (root/'artifacts/engine-product/N08').glob('render-projection-*.log'):
    include(p)
for name in ['projection-work.log', 'projection-work-after.log']:
    include(root/'artifacts/engine-product/N08'/name)
for name in ['types-final', 'lint-final']:
    assert not (root/f'artifacts/engine-product/N08/render-projection-{name}.log').read_text(encoding='utf8').strip()
include(root/'docs/development/contracts/N08-RENDER-PROJECTION-OWNERSHIP.json')
include(__file__)
record = dict(identity='n08-render-projection-progress/1', status='IMPLEMENTED_FUNCTIONAL_PARITY_ORDINARY_QUALIFICATION_FAILED', qualification='NOT_RUN',
    previous=previous, gates=gates, regression=str(regression_path), windows=windows, headless=headless,
    findings='Retain known-shape immutable row ownership and bounded stable drawable indices in the ordinary NativeRenderProjection. Actual450Tick fixture has451equal complete state/render/audio/UI frames,304original changed display lists and38165changed rows; current path sorts once and patches exactly38165rows. Nine deep-frozen checkpoints,19boundary comparisons,5source failures/recoveries,duplicate-ID/capacity controls pass. Headless dynamic controllerRender median1.3786ms before versus1.0095ms after is diagnostic only. Ordinary unchanged600warmup/120input runs overload atTick19and138; latter dynamic projection3.71945ms,permit21.86815ms,zero input samples. Sequential noisy windows do not show end-to-end improvement and do not qualify60Hz/frame/input performance.',
    failures=['Initial new checker guessed more than40000changed rows; preserved run-ErPuXb and original script. Replaced unjustified estimate with exact old-snapshot identity count38165, not a relaxed performance budget.',
        'First existing render-work regression source predates private helper extraction; receipt retained but superseded by current-source run-0AG3lj with unchanged assertions.',
        'Ordinary run-lX9bMO failed atTick19beforedynamic workload; same-build second run-N23VMU reachedTick138and failed. Both original100ms overload guards,complete ledgers and successful process cleanup retained.'],
    visual='Inspected current ready-workbench.png: full mixed mesh/actor scene,Combined0HUD,goldexistingmarker,1280x720viewportin2000x1200window. No Studio shell change.',
    next='N08-02 remains IMPLEMENTING. Current ordinary baseline is run-N23VMU. Use remaining #update/componentTypes and pose-admission profile evidence to remove repeated derived work without weakening numeric/source validation; ordinary acceptance remains required.',
    limitations=['No sustained60Hz,full-frameP95,input-latency,GPUorOS-present qualification. Headless medians are not ordinary-window evidence.',
        'Listening remains explicitly user-deferred; actual elevated heap terminal unavailable. No installation/publication/client replacement.'], hashes=hashes)
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('render-projection-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='render-projection-progress-', dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('实现Worker绘制投影已准入不可变叶复用与最多4096项的稳定索引：450Tick/451完整状态、画面、音频和UI对照一致，304次变化列表仅排序1次，38165项更新与旧实现实际变化量严格一致；19项边界比较、5项失败恢复和原有渲染工作回归通过。初次测试错误预估40000项的失败与修正依据保留。普通入口两轮在Tick19/138过载，仍无输入延迟样本；无窗口投影中位数1.3786→1.0095ms仅作诊断，不能代表普通入口收益或性能达标。')
task['implementation']['remaining'][0] = '继续N08-02普通入口整改，当前生产投影已减少深层遍历和重复全表排序，完整等价与恢复检查通过；普通窗口run-N23VMU仍在Tick138过载，动态投影3.71945ms、整体Tick21.86815ms，无端到端收益结论。结合剩余投影#update、componentTypes与姿态准入剖析继续消除重复工作；保持600热身/120输入、60Hz/16.7ms/100ms和所有待验收边界。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes)), ensure_ascii=True))
