"""Bind the receiver/RAF diagnostic, including its original precision failure."""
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


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or expected == digest, path
    hashes[str(path)] = digest
    return path


contracts = [root / 'docs/development/contracts' / name for name in ['N08-INPUT-RENDERER-BLOCKS.json', 'N08-INPUT-RENDERER-RAF-PRECISION.json']]
spec, precision = map(read, contracts)
for source in spec['sources'] + [precision['source']]:
    bind(source['path'], source['sha256'])
gates = []
for name, expected in [('run-FSpFaS', 'FAIL'), ('run-V7rHcF', 'PASS')]:
    path = bind(root / 'artifacts/engine-functional/N08/input-renderer-blocks' / name / 'result.json')
    gate = read(path)
    assert gate['status'] == expected and [c['status'] for c in gate['cases']] == [expected]
    assert not gate['skips'] and not gate['changedInputs']
    assert len(gate['failures']) == (1 if expected == 'FAIL' else 0)
    for mapping in [gate['hashes'], gate.get('artifactHashes', {})]:
        for source, digest in mapping.items():
            bind(source, digest)
    gates.append(dict(path=str(path), status=expected, cases=gate['cases']))
assert 'rafs.every' in gates[0]['cases'][0]['error']
for folder in ['studio-engine-profile-prepared-Y3z9RU', 'input-composed-marker-prepared-HDVrXm', 'input-capture-page-prepared-Zf2E6j']:
    path = bind(base / folder / 'prepared.json')
    prepared = read(path)
    assert prepared['profile']['objects'] == 1198 and not prepared['installed'] and not prepared['activeClientReplaced']
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for source, digest in prepared[key].items():
            bind(source, digest)

