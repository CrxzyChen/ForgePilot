"""Bind every predeclared ABBA window without claiming a production speedup."""
import statistics

# Reuse the existing stable-file hashing and evidence validators verbatim.
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))

previous=base/'screenshot-observer-control-progress-wzajk_b8/result.json'
receipt=read(bind(base/'screenshot-observer-final-verification.json'))
bind(previous,receipt['hashes'][str(previous)]);bound(previous)
contract_path=root/'docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json'
contract=bound(contract_path)
assert contract['order']==['ungated','gated','gated','ungated']
for source in contract['sources']:bind(source['path'],source['sha256'])
captures=[]
for index,(family,run,folder_name) in enumerate([
    ('input-diagnostics-off','run-szp0SN','capture-OzabXw'),
    ('input-publication-gate','run-BR88YG','capture-jUv37C'),
    ('input-publication-gate','run-f9yu3x','capture-AKYsle'),
    ('input-diagnostics-off','run-G4JK3g','capture-QQIeTM'),
]):
    gate_path=root/'artifacts/engine-functional/N08'/family/run/'result.json';g=gate(gate_path)
    folder=Path(g['cases'][0]['details']['raw']).parent
    assert folder.name==folder_name and folder.parent.name=='input-capture-page-prepared-ndsbV5'
    raw=bound(folder/'result.json');pixel=bound(folder/'input-latency-analysis.json')
    assert raw['status']=='PASS' and len(raw['inputs'])==120
    assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[])
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert pixel['status']=='COLLECTION_VALIDATED' and len(pixel['negativeControls'])==5
    assert pixel['budget']==raw['inputSummary']['budget']
    row=dict(index=index,mode=contract['order'][index],gate=str(gate_path),raw=str(folder/'result.json'),
        pixelAnalysis=str(folder/'input-latency-analysis.json'),budget=pixel['budget'],
        upperBoundMs=pixel['upperBoundMs'],commits=pixel['commits'],
        pngAttempts=sum(len(r['attempts']) for r in raw['inputs']),
        firstAttemptHits=sum(len(r['attempts'])==1 for r in raw['inputs']))
    if row['mode']=='gated':
        analysis=bound(folder/'input-publication-gate-analysis.json')
        assert analysis['status']=='FULL120_METADATA_ADMISSION_AND_REAL_PIXELS_VERIFIED'
        assert len(analysis['rows'])==120 and len(analysis['negativeControls'])==8
        assert analysis['statistics']['upperBoundMs']['p95']==row['upperBoundMs']['p95']
        assert row['pngAttempts']==row['firstAttemptHits']==120
        row.update(gateAnalysis=str(folder/'input-publication-gate-analysis.json'),statistics=analysis['statistics'])
    captures.append(row)
assert len({r['raw'] for r in captures})==4
parity=bound(base/'input-publication-store-parity-checked.log')
unit=bound(base/'input-publication-gate-unit.log')
assert parity['status']=='PASS' and len(parity['checks'])==10 and parity['events']==43
assert parity['schedulingAndSubscriptions']=='EXACT_PARITY'
assert unit['status']=='PASS' and len(unit['checks'])==23
lint_failure=base/'input-publication-store-lint.log'
assert 'prefer-const' in lint_failure.read_text(encoding='utf-8-sig')
assert "ESLint couldn't find an eslint.config.* file" in (base/'input-publication-analysis-lint.log').read_text(encoding='utf-8-sig')
for name in ('input-publication-gate-lint','input-publication-store-lint-checked','input-publication-analysis-oxlint'):
    assert (base/f'{name}.log').read_text(encoding='utf-8-sig').strip()==''
for path in base.glob('input-publication-*.log'):
    if not any(word in path.name for word in ('record','planning','sync','final-verification')):bind(path)
bind(base/'input-publication-record.log')
for name in ('check-input-publication-store-parity.mjs','check-input-publication-store-parity-checked.mjs','analyze-input-publication-gate.mjs','record-screenshot-observer-control.py'):
    bind(root/'scripts/engine-product'/name)
bind(__file__)
comparison=dict(
    p95GatedMinusUngatedPairsMs=[captures[1]['upperBoundMs']['p95']-captures[0]['upperBoundMs']['p95'],captures[2]['upperBoundMs']['p95']-captures[3]['upperBoundMs']['p95']],
    meanRunP95Ms={mode:statistics.mean(r['upperBoundMs']['p95'] for r in captures if r['mode']==mode) for mode in ('ungated','gated')},
    pngAttempts={mode:sum(r['pngAttempts'] for r in captures if r['mode']==mode) for mode in ('ungated','gated')},
    interpretation='MIXED_PAIR_DIRECTIONS_NO_LATENCY_SPEEDUP_CLAIM')
