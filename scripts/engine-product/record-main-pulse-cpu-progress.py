"""Persist limited retained coverage and explicit unavailable embedded-loop counters."""
import hashlib
import json
import math
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-tYLVlX/capture-lnjalH'
analysis_path = folder / 'main-pulse-cpu-analysis.json'
analysis = load(analysis_path)
assert analysis['windowStatus'] == 'FAIL' and analysis['overload']['tick'] == 6009
assert analysis['coverage'] == dict(pulseSeen=9132, pulseRetained=512, pulseOverwritten=8620, scheduleSeen=24051, scheduleRetained=4096, scheduleOverwritten=19955, frozenAtOverload=True)
assert analysis['longIntervals'] == [] and analysis['activeStats']['eventLoopActiveMs']['total'] == analysis['activeStats']['eventLoopIdleMs']['total'] == 0
assert analysis['normalExit'] == dict(code=0, signal=None)
hashes = {}
for p, h in analysis['hashes'].items():
    assert sha(p) == h, p
    hashes[p] = h
pulse, schedule, raw = load(folder / 'main-pulse-cpu.json'), load(folder / 'schedule-timeline.json'), load(folder / 'result.json')
start = pulse['rows'][0][1]
phases = {}
for kind in [1, 2, 3, 4]:
    rows = sorted(row[3] - row[2] for row in schedule['rows'] if row[1] == kind and row[2] >= start)
    assert len(rows) == 349
    phases[schedule['kinds'][str(kind)]] = dict(count=len(rows), p50=rows[math.ceil(len(rows)*.5)-1], p95=rows[math.ceil(len(rows)*.95)-1], maximum=rows[-1])
commits = load(folder / 'ledger.json')['report']['completionClock']['commits'][-361:]
assert len(commits) == 361 and commits[0]['tick'] == 5649 and commits[-1]['tick'] == 6009
duration_ms = (int(commits[-1]['completedAtNs']) - int(commits[0]['completedAtNs'])) / 1000000
assert duration_ms > 0
for p in [__file__, analysis_path, 'docs/development/contracts/N08-MAIN-PULSE-CPU.json', 'artifacts/engine-product/N08/main-pulse-cpu-helper-lint.log']:
    hashes[str(p)] = sha(p)
record = dict(identity='n08-main-pulse-cpu-progress/1', status='RETAINED_MAIN_PULSE_AND_COMMIT_RATE_COLLECTED', qualification='NOT_RUN',
              analysis=str(analysis_path), coverage=analysis['coverage'], overload=analysis['overload'], windowProgress=raw['progress'],
              retainedPhaseIntervals=phases, last360Commits=dict(firstTick=5649, lastTick=6009, intervals=360, durationMs=duration_ms, hertz=360000/duration_ms),
              eventLoopUtilizationStatus='UNAVAILABLE_OR_NONADVANCING_ALL_ZERO', processCpuScope='PROCESS_WIDE_INCLUDING_WORKER_AND_AUXILIARY_THREADS_WITH_OS_QUANTIZATION',
              mainPulseWallMs=analysis['activeStats']['wallMs'], processCpuMs=analysis['activeStats']['processCpuMs'], hashes=hashes,
              inference='In the retained5.9second interval, no main pulse exceeded25ms while the last360native intervals averaged59.17Hz and debt reached103.19ms. This supports investigating sustained end-to-end throughput and tails, without requiring one greater-than25ms main scheduling gap. It does not establish a unique cause or disprove earlier observed gaps.',
              limitations=['The diagnostic4200draw capture still failed because the runtime had overloaded before the final collection check. Do not report PASS or ordinary performance acceptance.',
                           'Pulse and schedule rings independently overwrote8620/19955rows; only explicitly retained intervals are covered. All native commits were separately retained by the existing ledger.',
                           'All event-loop counters stayed zero in this embedded host and are unusable for active/idle attribution. Process CPU includes the session Worker and other main-process threads; it is not main-thread CPU.',
                           'Async permit intervals overlap publication and native waits; do not sum nested phase durations. Diagnostic overhead and original memory/listening/admin/device constraints remain.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='main-pulse-cpu-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('主进程10ms脉冲追加CPU计数的隔离诊断在Tick6009因103.190764ms积压失败（4200绘制已采集但最终检查时暂停）。末512脉冲覆盖约5.907秒，无>25ms间隔；末360原生提交间隔为6083.7911ms、59.1736Hz，保留区间349次推进P95为20.7345ms、发布4.4200ms。两环覆盖8620/19955旧行均显式记录；嵌入宿主ELU计数全零标不可用，进程CPU包含Worker不得当主线程耗时。该证据支持继续处理持续端到端吞吐及尾部，不能归因单次平台停顿或计作性能验收。')
task['implementation']['remaining'][0] = '继续当前普通入口持续吞吐和尾部整改，检查原生提交→派生世界→姿态查询→Worker/发布串行链路；末360提交仅59.17Hz且未出现>25ms主脉冲间隔，不能只追单次平台停顿。保持60Hz、100ms保护及原语义/进程归属；完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], commits=record['last360Commits'], coverage=record['coverage']), ensure_ascii=True))