failed_path = bind(base / 'input-capture-page-prepared-Zf2E6j/capture-P9Y22o/result.json')
failed = read(failed_path)
assert failed['status'] == 'FAIL' and len(failed['inputs']) == 120
invalid = [e for e in failed['presentationInputTrace']['rows'] if e[0] == 17 and e[4] > e[1]]
assert len(invalid) == 1 and 0 < invalid[0][4]-invalid[0][1] < 0.000001
retirement_path = bind(base / 'input-renderer-blocks-failed-retirement.json')
retirement = read(retirement_path)
bind(retirement['source'], retirement['sourceSha256'])
assert retirement['checked'] == 13 and retirement['alive'] == []
assert failed['cleanupExit'] == dict(code=0, signal=None)
raw_path = bind(base / 'input-capture-page-prepared-Zf2E6j/capture-KwPxUM/result.json')
raw = read(raw_path)
assert raw['status'] == 'PASS' and raw['retirement'] == dict(checked=13, alive=[])
assert raw['exit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
analyses = {}
for relative in ['input-renderer-blocks-analysis.json', 'current-queue-input-validation.json', 'original-event-projection/current-presentation-queue-analysis.json']:
    path = bind(raw_path.parent / relative)
    report = read(path)
    for source, digest in report['hashes'].items():
        bind(source, digest)
    analyses[relative] = report
blocks = analyses['input-renderer-blocks-analysis.json']
pixels = analyses['current-queue-input-validation.json']
assert blocks['status'] == 'FULL120_OBSERVED_WORK_PARTITIONED' and len(blocks['cohort']) == 120
assert len(blocks['negativeControls']) == 9 and len(blocks['originalNegativeControls']) == 14
assert pixels['status'] == 'COLLECTION_VALIDATED' and pixels['budget'] == 'FAIL' and len(pixels['negativeControls']) == 5
assert pixels['commits'] == 1581 and pixels['upperBoundMs']['samples'] == 120
assert len(blocks['receiverSpans']) == 1197 and len(blocks['raf']) == 956
assert len(blocks['summary']['tailInputs']) == 29
for p in contracts + [pathlib.Path(__file__), pathlib.Path('scripts/engine-product/capture-input-renderer-blocks.mjs')]:
    bind(p)
for p in base.glob('input-renderer-blocks*.log'):
    if p.name != 'input-renderer-blocks-progress.log':
        bind(p)
for pattern in ['input-renderer-blocks-adapter-*', 'input-renderer-precision-adapter-*']:
    for folder in base.glob(pattern):
        for p in folder.rglob('*'):
            if p.is_file():
                bind(p)
previous = bind(spec['baseline'])
record = dict(
    identity='n08-input-renderer-blocks-progress/1', status='RECEIVER_AND_RAF_DIAGNOSTIC_COMPLETE_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous), contracts=[str(p) for p in contracts],
    gates=gates, productionUnchanged=spec['sources'], raw=str(raw_path), summary=blocks['summary'], inputBudget=pixels['budget'],
    failedFirstCapture=dict(path=str(failed_path), status='FAIL', invalidRafRows=invalid, cleanupExit=failed['cleanupExit'], separateRetirement=retirement),
    negativeControls=dict(renderer=blocks['negativeControls'], originalQueue=blocks['originalNegativeControls'], pixelInput=pixels['negativeControls']),
    findings=[
        'Complete120-input diagnostic:21443 rows without overflow,1197 balanced nonoverlapping receivers,956 RAF entries,1581 ledger commits,normal exit and13 owners retired. Original pixel and queue assertions plus28 corruption checks pass. Collection PASS is not budget PASS.',
        'Receiver duration median0.9/P951.2ms,maximum22.2ms. Input commit-to-publication receiver occupancy P951.9ms versus interval P9550.3ms. Typical receiver work does not explain most of this interval; the isolated long callback remains recorded.',
        'Draw callback P9510ms and preparation callback P959ms include synchronous JS and driver calls. Commit-to-publication unobserved remainder P9530.4ms is not GPU execution time. Independent quantiles cannot be added.',
        'RAF supplied timestamp offset P956.9ms,maximum21.5ms; this is callback offset,not measured missed hardware vsync or physical display. Task0ms beyond-delay P954.5ms,task4ms P952.1ms; neither provides new evidence to change the existing two checks.',
        '40of120 inputs observe an old publication before their fresh picture.29 inputs exceed100ms; both old-publication and no-old-publication cases occur. This association does not establish that canceling/replacing pending candidates helps; earlier rejected strategies remain rejected.',
        'First complete120-input capture failed an overstrict observer timestamp assertion at24043.19999998808 versus24043.2ms. Preserved asFAIL. Observer-only repair allows one nanosecond,retains signed raw offsets,and still rejects a1ms future timestamp. No input budget or production scheduling change.',
        'Latest diagnostic P95129.7184ms fails100ms. All production source and complete build hashes verified unchanged. User-confirmed no whole-window flicker remains recorded; synchronized preserved context and RAF-only publication unchanged.',
    ],
    next='Keep production unchanged until a distinct optimization has causal evidence. Focus on the complete commit-to-fresh-publication path and measured draw/preparation CPU or driver work. Do not repeat receiver ownership shortcuts,static visibility shortcuts,extra timer polls or stale-candidate replacement based only on aggregate correlation. Normal-entry repetitions and full preset/frame/device qualification remain unfinished.',
    limitations=blocks['limitations'] + ['N06 listening remains deferred; N08-01 Windows heap privilege remains pending. N08-02 acceptance remains NOT_RUN.'],
    hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='input-renderer-blocks-progress-', dir=base)) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('input-renderer-blocks-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out.parent / 'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐当前普通入口接收回调与RAF时间戳隔离诊断：120输入、21443行、1197接收配对、956RAF、1581提交、13进程正常回收及28负控通过；生产哈希不变。接收P95 1.2ms，提交到发布中接收占用P95 1.9ms，不能解释整体50.3ms；draw/preparation回调P95 10/9ms，未观测余量30.4ms不归作GPU时间。40输入先发布旧帧，29输入超100ms，保留关联边界；诊断P95 129.7184ms FAIL。首轮完整采样因约1.19e-8ms RAF舍入误差失败原样保留并单独核对13回收；仅诊断比较容差改为1纳秒，不改预算/原时间戳/生产调度。用户确认无整窗闪烁，资格未推进。')
task['implementation']['remaining'][0] = '继续解决普通输入超100ms；当前隔离诊断129.7184ms FAIL，生产路径未改。接收回调典型占用较小，不继续无收益的所有权微优化；依据提交到新画面的完整关键路径和draw/preparation的CPU/驱动实测选择新改动。未观测余量不等于GPU，旧帧关联不证明替换策略有效，无新因果证据不重复已撤回候选/额外轮询。完整普通预设、重复、完整帧和设备资格仍待验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), negativeControls=28, inputP95=pixels['upperBoundMs']['p95'], status=record['status'])))
