"""Record bounded native attribution, including the failed diagnostic precheck."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
hashes = {}


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    path = str(path)
    digest = hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()
    assert expected is None or digest == expected, path
    hashes[path] = digest


def report(path):
    value = read(path)
    for field in ['hashes', 'artifactHashes', 'sourceHashes', 'projectHashes']:
        for p, h in value.get(field, {}).items():
            bind(p, h)
    bind(path)
    return value


contracts = ['docs/development/contracts/N08-INPUT-NATIVE-STAGES.json',
             'docs/development/contracts/N08-INPUT-NATIVE-CAPTURE-IDENTITY.json']
for path in contracts:
    for row in read(path)['sources']:
        bind(row['path'], row['sha256'])
    bind(path)
gates = ['artifacts/engine-functional/N08/input-native-stages/run-t2doXH/result.json',
         'artifacts/engine-functional/N08/input-native-stages/run-ya9gE9/result.json']
for index, path in enumerate(gates):
    gate = report(path)
    expected = 'FAIL' if index == 0 else 'PASS'
    assert gate['status'] == expected and len(gate['cases']) == 1 and gate['cases'][0]['status'] == expected
    assert not gate['skips'] and not gate['changedInputs'] and len(gate['failures']) == (index == 0)
    if index == 0:
        failed_path = 'artifacts/engine-product/N08/input-capture-page-prepared-kwDFBD/capture-mOgycq/result.json'
        failed_raw = read(failed_path)
        bind(failed_path)
        assert len(failed_raw['inputs']) == 0
    else:
        raw_path = gate['cases'][0]['details']['raw']
raw = read(raw_path)
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
assert raw['inputSummary']['samples'] == 120 and raw['inputSummary']['budget'] == 'FAIL'
base = pathlib.Path(raw_path).parent
analyses, negatives = {}, []
for name in ['current-presentation-queue-analysis', 'current-queue-input-validation', 'input-host-stages-analysis',
             'input-worker-stages-analysis', 'input-native-stages-analysis']:
    path = base/(name+'.json')
    analysis = report(path)
    analyses[name] = str(path)
    negatives.extend(dict(analysis=name, control=c) for c in analysis['negativeControls'])
    negatives.extend(dict(analysis=name, control=c) for c in analysis.get('queueNegativeControls', []))
assert len(negatives) == 53
native = read(analyses['input-native-stages-analysis'])
assert len(native['native']) == 64 and len(native['clients']) == 120 and len(native['inputOverlaps']) == 7
queue = read(analyses['current-presentation-queue-analysis'])
tail = [r for r in queue['cohort'] if r['upperBoundMs'] > 100]
assert len(tail) == 9 and all(r['oldPublications'] == 1 for r in tail)
retirement_path = 'artifacts/engine-product/N08/input-native-stages-failed-retirement.json'
assert read(retirement_path)['alive'] == []
bind(retirement_path)
prepared_path = 'artifacts/engine-product/N08/input-capture-page-prepared-kwDFBD/prepared.json'
prepared = report(prepared_path)
marker_path = prepared['inputCompanion']['parent'] if 'inputCompanion' in prepared else None
# Bind the known complete build and both preparatory receipts; the capture gate
# also binds copied fixture and executable identities.
report('artifacts/engine-product/N08/studio-engine-profile-prepared-1BefJv/prepared.json')
marker_log = root/'artifacts/engine-product/N08/input-native-stages-marker-final.log'
marker = json.loads(marker_log.read_text(encoding='utf8').strip().splitlines()[-1])['prepared']
report(marker)
preflight = pathlib.Path(read(contracts[0])['preflight']['snapshot'])
for p in preflight.iterdir():
    if p.is_file():
        bind(p)
for p in (root/'artifacts/engine-product/N08').glob('input-native-stages-*.log'):
    if not p.name.endswith('-progress.log'):
        bind(p)
bind(__file__)
record = dict(identity='n08-input-native-stages-progress/1', status='NATIVE64_CLIENT120_ATTRIBUTED_INPUT_BUDGET_FAIL',
              qualification='NOT_RUN', previous='artifacts/engine-product/N08/input-worker-stages-progress-ry_tsvf_/result.json',
              contracts=contracts, gates=gates, raw=raw_path, analyses=analyses,
              nativeSummary=native['nativeSummary'], clientSummary=native['clientSummary'],
              overlappingInputCount=7, tail=tail, negativeControls=negatives,
              findings=[
                  'Current ordinary production unchanged. Existing64handler/64frame native trace starts after expectedTick600; all128records and32883stderrbytes retained.120clientrequests validated;7inputs overlap nativeTicks601..664.',
                  'Native handlerP955.3131ms: simulation3.1918ms,advance-plus-pose outside step1.7881ms,encoder0.4361ms,atomicframepreparation0.1434ms,pipeflush0.1356ms. These are wall durations and percentiles must not be added.',
                  'ClientqueueP950.0383ms,chunkassembly0.1158ms,parse0.3767ms,total6.1927ms. Fullworker native-request intervalP956.2447ms versus9.7017ms in previous diagnostic, with no production change; the difference is not an optimization claim.',
                  'FullinputP95103.9521msFAIL100ms;53negativecontrols andnormal13ownerretirement pass. All9over-budget inputs have one old-picture publication after their commit.69idle preparation callbacks but none in matched commit→warm-start spans; only2second4ms callbacks blocked on main completion, both followed by successfulRAF. No evidence to change idle eligibility or0/4ms policy.',
                  'Initialcapture failed beforeinput because diagnostic incorrectly appliedruntimeflags to separatehost-scheduleprocess. Correctedcheck requires exactlyone tracedruntime andone clock withonlyhost-schedule. Originalfailure preserved; separateownedpathprocessinspection found0liveowners. No userclientrestarted.',
              ],
              next='Native encoding/parsing are not the large residual. Keep no-flicker composition and allpriorrejectedcandidatepolicies. Inspect repeated main/render admission and ownership work on the current pipeline before selecting a new implementation; relate it to the9old-publication tails. Avoid further generic native tracing or arbitrary scheduler delays without new evidence.',
              hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='input-native-stages-progress-', dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('复用原生有界追踪完成预热后64Tick与120输入客户端分段：128原生记录、32883字节、7输入精确重叠、53负控及13进程回收。模拟P95为3.1918ms、提交/姿态额外1.7881ms、编码0.4361ms、解析0.3767ms；诊断输入103.9521ms仍FAIL。9个超100ms输入均伴随提交后旧画面发布。初次诊断将独立时钟误当游戏进程的零输入失败保留，已修正身份检查并确认旧进程退出；生产逻辑未改。')
task['implementation']['remaining'][0] = '保留无闪烁呈现及100ms预算；原生编码/解析已证实不是当前大头，下一步检查当前主进程/渲染端的重复准入和所有权处理与9个旧画面尾延迟的关联，再选择新实现。既有候选替换、直接任务发布和重叠失败不重试；无证据不改0/4ms预检查或增加通用诊断。103.9521ms仍未达到性能资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), inputs=120, nativeTicks=64, inputOverlaps=7, negativeControls=len(negatives), productionUnchanged=True)))
