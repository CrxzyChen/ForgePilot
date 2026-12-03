"""Bind the ordinary timer attribution and rejected bounded scheduling trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, aliases = {}, []


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


candidate_path = base / 'main-fence-age-rejected-wexysd35/candidate.json'
candidate = read(candidate_path)
frozen = {str(pathlib.Path(s['path']).resolve()).lower(): s for s in candidate['sources']}


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    value = sha(p)
    if expected is not None and value != expected:
        row = frozen.get(str(p).lower())
        assert row and row['sha256'] == expected, (str(p), expected, value)
        original = p
        p = pathlib.Path(row['snapshot'])
        value = sha(p)
        assert value == expected
        alias = dict(source=str(original), snapshot=str(p), sha256=value)
        if alias not in aliases:
            aliases.append(alias)
    hashes[str(p)] = value
    return p


def bound(p):
    d = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for name, value in d.get(key, {}).items():
            bind(name, value)
    return d


def gate(task, run, count, status='PASS'):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    g = bound(p)
    assert g['status'] == status and len(g['cases']) == count
    assert not g['changedInputs'] and not g['skips']
    if status == 'PASS':
        assert not g['failures'] and all(c['status'] == 'PASS' for c in g['cases'])
    else:
        assert g['failures']
    return dict(path=str(p), cases=g['cases'], status=status)


prior = bound(base / 'early-fence-progress-3rd0jmzx/result.json')
for p, value in prior['productionSources'].items():
    assert sha(p) == value
    bind(p, value)
bound(candidate_path)
spec = bound(root / 'docs/development/contracts/N08-MAIN-FENCE-AGE-PREPARATION.json')
for s in spec['sources']:
    assert sha(s['path']) == s['sha256']
    bind(s['snapshot'], s['sha256'])
for s in candidate['sources']:
    bind(s['snapshot'], s['sha256'])

parts_path = base / 'input-capture-page-prepared-xrO4PA/capture-WkQqXX/post-cache-poll-parts.json'
parts = bound(parts_path)
assert len(parts['rows']) == 79 and len(parts['negativeControls']) == 4
assert len(parts['originalExcludedFences']) == 3
native_path = parts_path.parent / 'native-wait-partition-analysis.json'
native = bound(native_path)
checks = [gate('presentation-scheduler', 'run-g5de22', 3),
          gate('viewport-scheduler-owner', 'run-oy8QcB', 2),
          gate('early-candidate-scheduler', 'run-PaDlen', 2),
          gate('main-fence-age', 'run-7HRUtB', 2)]
window_failure = gate('render-worker-picture-window', 'run-xUPbEj', 2, 'FAIL')
window = gate('render-worker-picture-window', 'run-WbLqsi', 2)
w = window['cases'][0]['details']
assert w['actualPngEqual'] and w['pointerEqual'] and w['devicePngEqual'] and w['ownedAfterClose'] == 0
assert w['asyncProbe']['fences'] == w['asyncProbe']['deleted'] == 23
assert not w['asyncProbe']['errors'] and w['asyncProbe']['blockingWaits'] == 0
trials = []
for label, run, folder in [
    ('control', 'run-kGFY9p', 'input-capture-page-prepared-CeFBve/capture-X02COh'),
    ('candidate-1', 'run-gQTWoS', 'input-capture-page-prepared-GBqBfZ/capture-q8EQ2y'),
    ('candidate-2', 'run-Ju3Cbu', 'input-capture-page-prepared-GBqBfZ/capture-cZbKAX'),
]:
    g = gate('input-diagnostics-off', run, 1)
    raw_path = base / folder / 'result.json'
    raw = bound(raw_path)
    analysis = bound(base / folder / 'input-latency-analysis.json')
    assert raw['status'] == 'PASS' and raw['retirement'] == dict(checked=13, alive=[])
    assert len(analysis['negativeControls']) == 5 and analysis['upperBoundMs']['samples'] == 120
    assert analysis['upperBoundMs']['p95'] == raw['measurement']['input']['p95UpperBoundMs']
    trials.append(dict(label=label, gate=g['path'], raw=str(raw_path), p95=analysis['upperBoundMs']['p95'],
                       negativeControls=analysis['negativeControls'], retirement=raw['retirement']))
assert all(t['p95'] > trials[0]['p95'] for t in trials[1:])
for name in ('main-fence-age-check-3.log', 'main-fence-age-check-4.log'):
    assert not bind(base / name).read_text(encoding='utf-8-sig').strip()
for name in ('check-main-fence-age.mjs', 'check-main-fence-age-window.mjs', 'analyze-post-cache-poll-parts.py'):
    bind(root / 'scripts/engine-product' / name)
for p in base.glob('main-fence-age-*.log'):
    # The current redirected output is still open; bind it in final verification.
    if p.name != 'main-fence-age-progress-record.log':
        bind(p)
bind(__file__)
record = dict(identity='n08-main-fence-age-progress/1',
              status='ORDINARY_WAIT_PARTITION_VALIDATED_AGE_CANDIDATE_REJECTED',
              qualification='NOT_RUN', productionChanged=False,
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              prior=str(base / 'early-fence-progress-3rd0jmzx/result.json'),
              productionSources=prior['productionSources'], candidate=str(candidate_path),
              timerAnalysis=str(parts_path), nativePartition=str(native_path),
              timerGroups=parts['groups'], checks=checks, window=window,
              preservedFixtureFailure=window_failure, trials=trials,
              decision='REJECT_NO_ORDINARY_INPUT_BENEFIT',
              findings=[
                  'Current first8input trace,79 cache-to-poll intervals,4 new negative controls;3 ambiguous original fences remain excluded. Main second-task19 intervals total98.317ms:74.109ms remaining timer delay,20.991ms after estimated due,3.217ms callback before poll. Timer deadline estimate is not an exact OS deadline.',
                  'Existing exclusive cache-wait union122.465ms: deserialize7.003ms,GC5.029ms,layout/paint29.650ms,browser-other15.299ms,JS-callback scopes51.684ms. Callback scope is not proven native self time; duplicated compatibility alias must not be summed. These are bounded diagnostic cohorts, not end-to-end percentages.',
                  'Candidate only uses already-submitted main fence age for second task; animation keeps4ms,max2 tasks,RAF-only publication,preserved drawing buffer and synchronized context unchanged. Original7 scheduler assertions and2 new cases pass.',
                  'Original window fixture failed compilation because frozen renderer and live importing viewport had different exports. Corrected reference freezes both through the already-frozen3-file contract; original2 pixel/input/device/lifetime cases pass,23/23 syncs retired. Original failure retained.',
                  'Ordinary120-input controlP9591.4614ms, candidates98.6765/94.2351ms. Each validates5 original negative controls and13 retired owners. Both miss frozen>=5ms improvement; no further retries. Candidate3files preserved and production restored byte-for-byte.',
                  'No retained optimization or broader performance qualification claimed. N08A1/A2/A3 remainNOT_RUN; N06listening/N08-01privilegedheap deferrals unchanged.'
              ],
              next='Keep nonflicker production. Prioritize actual repeated callback/preparation CPU work and browser layout/paint from the ordinary trace. Do not equate wall timer delay with removable input latency or retry unchanged age/fixed1ms/extra-task candidates. GC and deserialization are measured smaller contributors in this cache-wait cohort.',
              aliases=aliases, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='main-fence-age-progress-', dir=base))
p = out / 'result.json'
p.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('main-fence-age-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('普通first8input trace的79段cache许可后轮询等待按原生timer/RAF标识细分，4新负控制通过并保留3歧义fence排除。主帧第二任务19段共98.317ms，其中剩余定时器74.109ms、到期后排队20.991ms、回调前缀3.217ms。冻结并试验仅按已提交主帧fence年龄缩短第二任务间隔，原7调度断言+2新控制通过；真实窗口2例像素/输入/设备恢复通过且23同步对象全部释放，夹具版本混用编译失败保留。普通120输入对照P95 91.4614ms，候选两轮98.6765/94.2351ms，均无收益，拒绝并逐字节恢复3生产文件；每轮5负控制与13所有者退出验证通过。防闪烁及N08资格状态不变。')
task['implementation']['remaining'][0] = '保持现有防闪烁路径；继续针对普通回调/预备工作与浏览器布局绘制的具体重复CPU工作定位。缓存等待并集中反序列化7.003ms、GC5.029ms较小，回调作用域51.684ms不可冒充原生self耗时。主fence年龄缩短第二任务方案普通两轮均无收益已撤回，不同样重试；定时器墙钟等待不能直接视作可减少的输入延迟。N08A1/A2/A3仍NOT_RUN，N06听音/N08-01特权堆采样暂缓不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(p), bindings=len(hashes), aliases=len(aliases), trials=trials, productionChanged=False)))
