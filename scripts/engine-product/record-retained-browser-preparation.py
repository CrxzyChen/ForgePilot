"""Record current production gap attribution and completed-frame CPU phases."""
import datetime
import hashlib
import json
import math
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, memo = {}, {}


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    before = path.stat()
    key = (str(path), before.st_size, before.st_mtime_ns)
    if key not in memo:
        with path.open('rb') as stream:
            memo[key] = hashlib.file_digest(stream, 'sha256').hexdigest()
        after = path.stat()
        assert (before.st_size,before.st_mtime_ns) == (after.st_size,after.st_mtime_ns)
    if expected is not None:
        assert memo[key] == expected, (str(path),expected,memo[key])
    hashes[str(path)] = memo[key]
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for source,digest in result.get(group,{}).items():
            bind(source,digest)
    return result


def gate(path):
    result = bound(path)
    assert result['identity'] == 'engine-product-development/1'
    assert result['status'] == 'PASS' and len(result['cases']) == 1 and result['cases'][0]['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result


def capture(folder):
    raw = bound(folder/'result.json')
    assert raw['status'] == 'PASS' and raw['exit'] == dict(code=0,signal=None)
    assert len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13,alive=[])
    assert not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['webglContext']['desynchronized'] is False
    latency = bound(folder/'input-latency-analysis.json')
    assert len(latency['negativeControls']) == 5 and latency['upperBoundMs']['samples'] == 120
    scalar = bound(folder/'current-presentation-queue-analysis.json')
    assert len(scalar['negativeControls']) == 6 and len(scalar['queueNegativeControls']) == 8
    return raw,latency,scalar


browser_gate = root/'artifacts/engine-functional/N08/retained-browser-queue/run-sRp0Hl/result.json'
cpu_gate = pathlib.Path(sys.argv[1]).resolve()
gate(browser_gate)
cpu_gate_result = gate(cpu_gate)
browser_folder = base/'input-capture-page-prepared-2agRDp/capture-A4oh0a'
cpu_folder = pathlib.Path(cpu_gate_result['cases'][0]['details']['raw']).parent
browser_raw,browser_input,browser_scalar = capture(browser_folder)
cpu_raw,cpu_input,cpu_scalar = capture(cpu_folder)
browser = bound(browser_folder/'retained-browser-queue-analysis.json')
mapped = bound(browser_folder/'retained-browser-queue-callback-map.json')
assert len(browser['negativeControls']) == 9 and browser['interDrawGaps']['count'] >= 20
assert browser['markMapping']['spreadUs'] <= 2
totals = browser['interDrawGaps']['totalsMs']
assert abs(sum(v for k,v in totals.items() if k != 'waitMs')-totals['waitMs']) < 1e-6
assert mapped['rows'][0]['mapped']['source'].endswith('viewport-presentation-scheduler.ts')
assert mapped['rows'][1]['mapped']['source'].endswith('runtime-publication-port.ts')
cpu = cpu_raw['cpuPhases']
rows = read(bind(cpu['path'],cpu['sha256']))
assert len(rows) == 128
for index,row in enumerate(rows):
    assert row['tick'] >= 0 and (index == 0 or row['tick'] >= rows[index-1]['tick'])
    assert math.isfinite(row['elapsedMs']) and row['elapsedMs'] >= 0
    assert all(math.isfinite(value) and value >= 0 for group in ['phases','subcosts','work'] for value in row[group].values())
    assert abs(sum(row['phases'].values())-row['elapsedMs']) < .001
ordinary = [row for row in rows if not row['work'].get('retained_picture')]
assert len(ordinary) == cpu['summary']['ordinary'] and ordinary
ranked = {group:sorted(cpu['summary'][group].items(),key=lambda row:row[1]['total'],reverse=True) for group in ['phases','subcosts']}
for name in ['N08-RETAINED-BROWSER-QUEUE.json','N08-RETAINED-PREPARATION-CPU.json']:
    contract = bound(root/'docs/development/contracts'/name)
    for row in contract['sources']:
        bind(row['path'],row['sha256'])
