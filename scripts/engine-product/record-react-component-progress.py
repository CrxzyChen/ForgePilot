"""Preserve component attribution and the rejected hidden-details ordinary trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}
aliases = []


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


restoration = read(base / 'hidden-runtime-details-restoration.json')
versions = {(pathlib.Path(r['path']).resolve(), r['candidateSha256']): pathlib.Path(r['candidate']) for r in restoration['sources']}


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    actual = hashes.get(str(p)) or sha(p)
    if expected is not None and actual != expected:
        saved = versions.get((p, expected))
        assert saved and sha(saved) == expected, (str(p), expected, actual)
        row = dict(originalPath=str(p), expectedSha256=expected, snapshot=str(saved))
        if row not in aliases:
            aliases.append(row)
        hashes[str(saved)] = expected
    hashes[str(p)] = actual
    return p


def bound(p):
    p = bind(p)
    data = read(p)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for name, h in data.get(key, {}).items():
            bind(name, h)
    return data


def gate(task, run):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    data = bound(p)
    assert data['status'] == 'PASS' and len(data['cases']) == 1 and data['cases'][0]['status'] == 'PASS'
    assert not data['failures'] and not data['skips'] and not data['changedInputs']
    return p, data


folder = base / 'input-capture-page-prepared-OqyC0L/capture-6xjPYK'
analysis = bound(folder / 'react-component-work-analysis.json')
raw = bound(folder / 'result.json')
bound(folder.parent / 'prepared.json')
diagnostic_gate, _ = gate('react-component-work', 'run-86MIga')
assert len(analysis['controls']) == 6 and len(analysis['inputControls']) == 5
assert raw['retirement'] == dict(checked=13, alive=[])
assert analysis['notInvoked'] == ['EngineViewportContent', 'WorkbenchObservationDetails', 'WorkbenchRuntimeDebug']
rows = {r['name']: r for r in analysis['components']}
assert rows['PlayerDiagnosticPanelBody']['calls'] == rows['EngineViewport']['calls'] == 700
assert rows['Workbench']['calls'] == 4 and rows['WorkbenchRuntimeView']['calls'] == 1400
assert sorted(r['count'] for r in analysis['mutations']) == [56, 689, 689]
local_gate, local = gate('hidden-runtime-details', 'run-NGRvTJ')
details = local['cases'][0]['details']
assert details['rows']['original']['renders'] == 600 and details['rows']['candidate']['renders'] == 0
for row in details['rows'].values():
    assert row['visibleRenders'] == 600 and row['finalTick'] == 1210
    assert row['hiddenRefresh'] and row['panelRetained'] and row['outerReplacement'] and row['projectRemount'] and row['retired']
    assert row['sourceRouting'] and row['staleInert'] and row['markupStable'] and len(row['missingErrors']) == 2 and row['errors'] == []
ordinary = []
for prepared, capture, run in [('l9DoeB', '3577JS', 'run-ph0VTj'), ('CVeg9r', 'JJEK8v', 'run-nAe3aP')]:
    p = base / ('input-capture-page-prepared-'+prepared) / ('capture-'+capture)
    a = bound(p / 'input-latency-analysis.json')
    r = bound(p / 'result.json')
    bound(p.parent / 'prepared.json')
    g, _ = gate('input-diagnostics-off', run)
    assert len(a['negativeControls']) == 5 and a['upperBoundMs']['samples'] == 120
    assert r['retirement'] == dict(checked=13, alive=[]) and r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    ordinary.append(dict(raw=str(p / 'result.json'), gate=str(g), p95Ms=a['upperBoundMs']['p95'], budget=a['budget'], controls=a['negativeControls'], retirement=r['retirement']))
assert ordinary[0]['budget'] == 'PASS' and ordinary[1]['budget'] == 'FAIL'
assert ordinary[1]['p95Ms'] > 100 and ordinary[1]['p95Ms'] > ordinary[0]['p95Ms']+5
bound(base / 'hidden-runtime-details-restoration.json')
for row in restoration['sources']:
    bind(row['path'], row['restoredSha256'])
    bind(row['candidate'], row['candidateSha256'])
for name in ('N08-REACT-COMPONENT-WORK.json', 'N08-HIDDEN-RUNTIME-DETAILS.json'):
    bound(root / 'docs/development/contracts' / name)
for name in ('prepare-react-component-work.mjs', 'capture-react-component-work.mjs', 'analyze-react-component-work.py', 'check-hidden-runtime-details.mjs', 'prepare-hidden-details-control.mjs', 'capture-hidden-details-window.mjs'):
    bind(root / 'scripts/engine-product' / name)
for pattern in ('react-component-*.log', 'hidden-runtime-details-*.log'):
    for p in base.glob(pattern):
        if p.name != 'react-component-progress-record.log':
            bind(p)
for name in ('react-component-builder-before-lint-fix.mjs', 'hidden-runtime-details-check-before-import-fix.mjs', 'hidden-runtime-details-candidate-before-line-ending.tsx'):
    bind(base / name)
for name in ('hidden-runtime-details-types.log', 'hidden-runtime-details-lint.log', 'hidden-runtime-details-tools-final-lint.log', 'react-component-lint-fixed.log'):
    assert not (base / name).read_text(encoding='utf8').strip()
previous = base / 'retained-native-progress-i1wgahxx/result.json'
prior = bound(previous)
for p, h in prior['unchangedPresentationSources'].items():
    bind(p, h)
bind(__file__)
record = dict(identity='n08-react-component-progress/1', status='COMPONENT_WORK_MEASURED_HIDDEN_DETAILS_REJECTED_EXACTLY_RESTORED', qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              diagnostic=dict(gate=str(diagnostic_gate), analysis=str(folder / 'react-component-work-analysis.json'), components=analysis['components'], notInvoked=analysis['notInvoked'], mutations=analysis['mutations'], observerMs=analysis['mutationObserverMs'], controls=dict(component=6, input=5), inputP95Ms=analysis['inputP95Ms'], retirement=raw['retirement']),
              trial=dict(gate=str(local_gate), local=details, ordinary=ordinary, decision='REJECT_FIRST_CANDIDATE_INPUT_CRITERIA', secondCandidate='NOT_RUN', extraOrdinaryVisibilityProbe='NOT_RUN: stopped after first candidate failed; extracted actual branch lifecycle passed', restoration=restoration),
              sourceAliases=aliases, unchangedPresentationSources=prior['unchangedPresentationSources'], productionChanged=False,
              failuresPreserved=['First component-builder lint rejected a sort without comparator; exact prior builder preserved and set comparison fixed; no production change.',
                                 'First hidden-details test builder rewrote an import inside its TSX template and failed before Electron launch. Restricted replacement to the actual evidence-module import; original log/script retained.',
                                 'Initial candidate edit normalized Workbench line endings. Restored original CRLF before captures and rebuilt both ordinary arms; unused preliminary builds and exact LF candidate preserved.',
                                 'First control page preparation indexed the last character of a single-line PowerShell string, producing invalid JSON/undefined input. Reused the successful marker JSON log and prepared the page without restarting or changing any running capture.',
                                 'Candidate collection PASS contains input budget FAIL105.211ms; it is not performance acceptance. Source restoration occurred only after the original process completed.'],
              limitations=['Body timing excludes React reconciliation, subscription getSnapshot work and browser layout. A low body cost or high render count cannot prove the root callback bottleneck is solved.',
                           'Mutation counts describe grouped DOM changes, not layout self-time. The hidden-summary trial removed work but failed its predeclared ordinary criteria; one run does not prove a causal regression.',
                           'Previous palette optimization and nonflickering presentation sources retained exactly. No complete GPU/compositor/physical scanout or fullN08qualification claimed.'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='react-component-progress-', dir=base))
result = out / 'result.json'
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('react-component-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('新增真实普通120输入的组件函数/DOM有界计数：700次诊断面板body累计16.8ms、1400次RuntimeView12.3ms、700次EngineViewport7.1ms；Workbench仅4次，视口内容/观察详情/调试详情0次。DOM只有隐藏摘要Tick689、状态栏Tick689、底部计数56次文本更新，观察器自身13.5ms单列；6新增与5原输入负控、13进程回收通过，诊断P9593.855ms不作普通资格。新隐藏详情订阅候选真实提取游戏分支验证隐藏600更新面板渲染600→0、显示600仍全部更新、两次恢复最新至1210，隐藏内部刷新/元数据替换/项目切换/源定位/错误和挂载状态保留。普通冻结对照P9591.8075msPASS，候选105.211msFAIL100且超过对照+5，未运行第二候选/附加普通窗口切换探针，已精确恢复Workbench和RuntimeView；两次120输入/各5负控及13回收保留。类型/lint通过，首构建测试导入/脚本JSON解析失败和CRLF修复前快照保留。未把组件次数下降当作端到端改善，防闪烁与已有palette优化源码未改，N08验收仍NOT_RUN。')
task['implementation']['remaining'][0] = 'React函数体实测很小，主要根更新包围时间仍需区分订阅getSnapshot、协调/提交与浏览器布局；不能以组件次数归因为主要耗时。隐藏摘要冻结虽消除600次渲染但普通候选105.211ms失败已恢复，不重复此前诊断回调稳定化或该隐藏订阅试验。继续从实际缓存等待/候选帧发布链路减少端到端工作并完成当前完整性能档案；保持固定UI/保留缓冲/RAF-only/0与4ms及原数值隔离。听音与管理员堆采样暂缓不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), bindings=len(hashes), aliases=len(aliases), decision='REJECTED_AND_RESTORED', controlP95=ordinary[0]['p95Ms'], candidateP95=ordinary[1]['p95Ms'])))
