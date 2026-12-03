"""Record every fixed diagnostic attempt without changing performance acceptance."""
from pathlib import Path
import datetime, hashlib, json, math, re, shutil, tempfile

root = Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {}
def bind(p):
    p = Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p
def bound(p):
    return read(bind(p))
previous_path = base/'deferred-render-final-verification.json'
previous = bound(previous_path)
bind(previous['progress'])
build = bound(base/'native-thread-cost-build-1j5zdffy/result.json')
assert build['status'] == 'PASS'
assert len(build['runs'][0]['cases']) == 2 and all(s == 'ok' for _,s in build['runs'][0]['cases'])
assert all(r['status'] == 'PASS' and r['exit'] == 0 for r in build['runs'])
for r in build['runs']:
    assert sha(r['log']) == r['logHash']
    bind(r['log'])
for p,h in {**build['hashes'],**build['binaries']}.items():
    assert sha(p) == h,p
    hashes[p] = h
parity_path = root/'artifacts/engine-functional/N08/native-thread-cost/run-wZ94qN/result.json'
parity = bound(parity_path)
assert parity['status'] == 'PASS' and len(parity['cases']) == 1 and not parity['failures'] and not parity['skips']
details = parity['cases'][0]['details']
assert details['ticks'] == 600 and details['variants'] == 3 and details['retired'] == 3
def gate_bind(gate):
    for group in ['hashes','artifactHashes']:
        for p,h in gate[group].items():
            assert sha(p) == h,p
            hashes[p] = h
gate_bind(parity)
windows = []
for log_name in ['native-thread-cost-window.log','native-thread-cost-repeat-1.log','native-thread-cost-repeat-2.log']:
    log = bind(base/log_name)
    text = log.read_text(encoding='utf-8-sig')
    outputs = [json.loads(line) for line in text.splitlines() if line.startswith('{"raw"')]
    assert len(outputs) == 1
    capture = Path(outputs[0]['raw']).parent
    raw = bound(capture/'result.json')
    analysis_path = capture/'thread-cost-analysis.json'
    analysis = bound(analysis_path)
    trace=read(capture/'native-thread-cost.json')
    counter_rows=[json.loads(line)['row'] for line in trace['text'].strip().splitlines()]
    quantum=math.gcd(*(v for row in counter_rows for v in [row[4],row[7]]))/1e4
    assert analysis['windowStatus'] == raw['status'] and analysis['retirement']['alive'] == []
    for p,h in analysis['hashes'].items():
        assert sha(p) == h,p
        hashes[p] = h
    matches = re.findall(r'(D:\\game-creator\\artifacts\\engine-functional\\N08\\studio-engine-profile-window\\run-[A-Za-z0-9]+)',text)
    assert len(set(matches)) == 1,matches
    gate_path = Path(matches[0])/'result.json'
    gate = bound(gate_path)
    assert gate['status'] == raw['status'] and len(gate['cases']) == 1 and not gate['skips']
    assert len(gate['failures']) == (0 if raw['status'] == 'PASS' else 1)
    gate_bind(gate)
    if raw['status'] == 'PASS':
        assert raw['negativeControls'] == [
            'clock-missing','clock-failed','clock-reversed','clock-overflow','commit-missing','ledger-truncated',
            'foreign-draw-owner','duplicate-draw-id','future-frontier','regressing-cut','draw-time-reversed','missing-draw']
    windows.append(dict(capture=str(capture),analysis=str(analysis_path),gate=str(gate_path),
                        observedCpuCounterGcdMs=quantum,
                        encodeCpuExceedsWallBlocks=sum(r[7]*100>r[6] for r in counter_rows),
                        **{k:analysis[k] for k in ['windowStatus','commits','drawCallbacks','overload','traceBytes',
                           'recordedTicks','unobservedFinalTicks','warm','first600','last120','retirement']}))
for p in (root/'scripts/engine-product').glob('*native-thread*'):
    if p.is_file(): bind(p)