previous = base/'static-leaf-sustained-progress-rdbnisdb/result.json'
receipt = read(bind(base/'static-leaf-sustained-final-verification.json'))
bind(previous,receipt['hashes'][str(previous)])
for prefix in ['retained-browser-queue','retained-preparation-cpu']:
    for path in base.glob(prefix+'-*.log'):
        bind(path)
for name in ['prepare-retained-browser-queue.mjs','capture-retained-browser-queue.mjs','analyze-retained-browser-queue.py','map-retained-browser-queue.mjs','prepare-retained-preparation-cpu.mjs','capture-retained-preparation-cpu.mjs','record-retained-browser-preparation.py']:
    bind(root/'scripts/engine-product'/name)
record = dict(identity='n08-retained-browser-preparation-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CURRENT_GAPS_AND_PREPARATION_COSTS_ATTRIBUTED',qualification='NOT_RUN',
              previous=str(previous),gates=dict(browser=str(browser_gate),cpu=str(cpu_gate)),
              browser=browser,callbackMap=mapped,cpu=cpu,rankedCpu=ranked,
              inputs=dict(browser=browser_input,cpu=cpu_input),
              queueSummary=dict(browser=browser_scalar['queue']['groups'],cpu=cpu_scalar['queue']['groups']),
              limitations=['No new production policy or optimization in this measurement step. Retained static leaf sharing and no-flicker configuration unchanged.',
                           'Browser first20input spans and separate terminal128frame CPU phases are different cohorts; never subtract or merge them into one per-frame causal latency.',
                           'Preparation callbacks include useful work between RAFs. Generic other spans and uncovered time remain unattributed, not idle or GPU execution.',
                           'CPU phase/subcost instrumentation adds overhead; subcosts overlap phases. No full16.7ms frame, device matrix or60minute qualification.'],hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='retained-browser-preparation-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(task for milestone in plan['milestones'] for task in milestone['tasks'] if task['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(item['status']=='NOT_RUN' for item in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(f'当前保留静态叶共享生产源码完成浏览器队列与CPU阶段分离诊断：首20输入{browser["windowMs"]:.2f}ms内{browser["interDrawGaps"]["count"]}个相邻绘制间隙共{totals["waitMs"]:.3f}ms，互斥准备回调{totals["preparationCallbackMs"]:.3f}/其他脚本{totals["scriptMs"]:.3f}/GC{totals["gcMs"]:.3f}/布局绘制{totals["styleLayoutPaintMs"]:.3f}/其他观察{totals["otherObservedMs"]:.3f}/未覆盖{totals["uncoveredMs"]:.3f}ms；准备回调源码映射已确认，不能将全部回调外间隙称为空闲或GPU等待。另一次原120输入捕获保留终端128完整帧CPU阶段，{len(ordinary)}普通帧，活动CPU P95={cpu["summary"]["elapsed"]["p95"]:.3f}ms；阶段/子成本与工作量已绑定，不跨样本相减。两次各120输入/5原负控/6输入队列与8调度负控/13进程退出，浏览器另9负控，全部通过。呈现与生产代码未改，N08资格未提升。')
top_phase = ranked['phases'][0][0]
task['implementation']['remaining'][0] = f'根据当前浏览器间隙和独立终端128帧CPU阶段证据，继续定位并减少准备任务中的重复工作，优先检查最高累计阶段{top_phase}及报告中的具体子成本。准备任务本身占回调外间隙显著部分，GC非首要；未覆盖/通用浏览器父任务仍不能推断为GPU或空闲。保持所有准入、防闪烁设置、RAF-only及两次准备；普通输入复测、完整帧16.7ms、全预设/重复/60分钟/设备资格仍需完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),cpuElapsed=cpu['summary']['elapsed'],topPhases=ranked['phases'][:3],topSubcosts=ranked['subcosts'][:5]),ensure_ascii=True))
