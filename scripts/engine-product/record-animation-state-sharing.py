"""Retain or reject the bounded state-sharing trial from actual evidence."""
import datetime
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
candidate_folder = base/'animation-state-change-candidate-fu1sx4qb'
read = lambda path: json.loads(pathlib.Path(path).read_text(encoding='utf8'))
spec = read(candidate_folder/'candidate.json')
trial = read(candidate_folder/'production-trial.json')
hashes, memo, aliases = {}, {}, []
snapshots = {(trial['source'],trial['originalSha256']):pathlib.Path(trial['original']),
             (trial['source'],trial['sourceSha256']):candidate_folder/'production.ts',
             (trial['helper'],trial['helperSha256']):candidate_folder/'production-helper.ts'}


def sha(path):
    path = pathlib.Path(path).resolve()
    before = path.stat()
    key = (str(path),before.st_size,before.st_mtime_ns)
    if key not in memo:
        with path.open('rb') as stream:
            memo[key] = hashlib.file_digest(stream,'sha256').hexdigest()
        after = path.stat()
        assert (before.st_size,before.st_mtime_ns)==(after.st_size,after.st_mtime_ns)
    return memo[key]


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = sha(path) if path.exists() else None
    if expected is not None and actual != expected:
        snapshot = snapshots.get((str(path),expected))
        assert snapshot and sha(snapshot)==expected,(str(path),expected,actual)
        alias = dict(originalPath=str(path),expectedSha256=expected,immutableSnapshot=str(snapshot),snapshotSha256=sha(snapshot))
        if alias not in aliases:
            aliases.append(alias)
        hashes[str(snapshot)] = expected
        return snapshot
    assert actual is not None,str(path)
    hashes[str(path)] = actual
    return path


def bound(path):
    result = read(bind(path))
    for group in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for source,digest in result.get(group,{}).items():
            bind(source,digest)
    return result


def gate(path, count):
    result = bound(path)
    assert result['status']=='PASS' and len(result['cases'])==count
    assert all(case['status']=='PASS' for case in result['cases'])
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    return result


def fixed(task, run, count=1):
    return gate(root/'artifacts/engine-functional/N08'/task/run/'result.json',count)


cold_census = fixed('animation-state-census','run-bzuGJn')['cases'][0]['details']
cold_cost = fixed('animation-state-handoff-cost','run-MFGXc5')['cases'][0]['details']
assert cold_census['nodeReduction']==0 and cold_cost['decision']=='REJECT_LOCAL_GAIN_OR_TAIL_NOT_ESTABLISHED'
census_gate = fixed('animation-state-change-census','run-Gk9AfK')
census = census_gate['cases'][0]['details']
census_report = bound(census['path'])
assert census['canonicalFramesEqual']==121 and census['nodeReduction']>.28
for arm in ['original','candidate']:
    nested = census_report[arm]
    gate(nested['gate'],1)
    details = bound(nested['details']['file'])
    assert details['fullStatesEqual']==121 and details['portsClosed']
    assert all(value==0 for value in details['transportResidency'].values())