for p in base.glob('native-thread-cost-*.log'): bind(p)
for name in ['N08-NATIVE-THREAD-COST.json','N08-NATIVE-THREAD-REPRODUCTION.json']:
    bind(root/'docs/development/contracts'/name)
for folder in ['native-thread-cost-build-nzhj4nxq','native-thread-cost-build-xo3jraoa','native-thread-cost-build-2mcyk5ib']:
    for name in ['cargo-0.log','metadata.log','runs.json']:
        p=base/folder/name
        if p.exists(): bind(p)
assert not (base/'native-thread-cost-lint.log').read_text(encoding='utf-8-sig').strip()
failed = [w for w in windows if w['windowStatus'] == 'FAIL']
summary=(
    "新增隔离OS线程计数诊断，生产源码/二进制/不闪烁呈现配置不变。引擎unsafe_code=forbid保持，"
    "Win32 FFI仅在未进入生产依赖的诊断适配器；离线锁文件只增加该本地包。GetThreadTimes"
    "仅作为量化CPU记账，QueryThreadCycleTime保留原始周期、禁止换算毫秒；每60Tick汇总，"
    "最多120组/65536字节。2项实机计数测试及600Tick三方完整状态/画面/UI/音频/物理存档"
    f"等价通过，诊断关闭/开启回执mean {details['meanReceiptMs'][1]:.4f}→"
    f"{details['meanReceiptMs'][2]:.4f}ms，不能把单次差值当精确开销。"
    "固定三轮普通入口诊断结果："+ "；".join(
        f"{w['windowStatus']} {w['commits']}提交/{w['drawCallbacks']}绘制，计数{w['recordedTicks']}Tick、尾部{w['unobservedFinalTicks']}Tick未记录"
        for w in windows)+ "。"+
    ("本次捕捉到过载，CPU/墙钟只按同轮账本匹配，详细分段及未归因边界见证据。" if failed else
     "三轮未复现此前3172Tick/102.369843ms欠账失败，旧失败继续有效，原因未明。")+
    "CPU记账存在15.625ms量化和阶段归属偏差，不能将每阶段墙钟减CPU直接称为调度等待。"
    "未新增性能优化，不将诊断PASS当普通稳定60Hz/60FPS资格。用户此前确认候选没有闪烁继续保留，"
    "未扩展为对所有新窗口的人工验收。编译安全边界、离线元数据和分析器退出字段的初始失败均保留。"
)
remaining=(
    "保留已采用的单槽主线程延后画面转换、完整Worker准入和失败账本。线程计数诊断已按固定"
    "三轮采集，不再把已完成的计数建设当优化；结合新证据定位下一处可复用的原生推进/姿态"
    "或宿主控制工作，先冻结语义与失败边界，再做等价及普通窗口对照。GetThreadTimes量化"
    "不足以直接拆出短阶段调度等待，严禁周期转毫秒或把成功轮次套用于旧失败。"
    "此前长窗过载基线仍未解决，稳定60Hz及GPU/OS呈现60FPS未验收；维持1198/32actor、"
    "100ms保护与不闪烁配置。N06听音、N08管理员堆诊断继续待验收。"
)
out = Path(tempfile.mkdtemp(prefix='native-thread-cost-progress-',dir=base))
snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            dest=out/'before'/parent/name
            dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
snapshot_path=out/'plan-snapshots.json'
snapshot_path.write_text(json.dumps(snapshots,indent=2),encoding='utf-8')
record=dict(identity='n08-native-thread-cost-progress/1',status='MEASURED_DIAGNOSTIC_60HZ_UNQUALIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,qualification='NOT_RUN',
    previous=str(previous_path),previousProgress=previous['progress'],summary=summary,next=remaining,
    parity=details,windows=windows,hashes=hashes,snapshots=str(snapshot_path),
    failureInterpretation='Prior overload remains unresolved; no stable60Hz promotion.',
    counterLimit='Quantized CPU accounting; phase residuals are not scheduler wait measurements.')
result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),windows=[w['windowStatus'] for w in windows])))
