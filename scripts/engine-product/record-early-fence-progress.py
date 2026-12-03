"""Preserve traced early-fence behavior and reject extrapolation to normal work."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        value = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or value == expected, (str(p), expected, value)
    hashes[str(p)] = value
    return p


def bound(p):
    data = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes'):
        for name, h in data.get(key, {}).items():
            bind(name, h)
    return data


def gate(task, run):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    g = bound(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 1
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    assert g['cases'][0]['status'] == 'PASS'
    return dict(path=str(p), details=g['cases'][0]['details'])


trace = gate('early-fence-service-trace', 'run-RgeZeS')
hidden = gate('early-fence-visibility-hidden', 'run-T8G5IH')
visible = gate('early-fence-visibility-visible', 'run-9Kj5fF')
copy = gate('fence-copy-progress', 'run-5omboo')
order = gate('fence-progress-order', 'run-fabvNu')
normal = gate('final-fence-progress-copy', 'run-R8Qy99')
analysis = bound(base / 'early-fence-service-trace-qEaszZ/service-analysis.json')
assert analysis['events'] == 35307 and analysis['marks'] == 616
assert len(analysis['fences']) == 25 and len(analysis['negativeControls']) == 7
assert analysis['stats']['early']['cacheTasks']['minimum'] >= 40
assert analysis['stats']['early']['gpuServiceWorkCalls']['minimum'] >= 126
assert analysis['stats']['early']['maxCacheTaskGapMs']['maximum'] < 9
assert trace['details']['allocated'] == trace['details']['deleted'] == 238
for evidence in (hidden, visible):
    d = evidence['details']
    assert d['triples'] == 5 and d['allocated'] == d['deleted'] == 248 and d['ownedAfterClose'] == 0
assert hidden['details']['environment'] == visible['details']['environment']
assert 'Direct3D11' in hidden['details']['environment']['renderer']
assert copy['details']['triples'] == 31 and len(copy['details']['controls']) == 6
assert copy['details']['allocated'] == copy['details']['deleted'] == 410
assert order['details']['rounds'] == 13 and len(order['details']['controls']) == 6
assert order['details']['allocated'] == order['details']['deleted'] == 422
n = normal['details']
assert n['pairs'] == 31 and len(n['controls']) == 5
assert n['allocated'] == n['deleted'] == 222 and n['ownedAfterClose'] == 0
assert n['decision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and n['reduction'] == 0
contrast = bound(base / 'early-fence-ordinary-contrast.json')
assert len(contrast['rows']) == 51 and len(contrast['sourceExclusions']) == 3
assert contrast['ordinaryMain']['totalMs']['samples'] == 43
assert contrast['ordinaryMain']['totalMs']['p50'] == 7.5

receipts = []
for folder in ('early-fence-source-yr4_dck8', 'early-fence-angle-source-1nohdyw1',
               'early-fence-angle-context-qykwymxd'):
    p = base / folder / 'sources.json'
    d = bound(p)
    assert d['binaryBuildAttestation'] is False
    for row in d['rows']:
        if 'source' in row:
            bind(row['source'], row['sha256'])
        else:
            assert 'error' in row
    receipts.append(str(p))
for name in ('N08-EARLY-FENCE-SERVICE-TRACE.json', 'N08-EARLY-FENCE-VISIBILITY.json',
             'N08-FENCE-COPY-PROGRESS.json', 'N08-FENCE-PROGRESS-ORDER.json',
             'N08-FINAL-FENCE-PROGRESS-COPY.json'):
    bound(root / 'docs/development/contracts' / name)
for name in ('early-fence-service-trace', 'early-fence-visibility', 'fence-copy-progress',
             'fence-progress-order', 'final-fence-progress-copy'):
    bind(root / 'scripts/engine-product' / f'check-{name}.mjs')
    lint = bind(base / f'{name}-lint.log')
    assert not lint.read_text(encoding='utf8').strip()
    if name == 'early-fence-visibility':
        bind(base / f'{name}-hidden.log')
        bind(base / f'{name}-visible.log')
    else:
        bind(base / f'{name}-check.log')
bind(base / 'early-fence-service-analysis.log')
bind(root / 'scripts/engine-product/analyze-early-fence-service-trace.py')
prior = bound(base / 'activity-wait-progress-xm697jg0/result.json')
for name, h in prior['productionSources'].items():
    bind(name, h)
bind(__file__)
record = dict(
    identity='n08-early-fence-progress/1',
    status='EARLY_WAIT_REQUIRES_GPU_WORK_NORMAL_TRANSACTION_COPY_REJECTED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    productionChanged=False, qualification='NOT_RUN',
    trace=trace, traceAnalysis=str(base / 'early-fence-service-trace-qEaszZ/service-analysis.json'),
    visibilityControls=[hidden, visible], privateCopy=copy, placementControls=order,
    normalTransaction=normal, priorOrdinaryContrast=str(base / 'early-fence-ordinary-contrast.json'),
    sourceReceipts=receipts, productionSources=prior['productionSources'],
    findings=[
        'Bounded trace35307events/616exactmarks/25fences/7negativecontrols passes. Ten earlyfences median188.1ms; renderer taskunion5.095ms,45.5cachetasks,maxcachegap<=8.835ms;GPU servicework128calls median. This excludes an uninterrupted188ms blockedrenderer task for thisisolatedcase, not exactdrivercompletion attribution.',
        'Independent hidden/visible windowcontrols reproduce early-certificate waits194.7/181ms onactualRTX3060Laptop ANGLED3D11; bothdocumentvisibilityState visible withbackgroundThrottlingfalse. Canvas remains detached, so this testswindowvisibility only, not all compositor/occlusion conditions.',
        '31triple actual4byteprivateGPUcopy+flush changes earlyfence wait192.8to5.1ms,410resourcesretired andexactbounds/checks retained.13four-mode rounds separate mechanism: fence-only192.9,extraflush198.3,copybefore4.8,copyafter4.8ms. Actualcopiedsentinelverified;422resourcesretired. No exactdriverfunction inferred from this intervention.',
        'Appliedsamecopy immediatelybeforeoriginalfinalfence onnormalfulltransaction,withoutadditionalmidfence:31pairs medians8.3to8.3ms,zero gain. Bothactivityqueries andallcertifiedbounds remain,222resourcesretired. Candidate rejected underfrozen10percent gate; noordinarytrial orproductionprogressbuffers installed.',
        'Reverified priorordinarytracehashes andpreserved3ambiguousfence exclusions. Accepted51fences:ordinarymain43samplesmedian7.5ms,post-cachepollmedian4.549ms,GPUserviceworkmedian2calls; not theisolated188ms/128servicechecks. No newordinaryperformancequalification claimed.',
        'MatchingupstreamChromium/ANGLEsources explainpublicWebGLcache versusservicefence polling andD3Dflush paths, butnotbinarybuildattestation orproofwhichEGLfence branchwasused. Failed503/404fetchreceipts preserved; successfulfileshashbound.',
        'Production andnonflicker settings unchanged. N08A1/A2/A3 stillNOT_RUN; originalN06listening/N08-01privilegedheapdeferrals unchanged.'
    ],
    next='Return to ordinary first8input trace and its measured cache-permission-to-poll/main-thread work. Do not optimize theextraearly-fence190ms diagnostic as if itwereordinarylatency. Reuse matchedraw/source evidence and examine concrete ordinary callback/preparation work before another candidate. Do not retry unchangedcopy/extraflush/service-query/output-hint/2to1activity-query candidates; privatecontextownership remains unproven forborrowedcanvasmaps.',
    hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='early-fence-progress-', dir=base))
p = out / 'result.json'
p.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('early-fence-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('早期fence有界trace35307事件/616精确标记/25fence/7负控制通过：额外早期等待中位188.1ms内45.5次浏览器cache任务、128次GPU服务检查，主线程任务并集仅5.095ms，不能归为整段回调阻塞。隐藏/可见窗口均复现且实测RTX3060Laptop ANGLED3D11；canvas仍离屏不作全面遮挡结论。31三联4字节GPU拷贝将早期等待192.8→5.1ms，13四路确认额外flush无效、前后拷贝均4.8ms；但正常完整事务31对8.3→8.3ms零收益，拒绝合入。原普通trace51已归因fence哈希重验并保留3排除，主帧43样本中位7.5ms、cache许可后到轮询4.549ms，与额外190ms现象不同；生产、防闪烁和资格状态不变。')
task['implementation']['remaining'][0] = '保持防闪烁与完整校验；回到普通入口既有first8input trace的cache许可后轮询等待和具体主线程准备工作，不把额外早期fence约190ms诊断当普通输入瓶颈。实际4字节GPU拷贝只解决该额外fence现象，正常事务31对零收益已拒绝；额外flush、服务查询、结果缓冲COPY、2→1活动查询不作同样重试。复用哈希匹配证据，对普通回调/预备工作继续定位再选新优化；上下文全局状态复用仍需真正独占所有权。N08A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(p), bindings=len(hashes), productionChanged=False,
                      normalDecision=n['decision'])))