cost = fixed('animation-state-change-handoff-cost','run-ztCd82')['cases'][0]['details']
assert cost['reduction']>=.1 and cost['candidate']['p95']<=cost['original']['p95']
assert cost['exactDecodedFrames']==1250 and cost['detachedBuffers']==1250 and cost['allSessionsClosed']
work = fixed('animation-state-change-work','run-KsbiCG')['cases'][0]['details']
assert work['ticks']==624 and work['fullGraphs']==625 and work['unchangedTicks']>600 and work['noTransformOnlyInterning']
assert work['closed'] and work['counts']['calls']==work['changedValues']
originals = fixed('animation-state-change-originals','run-u1PKiH',2)
assert originals['cases'][0]['details']['sourceTicks']==720 and originals['cases'][1]['details']['comparisons']==15
fixed('animation-state-pool','run-LHjGPG',2)
byte_gate = gate(sys.argv[2],2)
assert byte_gate['cases'][0]['details']['byteCapEviction'] and byte_gate['cases'][1]['details']['retainedEntries']==0
viewport = fixed('animation-state-window','run-6IMLBs',2)
view = viewport['cases'][0]['details']
assert view['actualPngEqual'] and view['pointerEqual'] and view['devicePngEqual'] and view['ownedAfterClose']==0
assert view['asyncProbe']['fences']==view['asyncProbe']['deleted']
assert view['asyncProbe']['blockingWaits']==view['asyncProbe']['readbacksBeforeReady']==0
inputs=[]
for label,path in [('control',root/'artifacts/engine-functional/N08/input-diagnostics-off/run-AZyffh/result.json'),
                   ('candidate',root/'artifacts/engine-functional/N08/input-diagnostics-off/run-AAWS43/result.json'),
                   ('candidate_repeat',pathlib.Path(sys.argv[1]).resolve())]:
    result=gate(path,1)
    raw_path=pathlib.Path(result['cases'][0]['details']['raw'])
    raw=bound(raw_path)
    analysis=bound(raw_path.parent/'input-latency-analysis.json')
    assert raw['status']=='PASS' and len(raw['inputs'])==120
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert len(analysis['negativeControls'])==5
    inputs.append(dict(label=label,gate=str(path),raw=str(raw_path),input=raw['measurement']['input'],analysis=str(raw_path.parent/'input-latency-analysis.json')))
control=inputs[0]['input']['p95UpperBoundMs']
retained=all(row['input']['p95UpperBoundMs']<=100 and row['input']['p95UpperBoundMs']<=control+5 for row in inputs[1:])
assert sha(trial['source'])==(trial['sourceSha256'] if retained else trial['originalSha256'])
assert pathlib.Path(trial['helper']).exists()==retained
if retained:
    bind(trial['helper'],trial['helperSha256'])
bind(trial['source'])
for folder in [candidate_folder,base/'animation-state-pool-candidate-h4a_kojn']:
    for path in folder.iterdir():
        if path.is_file():
            bind(path)
for name in ['N08-ANIMATION-STATE-POOL.json','N08-ANIMATION-STATE-CHANGES.json','N08-ANIMATION-STATE-WINDOW.json']:
    contract=bound(root/'docs/development/contracts'/name)
    for source in contract.get('sources',[]):
        bind(source['snapshot'],source['sha256'])
for path in base.glob('animation-state-*.log'):
    if not any(term in path.name for term in ('record','architecture','sync','planning','final-verification')):
        bind(path)
for name in ['animation-state-pool-prototype.ts','check-animation-state-pool.mjs','check-animation-state-change-work.mjs','check-animation-state-byte-budget.mjs','record-animation-state-sharing.py']:
    bind(root/'scripts/engine-product'/name)