assert comparison['p95GatedMinusUngatedPairsMs'][0]<0<comparison['p95GatedMinusUngatedPairsMs'][1]
record=dict(identity='n08-input-publication-gate-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='FULL_ABBA_VALIDATED_OBSERVER_WORK_REDUCED_NO_PRODUCTION_SPEEDUP',qualification='NOT_RUN',productionChanged=False,
    previous=str(previous),contract=str(contract_path),captures=captures,comparison=comparison,
    checks=dict(actualOrderedInputs=480,actualAcceptedPixels=480,originalPixelNegativeControls=20,gateReceiptNegativeControls=16,
        gateAdmissionCases=23,storeLifecycleParityCases=10,storeEvents=43,normalOwnedRetirements=52),
    preservedFailure=dict(path=str(lint_failure),reason='Original store parity helper used let for a never-reassigned record. Original lint finding and helper preserved; separate checked copy uses const and passes the same10 actual store cases and lint.',
        wrongToolLog=str(base/'input-publication-analysis-lint.log'),wrongToolReason='ESLint invocation failed because this repository uses oxlint, not an ESLint flat config. Correct local oxlint invocation recorded separately.',
        interruptedRecorder=str(base/'input-publication-record.log')),
    findings=[
        'All four ordinary120-input windows pass the unchanged100ms P95 narrow upper-bound budget. Gated first captures all contain the required actual pixels.',
        'Gated P95 93.7958/92.0456ms versus ungated94.6224/89.3129ms has mixed pair directions. No end-to-end speedup established.',
        'Gated metadata-observed publication p50 53.14925/46.848ms and capture p50 13.83315/14.21115ms. Metadata is polled, not an exact publication timestamp; quantiles are not additive.',
        'All original input-start, actualPNG, workload, timeout, source, lifecycle and no-flicker invariants remain. No observer time subtraction.',
    ],
    nextAction='Use this separately validated publication-gated observer for a fresh bounded native/browser trace experiment. Preserve the original observer controls and all120 real pixels; attribute the remaining pre-publication interval before choosing a production change. Do not infer a new CPU/GPU split from old cohorts.',
    limitations=['Measurement helper refinement only; production sources unchanged. No new visual no-flicker acceptance or physicalscanout measurement.',
        'Metadata CDP polling still has observer cost; this experiment reduces screenshots, not all measurement interference.',
        'A1/A2/A3,16.7ms fullframe,multiplehosts/devices and60minute qualification remain NOT_RUN.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='input-publication-gate-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成首次截图发布门控的同构建ABBA实测：旧/新/新/旧各120输入，P95依次94.6224/93.7958/92.0456/89.3129ms，原100ms窄范围预算均通过；配对一降一升，不宣称生产延迟改善。新观察器按会话/代际/审计ID/输入序号/提交tick和可见renderTick判定后才首次截图，仍逐次验证实际PNG并保留原始起点全部等待。新两轮各120截图全部首次命中；发布元数据观察中位数53.14925/46.848ms，截图中位数13.83315/14.21115ms，分位数不可相加。480有序输入/实际像素、20原像素负控、16门控回执负控、23准入测试、10真实store生命周期对照43事件和52进程退出验证通过。原store辅助脚本prefer-const失败保留，独立修正版通过。仅减少测量截图工作；生产和防闪烁设置未变，N08资格不升级。')
task['implementation']['remaining'][0]='使用已验证的发布门控观察器继续新一轮有界原生/浏览器分段测量，保留120实际PNG及全部原计时/预算，重新归因约46.85–53.15ms中位的输入到观察到发布区间。门控仅减少截图观察工作，四轮P95配对方向不一致，尚无生产加速证据；不可从P95扣除截图，也不可套用旧cohort CPU/GPU占比。随后仅针对重复工作或已证实等待实施新冻结候选，保留历史失败。保持NativeUI2、preserveDrawingBuffer:true/desynchronized:false、RAF-only、0/4ms两次准备和所有准入；普通重复/16.7ms整帧/全宿主/60分钟/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'],comparison=comparison)))
