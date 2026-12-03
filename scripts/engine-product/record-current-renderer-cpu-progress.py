"""Record current renderer attribution without promoting performance acceptance."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-H58ca4'
analysis_path = base / 'renderer-cpu-analysis.json'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
analysis = read(analysis_path)
assert analysis['status'] == 'ATTRIBUTED_NOT_QUALIFIED' and analysis['samples'] == 11208
for p, h in analysis['bindings'].items():
    assert digest(p) == h, p
gate = read(analysis['receipt'])
assert gate['status'] == 'PASS' and gate['changedInputs'] == [] and gate['failures'] == [] and gate['skips'] == []
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
raw = read(base / 'result.json')
assert raw['status'] == 'PASS' and raw['profileRuntime']['status'] == 'running'
assert raw['exit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert raw['retirement']['checked'] > 0 and raw['retirement']['alive'] == []
assert raw['draws']['failedDraws'] == 0 and raw['draws']['attempts'] == 938
assert raw['draws']['pending'] == 307 and len(raw['draws']['frames']) == 631
ledger = read(base / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 971
contract = 'docs/development/contracts/N08-POST-METADATA-RENDERER-CPU.json'
paths = [analysis_path, base / 'result.json', base / 'ledger.json', contract, __file__,
         'scripts/engine-product/profile-studio-engine-renderer.mjs',
         'scripts/engine-product/analyze-current-engine-renderer-cpu.mjs',
         'artifacts/engine-product/N08/post-metadata-renderer-tools-lint.log']
record = dict(identity='n08-post-metadata-renderer-attribution/1', status='ATTRIBUTED_NOT_QUALIFIED',
              qualification='NOT_RUN', analysis=str(analysis_path), receipt=analysis['receipt'],
              samples=analysis['samples'], durationMs=analysis['recordedDurationMs'], owners=analysis['owners'],
              commits=971, drawAttempts=938, pendingAttempts=307, completedDraws=631,
              retirement=raw['retirement'], bindings={str(p): digest(p) for p in paths},
              next='Use bounded existing CPU-phase and asynchronous controller-presentation observations to separate synchronous preparation from transaction wait; preserve original correctness/readback validation. Do not infer50ms cadence cause from exclusive V8 sample weights alone.',
              limitations=['15second instrumented diagnostic, not4200qualification, GPU elapsed time or OS presents.',
                           'Pending attempts are not successful frames or proof of GPU bottleneck; they can include transaction validation/readback wait.',
                           'Previous failed windows, numeric memory failure, administrator-environment requirement and listening deferral remain unchanged.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='renderer-cadence-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('首个完整mixed窗口之后，沿用普通入口做15秒渲染器CPU诊断：11208样本，971Tick/631完成绘制/307等待尝试，无超载且全部观察进程正常退出。源码映射独占权重为WebGL渲染器15.53%、数值缓存4.51%、发布数据所有权7.39%、GC6.82%；保留program/idle，未据此推断唯一瓶颈、GPU时间或真实呈现。')
task['implementation']['remaining'][0] = '继续用有界CPU阶段及控制器异步展示观察区分绘制准备与事务等待，定位首窗绘制起始间隔P95=50ms；随后完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。保留100ms保护及完整校验，不将单窗或诊断通过计作资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], samples=record['samples'], pending=307, completed=631), ensure_ascii=True))