assert not (base/'animation-state-production-types.log').read_text(encoding='utf-8-sig').strip()
assert not (base/'animation-state-production-lint.log').read_text(encoding='utf-8-sig').strip()
bind(base/'record-animation-state-sharing-before-encoding.py')
bind(base/'animation-state-recorder-encoding-failure.log')
previous=base/'retained-browser-preparation-progress-lycgnjov/result.json'
receipt=read(bind(base/'retained-browser-preparation-final-verification.json'))
bind(previous,receipt['hashes'][str(previous)])
# Prior acquisition stage findings are reused only for unchanged relevant sources.
historical=bound(root/'docs/development/contracts/N08-CURRENT-OUTPUT-ACQUISITION-STAGES.json')
assert len(historical['sourceHashes'])==14
record=dict(identity='n08-animation-state-sharing-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            status='RETAINED_BOUNDED_ANIMATION_STATE_SHARING' if retained else 'REJECTED_ORDINARY_INPUT_TRIAL_SOURCE_RESTORED',
            qualification='NOT_RUN',previous=str(previous),retainedProductionChange=retained,
            production=trial,census=census,localCost=cost,work=work,ordinary=inputs,
            originals=originals['cases'],viewport=viewport['cases'],byteBudget=byte_gate['cases'],
            rejectedColdOnly=dict(census=cold_census,cost=cold_cost,firstLoss=str(base/'animation-state-pool-candidate-h4a_kojn/first-state-sharing-loss.json')),
            failures=[dict(kind='initial_outer_adapter_windows_esm_path',log=str(base/'animation-state-census.log'),resolution='Outer Node imports changed to file URLs; exact before snapshots retained. No assertion changed.'),
                      dict(kind='recorder_encoding_alias',log=str(base/'animation-state-recorder-encoding-failure.log'),resolution='Corrected unsupported utf8-sig alias to utf-8-sig; report was not written before failure. No measured result or assertion changed.')],
            limitations=['The earlier GPU acquisition stage source hashes still match; failed query/flush/copy variants were not repeated.',
                         'Tree sharing runs only after original admission/deepfreeze on full conversion or actual admitted binding changes.625graphs preserve32statevalues/references;618unchanged ticks add zero pool calls.',
                         'Local handoff percentiles describe21rounds ofmean24updates, not ordinary per-frameP95. End-to-end input tail variance remains.',
                         'Pool bound128entries/256KiB is logical charged capacity, not a measured heap result.',
                         'Presenter/two-task scheduling unchanged; still images and lifecycle checks do not replace user temporal observation or physical scanout qualification.',
                         'Full16.7ms frame, current sustained/all-preset/device/long-run qualification and deferred listening/heap checks remain incomplete.'],
            sourceSnapshotAliases=aliases,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='animation-state-sharing-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(task for milestone in plan['milestones'] for task in milestone['tasks'] if task['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(item['status']=='NOT_RUN' for item in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
numbers='/'.join(f'{row["input"]["p95UpperBoundMs"]:.4f}' for row in inputs)
task['implementation']['completed'].append(f'动画状态共享完成真实对照：初版仅完整构建共享在Tick121切换clip后128行由32引用退回128，实际接收78084对象未减少且局部7.29%未达10%拒绝。修正版仅完整构建/已准入绑定值变化时共享；624Tick/625状态图、618状态未变Tick新增调用0；原720Tick/484512drawable与15失效恢复通过。双720Tick真实MessageChannel121画面值一致，接收对象78084→55980(-28.31%)、变化行14736不变；21轮完整交接均值中位2.37435→2.01915ms(-14.96%)、轮P952.56370→2.38391ms，1250解码/转移通过。普通120输入对照/候选/复测P95={numbers}ms；最终'+('保留候选' if retained else '拒绝候选并恢复源码')+'。各5负控/13进程退出、GameScene像素/拾取/旧帧/设备/资源回收、树形精确值及128项/256KiB逻辑字节回收、类型lint通过。初次Node导入路径失败及冷构建候选失败保留；防闪烁设置未改，N08验收不提升。')
task['implementation']['remaining'][0]=('以新保留的动画状态共享生产源码继续当前持续窗口/全预设和完整帧16.7ms验证；实际接收对象再减28.31%、局部完整交接中位降14.96%，普通输入对照/候选/复测为'+numbers+'ms，不能据局部收益宣称稳定端到端改善。' if retained else '动画状态共享虽局部降低对象与交接成本，但普通输入保留条件未通过，已恢复上一版静态叶共享；避免原样重试。')+'保持全部准入、防闪烁配置、RAF-only及0/4ms两次准备。输出获取旧分段14项源码仍一致，已拒绝GL查询/flush/复制试验不得原样重跑；继续针对新证据减少重复工作，设备/60分钟/听音/管理员堆验证仍待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),retained=retained,bindings=len(hashes),aliases=len(aliases),ordinary=[row['input']['p95UpperBoundMs'] for row in inputs])))
