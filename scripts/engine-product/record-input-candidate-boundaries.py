"""Record current candidate-boundary diagnosis without promoting qualification."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    with path.open('rb') as stream: digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or digest == expected, path
    hashes[str(path)] = digest
    return path


contract = bind('docs/development/contracts/N08-INPUT-CANDIDATE-BOUNDARIES.json')
spec = read(contract)
for row in spec['sources']: bind(row['path'], row['sha256'])
gate_path = bind('artifacts/engine-functional/N08/input-candidate-boundaries/run-pVOQdE/result.json')
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for p, h in {**gate['hashes'], **gate.get('artifactHashes', {})}.items(): bind(p, h)
for name in ['studio-engine-profile-prepared-GoS9JX', 'input-composed-marker-prepared-X2HZx0', 'input-capture-page-prepared-gKZhS8']:
    p = read(bind(base/name/'prepared.json'))
    assert p['profile']['objects'] == 1198 and not p['installed'] and not p['activeClientReplaced']
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for source, digest in p[key].items(): bind(source, digest)
folder = base/'input-capture-page-prepared-gKZhS8/capture-d8Mfq8'
raw_path = bind(folder/'result.json')
raw = read(raw_path)
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['sourcePreserved'] and raw['webglContext']['desynchronized'] is False
assert raw['webglContext']['preserveDrawingBuffer'] is True
analyses = {}
for name in ['input-candidate-boundaries-analysis.json', 'current-queue-input-validation.json',
             'original-candidate-event-projection/current-presentation-queue-analysis.json']:
    a = read(bind(folder/name))
    for p, h in a['hashes'].items(): bind(p, h)
    analyses[name] = a
phases = analyses['input-candidate-boundaries-analysis.json']
pixels = analyses['current-queue-input-validation.json']
assert phases['status'] == 'FULL120_CANDIDATE_PHASES_ATTRIBUTED' and len(phases['cohort']) == 120
assert len(phases['candidates']) == 706 and len(phases['negativeControls']) == 9
assert len(phases['originalNegativeControls']) == 14
assert pixels['status'] == 'COLLECTION_VALIDATED' and pixels['budget'] == 'FAIL'
assert pixels['upperBoundMs']['samples'] == 120 and len(pixels['negativeControls']) == 5
assert pixels['commits'] == 1572 and raw['presentationInputTrace']['overflow'] == 0
assert len(raw['presentationInputTrace']['rows']) == 18461
tails = phases['summary']['tailInputs']
assert len(tails) == 9 and sum(not t['candidate']['animationFences'] for t in tails) == 8
assert all(t['olderCandidates'] == 1 for t in tails if not t['candidate']['animationFences'])
failures = [
    dict(kind='BUILD_ADAPTER_ANCHOR', exit=1,
         reason='Initial changes-array anchor matched both renderer and scheduler. Unique renderer-context anchor repaired before building or launching.',
         log=str(bind(base/'input-candidate-boundaries-build.log')),
         source=str(bind(base/'input-candidate-boundaries-before-anchor-fix.mjs'))),
    dict(kind='LEGACY_INPUT_ANALYZER_TRACE_BOUND', exit=1,
         reason='analyze-input-latency.py rejects18461 diagnostic rows atits original16384bound. Existing validate-current-queue-input.py applies its preexisting32768 diagnostic contract and preserves all120pixel/ledger checks and5negativecontrols. Original analyzer unchanged; no failed bound waived for ordinary input.'),
]
for p in [pathlib.Path(__file__), 'scripts/engine-product/input-candidate-boundaries.mjs',
          'scripts/engine-product/analyze-input-latency.py', base/'input-candidate-boundaries-build-final.log',
          'docs/development/contracts/N08-CPU-READY-CUTOVER.json']:
    bind(p)
for d in base.glob('input-candidate-boundaries-adapter-*'):
    for p in d.iterdir():
        if p.is_file(): bind(p)
bind(spec['baseline'])
record = dict(identity='n08-input-candidate-boundaries-progress/1',
    status='CURRENT_CANDIDATE_PHASES_ATTRIBUTED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), contract=str(contract),
    gate=dict(path=str(gate_path), cases=gate['cases']), productionUnchanged=spec['sources'],
    raw=str(raw_path), phases=phases['summary'], input=pixels['upperBoundMs'],
    observer=pixels['acceptedObserverMs'], retirement=raw['retirement'], failures=failures,
    negativeControls=dict(candidate=phases['negativeControls'], queue=phases['originalNegativeControls'], pixels=pixels['negativeControls']),
    findings=[
        'All120inputs attributed through706completecandidates;18461/32768events,nooverflow,1572commits,28negativecontrols,13normalretirements. No ordinary production changes.',
        'Input P95108.1559ms fails100ms. Commit-to-candidate-startP9523.9ms,start-to-ready19.7ms,ready-to-publication9.8ms are independent quantiles,not additive.',
        '59inputs first publish anolder picture;62observe at leastone pendingmainfence beforefreshcandidate start. Nine inputs exceed100ms;8freshcandidates have noanimationGPUfence andall8firstpublishanolderpicture.',
        'This points further work toward waitingforolderwholeframes andCPUpreparation. It doesnotestablish cancellingcandidateshelps; earlierready/pending/CPU-onlyreplacement andmainGPUoverlap remainedrejected.',
        'Current-generation trace follows alpha-location and fallback-only-work changes; historical completecandidate diagnostics remainhistorical. No repeated baseline is substituted forperformancequalification.',
    ], next='Inspect whether immutable CPU preparation can be reused across candidate lifetimes without repeated work or new GPU overlap. Freeze any concrete new ownership boundary and compare complete ordinary input before retaining it; do not repeat rejected cutover or addpolls from these correlations.',
    targetedLintExit=0, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='input-candidate-boundaries-progress-', dir=base))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('input-candidate-boundaries-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前保留生产源补齐120输入/706完整候选阶段边界，18461/32768事件无溢出，1572提交、28负控和13进程正常回收。输入P95=108.1559ms仍FAIL；提交到候选开始23.9ms、候选准备19.7ms、准备好到发布9.8ms均为独立P95，不相加。59输入先发布旧帧、62输入在新候选开始前观察到主屏障未就绪；9次超100ms中8次新候选无动画GPU等待且先发布旧画面，仅作为关联。保留构建锚点重复和旧16384行分析器拒绝，使用已有32768行分析器完成原像素/账本校验。未改生产逻辑、不重试先前无收益的候选替换/主屏障重叠；资格仍NOT_RUN。')
task['implementation']['remaining'][0] = '继续解决普通输入100ms和完整帧16.7ms预算：当前生产普通对照106.4054ms、阶段诊断108.1559ms仍FAIL。新诊断9次超预算中8次无新动画GPU等待且先发布旧画面；检查CPU准备是否能在候选生命周期之间复用，避免重复工作，不凭关联重复已否决的替换/重叠/增轮询策略。保持完整验证、原负载、60Hz权威Tick、RAF-only、两次准备和无闪烁设置；全预设/重复/设备资格未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), status=record['status'])))
