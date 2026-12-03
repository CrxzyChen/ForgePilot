"""Bind both host and worker diagnostics; preserve ordinary performance failures."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
hashes = {}


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def bind(path, expected=None):
    path = str(path)
    digest = hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()
    assert expected is None or digest == expected, path
    hashes[path] = digest


def bind_report(path):
    record = read(path)
    for field in ['hashes', 'artifactHashes', 'sourceHashes', 'projectHashes']:
        for p, h in record.get(field, {}).items():
            bind(p, h)
    bind(path)
    return record


contracts = ['docs/development/contracts/N08-INPUT-HOST-STAGES.json',
             'docs/development/contracts/N08-INPUT-WORKER-STAGES.json']
for path in contracts:
    for row in read(path)['sources']:
        bind(row['path'], row['sha256'])
    bind(path)
gates = ['artifacts/engine-functional/N08/input-host-stages/run-woRrh0/result.json',
         'artifacts/engine-functional/N08/input-worker-stages/run-VTdUOC/result.json']
runs, negative = [], []
for gate_path in gates:
    gate = bind_report(gate_path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['cases'][0]['status'] == 'PASS'
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    raw_path = gate['cases'][0]['details']['raw']
    raw = read(raw_path)
    bind(raw_path)
    assert raw['retirement'] == dict(checked=13, alive=[])
    assert raw['exit'] == dict(code=0, signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    base = pathlib.Path(raw_path).parent
    analyses = {}
    for name in ['current-presentation-queue-analysis', 'current-queue-input-validation', 'input-host-stages-analysis']:
        report_path = base/(name+'.json')
        report = bind_report(report_path)
        negative.extend(dict(gate=gate_path, analysis=name, control=n) for n in report['negativeControls'])
        negative.extend(dict(gate=gate_path, analysis=name, control=n) for n in report.get('queueNegativeControls', []))
        analyses[name] = str(report_path)
    if 'workerInputStages' in raw:
        report_path = base/'input-worker-stages-analysis.json'
        report = bind_report(report_path)
        assert len(report['cohort']) == 120 and len(report['negativeControls']) == 12
        negative.extend(dict(gate=gate_path, analysis='worker', control=n) for n in report['negativeControls'])
        analyses['input-worker-stages-analysis'] = str(report_path)
    runs.append(dict(gate=gate_path, raw=raw_path, analyses=analyses, input=raw['inputSummary'],
                     host=read(base/'input-host-stages-analysis.json')['summary']))
assert runs[0]['input']['budget'] == 'FAIL' and runs[1]['input']['budget'] == 'PASS'
assert len(negative) == 70
for suffix in ['studio-engine-profile-prepared-Q2wibE', 'input-composed-marker-prepared-UHDXPn',
               'input-capture-page-prepared-3apH9Z', 'studio-engine-profile-prepared-rpzZ9T',
               'input-composed-marker-prepared-tMfuBF', 'input-capture-page-prepared-wNttAJ']:
    bind_report('artifacts/engine-product/N08/'+suffix+'/prepared.json')
for pattern in ['input-host-stages-*.log', 'input-worker-stages-*.log']:
    for p in (root/'artifacts/engine-product/N08').glob(pattern):
        if not p.name.endswith('-progress.log'):
            bind(p)
checks_path = 'artifacts/engine-product/N08/input-worker-stages-checks.json'
checks = bind_report(checks_path)
assert all(r['exit'] == 0 for r in checks['checks'])
bind(__file__)
worker = read(runs[1]['analyses']['input-worker-stages-analysis'])
record = dict(identity='n08-input-worker-stages-progress/1', status='INPUT_RPC_ATTRIBUTED_NO_PRODUCTION_CHANGE',
              qualification='NOT_RUN', previous='artifacts/engine-product/N08/control-reuse-queue-progress-b2awau0n/result.json',
              contracts=contracts, runs=runs, workerSummary=worker['summary'], negativeControls=negative,
              findings=[
                  'User confirmed no whole-window flicker. Retain ordinary desynchronized:false, preserveDrawingBuffer:true, RAF-only visible publication and existing0/4ms preparation tasks.',
                  'Both diagnostic captures preserve120inputs,600warmup,full1198object/32actor workload,exactinputpixels,orderednativeledger,and13ownerretirement each.70negativecontrols pass. No production source changed.',
                  'First host capture inputP95109.3387ms FAIL100ms; inputqueue→request14.8267ms,request→reply15.2974ms,publishcall1.8388ms. Host audit/sequence/Tick and renderer committedTick correlate without mixing clocks.',
                  'Worker capture inputP9597.0903ms PASS is a single instrumented run, not ordinary-path performance qualification or demonstrated speedup. Previous ordinary108.2226msFAIL and diagnostic109.3387msFAIL remain valid.',
                  'Worker receive→sessionreturnP9512.7547ms: native request9.7017ms,fullreceiptvalidation0.0599ms,worldprojection0.5398ms,renderconversion1.7084ms,poseacceptance1.5220ms. Native request includes pipes,execution,encoding,andparse, not pure simulation.',
                  'Worker internal admissionP950.0529ms,combined transport/queue remainder1.1996ms. Main render decoderP952.8519ms. Per-stage percentiles are not additive; all120matched per-input values retained.',
              ],
              next='Attribute the9.70ms native-request interval on the actual ordinary advance_controller path into native simulation,committedposeobservation,deflate/serialization,andWorkerresponseparse before changing it. Keep allvalidation,ticks,fullworkload,and100msbudget. Do not repeat rejected GPU publication/scheduling experiments without new evidence.',
              hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='input-worker-stages-progress-', dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('用户确认本轮整窗无闪烁。完成宿主及Worker两轮真实输入分段采集：240输入、70负控、每轮13进程回收；生产代码未改动。首轮诊断P95为109.3387ms FAIL，Worker轮97.0903ms PASS不冒充普通路径稳定达标。原生请求P95为9.7017ms、投影转换1.7084ms、姿态接收1.5220ms、主进程渲染解码2.8519ms；Worker内部排队仅0.0529ms、传输及队列剩余1.1996ms。保持无闪烁呈现与100ms预算。')
task['implementation']['remaining'][0] = '保持无闪烁生产策略；沿普通advance_controller进一步拆分9.70ms原生请求的模拟、姿态观察、编码/序列化和Worker回包解析成本，再消除可证实的重复工作。保留108.2226ms普通失败与109.3387ms诊断失败；97.0903ms单次诊断通过不构成性能资格，不盲改输入或GPU调度。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), inputs=240, negativeControls=len(negative), productionUnchanged=True)))
