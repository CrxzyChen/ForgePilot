"""Bind early preparation implementation, actual behavior, and retained failures."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes, archived = {}, {}


def include(p):
    hashes[str(p)] = sha(p)


for p in ['artifacts/engine-product/N08/early-candidate-before-3qygz7h3/result.json',
          'artifacts/engine-product/N08/early-candidate-first-dl94ncfb/result.json']:
    include(p)
    for row in read(p)['sources']:
        assert sha(row['snapshot']) == row['sha256']
        archived[key(row['source']), row['sha256']] = row['snapshot']
        include(row['snapshot'])
for p in ['artifacts/engine-product/N08/early-candidate-error-SmtupW/check-first.mjs',
          'artifacts/engine-product/N08/early-candidate-error-cY8LTv/check-second.mjs']:
    include(p)
    archived[key('scripts/engine-product/check-early-candidate-error.mjs'), sha(p)] = p


def bind(mapping):
    for p, h in mapping.items():
        if sha(p) == h:
            include(p)
        else:
            snapshot = archived.get((key(p), h))
            assert snapshot, p
            assert sha(snapshot) == h
            include(snapshot)


def gate(path, count, status='PASS'):
    g = read(path)
    assert g['status'] == status and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == sum(c['status'] == 'FAIL' for c in g['cases'])
    if status == 'PASS':
        assert g['failures'] == []
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


def raw_for(g):
    paths = [p for p in g['artifactHashes'] if pathlib.Path(p).name == 'result.json'
             and pathlib.Path(p).parent.name.startswith('capture-')]
    assert len(paths) == 1
    return pathlib.Path(paths[0]), read(paths[0])


initial = [
    ('N08/presentation-scheduler/run-WiimB1', 3),
    ('N08/viewport-scheduler-owner/run-tra4ES', 2),
    ('N08/early-candidate-scheduler/run-FmiNkI', 2),
    ('R15/studio-controller-prewarm/run-42ao01', 2),
]
for path, count in initial:
    gate('artifacts/engine-functional/' + path + '/result.json', count)
checks = {}
for name, path, count in [
    ('scheduler', 'N08/presentation-scheduler/run-aXfrSx', 3),
    ('owner', 'N08/viewport-scheduler-owner/run-oRWphD', 2),
    ('early', 'N08/early-candidate-scheduler/run-ehjbLi', 2),
    ('frameSource', 'R16/viewport-frame-source-unit/run-c4YEyN', 3),
]:
    p = 'artifacts/engine-functional/' + path + '/result.json'
    gate(p, count)
    checks[name] = p
overlap_path = 'artifacts/engine-functional/R15/studio-controller-prewarm/run-bxifD2/result.json'
overlap = gate(overlap_path, 2)
browser = gate(overlap['cases'][0]['details']['path'], 1)
assert browser['cases'][0]['details']['actualNormalFrames'] == 20
assert overlap['cases'][1]['details']['wholeFrameReferencesExact']
checks['originalBrowserAndWholePixels'] = overlap_path
device_path = 'artifacts/engine-functional/N08/early-candidate-device/run-zZTouh/result.json'
device = gate(device_path, 2)
for case in device['cases']:
    d = case['details']
    assert d['devicePixelsIdentical'] and d['trackedAfterClose'] == 0
    assert d['probe']['ownedSyncs'] == d['probe']['blockingWaits'] == d['probe']['readbacksBeforeReady'] == 0
    assert d['probe']['errors'] == []
checks['device'] = device_path
error_failed_path = 'artifacts/engine-functional/N08/early-candidate-error/run-20Poui/result.json'
gate(error_failed_path, 2, 'FAIL')
error_path = 'artifacts/engine-functional/N08/early-candidate-error/run-FxS5er/result.json'
errors = gate(error_path, 2)
for case in errors['cases']:
    d = case['details']
    assert d['saved'] == d['earlyCalls'] == 1
    assert d['contentReplaced'] and d['observed'] and d['trackedAfterClose'] == 0
checks['failureAcrossContentReplacement'] = error_path
guard_path = 'artifacts/r10-architecture/P68-01/run-NXKJre/result.json'
gate(guard_path, 4)
checks['architecture'] = guard_path

timeline_path = 'artifacts/engine-functional/N08/early-candidate-timeline/run-woksta/result.json'
timeline = gate(timeline_path, 1)
raw_path, raw = raw_for(timeline)
analysis_path = raw_path.parent / 'early-candidate-analysis.json'
analysis = read(analysis_path)
bind(analysis['bindings'])
include(analysis_path)
assert analysis['completed'] == analysis['candidates'] == 49
assert analysis['submittedInPreparation'] == 44
assert analysis['unfinished'] == [] and analysis['unattributedCpuMs'] == 0
assert len(analysis['negativeControls']) == 7
assert raw['retirement'] == dict(checked=13, alive=[])
assert raw['exit'] == dict(code=0, signal=None)
assert raw['measurement']['runtimeStatus'] == 'paused'
ledger = read(raw_path.parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0

ordinary_path = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-YPNIEr/result.json'
ordinary = gate(ordinary_path, 1, 'FAIL')
window_path, window = raw_for(ordinary)
ledger = read(window_path.parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert window['cleanupExit'] == dict(code=0, signal=None) and not window.get('forcedCleanup')
assert len(ledger['commits']) == 158

for name in ['original-scheduler', 'original-owner', 'typecheck', 'browser', 'scheduler', 'lint',
             'scheduler-final', 'original-scheduler-final', 'original-owner-final', 'lint-final',
             'guard', 'browser-final', 'frame-source', 'trace-prepare', 'device', 'ordinary-prepare',
             'trace-capture', 'trace-analysis', 'ordinary', 'typecheck-final', 'error-lint',
             'error', 'error-second', 'error-third', 'error-lint-final']:
    include(root / ('artifacts/engine-product/N08/early-candidate-' + name + '.log'))
for name in ['typecheck-final', 'lint-final', 'error-lint-final']:
    assert not (root / ('artifacts/engine-product/N08/early-candidate-' + name + '.log')).read_text(encoding='utf8').strip()
for p in ['docs/development/contracts/N08-EARLY-CANDIDATE.json',
          'docs/development/contracts/N08-EARLY-CANDIDATE-TIMELINE.json',
          'artifacts/engine-product/N08/viewport-owner-progress-mexup4nr/result.json', __file__]:
    include(p)
record = dict(
    identity='n08-early-candidate-progress/1', status='ORDINARY_EARLY_CANDIDATE_IMPLEMENTED_AND_VERIFIED', qualification='NOT_RUN',
    implementation='Warm ordinary preparation may start one absent same-scope candidate with the latest committed resource closure before RAF. Both early submission and continuation share one timer and two attempts per RAF interval. No cold/size/resource/device recovery starts early; generator draw-ready barrier retains RAF-only painting, Tick and hit-region publication. Nonpreserved contexts restore the old owned image. Preparation error survives content effect replacement in a mount-owned ref, cleared on hide/unmount.',
    checks=checks,
    timeline=dict(gate=timeline_path, analysis=str(analysis_path), measurement=raw['measurement'], retirement=raw['retirement'],
                  metrics={k: analysis[k] for k in ['candidates', 'completed', 'submittedInPreparation', 'firstPollReady',
                           'firstPollInPreparation', 'submitToFirstPollMs', 'submitToValidationMs', 'validationMs',
                           'drawCpuMs', 'preparationCallbacks', 'preparationCpuMs', 'completedFrameCpuMs', 'schedulerWork']}),
    ordinary=dict(gate=ordinary_path, raw=str(window_path), status=window['status'], progress=window['progress'],
                  overload=window['failedRuntime']['hostScheduleOverload'], commits=len(ledger['commits']), omitted=0,
                  cleanupExit=window['cleanupExit'], retirement=window.get('retirement')),
    retainedFailures=dict(initialLint='artifacts/engine-product/N08/early-candidate-lint.log',
                          errorAdapterBeforeBrowser='artifacts/engine-product/N08/early-candidate-error.log',
                          errorSelectorGate=error_failed_path),
    limitations=[
        '44of49completed GPU candidates start in preparation in the ordinary instrumented window. Submission-to-validation P9523.5ms and combined preparation+draw CPU P9521.3ms remain above the target. These short failed windows do not establish a statistically qualified improvement.',
        'All49first polls were pending;58queued preparation cancellations and296callbacks remain explicit. No claim of actual GPU elapsed duration, compositor/scanout or physical input latency.',
        'Instrumented runtime paused at248with121.008451ms debt; ordinary window paused at158with106.021581ms debt after114draws. Ordinary cleanup exit0 does not prove the final13PID/12corruption qualification, which was not reached.',
        'Original ordinary20frames and exact overlapping121/135whole pictures pass on both context modes. Device recovery and controlled early error across committed replacement pass; instrumentation does not qualify timing.',
        'Initial lint method-binding/test-declaration issues and diagnostic adapter/selector failures are retained. Fixes changed syntax or the test harness only; no original assertions, GPU validation or authority budgets were relaxed.',
        'Actual listening, elevated heap terminal and other explicit device deferrals remain pending. No installation/publication or completed performance task is claimed.'
    ], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('early-candidate-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='early-candidate-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通预热视口可在RAF前启动单个同作用域GPU候选，提前提交和续跑共享单定时器/每RAF两次上限，完整校验后仍由RAF发布画面与Tick；准备失败跨内容替换保留。原20帧与两种上下文重叠121/135完整像素、实际缩放/设备恢复/零资源释放及两种上下文错误显示检查通过。短测44/49候选实际提前提交，但合计CPU P95仍21.3ms且Tick248积压暂停，普通窗口Tick158/114绘制同样失败；全部失败保留，未计性能通过。')
task['implementation']['remaining'][0] = '继续解决普通入口持续积压与完整帧CPU成本：提前提交已进入真实路径，但合计CPU P95约21.3ms、普通窗口仍超过100ms欠账。结合现有分段/主进程证据推进原生进程I/O与Worker所有权或被证实的重复成本，不能仅继续调整RAF/定时器或把单次时延差当资格；保持完整校验、原始规模与60Hz/100ms，完成全部负载/DPI/重复/真实呈现/输入/长期资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary=record['ordinary']['status'], qualification='NOT_RUN'), ensure_ascii=True))
