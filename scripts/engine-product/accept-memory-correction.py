"""Accept N08-01's corrected Studio/control windows, never the whole profile."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path):
    path = Path(path).resolve()
    hashes[str(path)] = sha(path)
    return read(path)


def verify(bindings, historical_sources=None):
    for path, expected in bindings.items():
        if sha(path) == expected:
            hashes[str(Path(path).resolve())] = expected
            continue
        saved = next((item for item in historical_sources or []
                      if Path(item['source']).resolve() == Path(path).resolve()
                      and item['sha256'] == expected), None)
        assert saved and sha(saved['snapshot']) == expected, path
        hashes[str(Path(saved['snapshot']).resolve())] = expected


assert len(sys.argv) == 3, 'Pass the complete Studio matrix and current control correction receipt'
matrix_path, control_path = [Path(p).resolve() for p in sys.argv[1:]]
matrix, control = bind(matrix_path), bind(control_path)
assert matrix['identity'] == 'engine-studio-startup-memory-matrix/1'
assert matrix['status'] == 'PASS_SCOPED_MEMORY_CHECKS'
assert matrix['failure'] is None and matrix['changedInputs'] == []
assert matrix['environmentStable'] is True and matrix['notRunRepetitions'] == []
assert len(matrix['windows']) == 3
verify(matrix['hashes'])
full = bind(matrix_path.parent / 'numeric-result.json')
assert full['status'] == 'PASS_SCOPED_MEMORY_CHECKS' and full['errors'] == []
assert len(full['windows']) == 3
verify(full['hashes'])
windows, parents = [], set()
for index, row in enumerate(matrix['windows'], 1):
    collected, numeric = row['collected'], row['numeric']
    assert collected['repetition'] == index and collected['status'] == 'PASS_SAMPLED_WINDOW'
    assert not collected['failure']
    assert numeric == full['windows'][index - 1]
    assert numeric['status'] == 'PASS_SCOPED_MEMORY_CHECKS'
    assert numeric['numeric']['failures'] == numeric['numeric']['errors'] == []
    work = numeric['observedResourceAndWork']
    assert work['observedResourceAndWorkChecks'] == 'PASS' and work['failures'] == []
    assert (work['cycles'], work['warmupCycles'], work['measuredCycles'], work['completedFrames']) == (39, 9, 30, 4680)
    directory = Path(collected['directory'])
    timeline = bind(directory / 'timeline/final.json')
    assert timeline['status'] == 'PASS' and timeline['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
    for key in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures', 'changedInputs']:
        assert not timeline[key], key
    writer = timeline['writer']
    assert writer['sealed'] and writer['failure'] is None
    assert writer['acceptedRecords'] == writer['writtenRecords'] == timeline['completeSamples']
    assert writer['acceptedBytes'] == writer['writtenBytes']
    assert writer['pendingRecords'] == writer['pendingBytes'] == 0
    launch = bind(directory / 'launch.json')
    assert launch['exitCode'] == launch['terminalExitCode'] == 0
    parent = (launch['pid'], launch['birth'])
    assert parent not in parents
    parents.add(parent)
    actor = bind(directory / 'workbench-result.json')
    assert actor['status'] == 'PASS' and actor.get('failure') is None
    assert actor['errors'] == actor['consoleErrors'] == [] and len(actor['cases']) == 1
    assert actor['cases'][0]['status'] == 'PASS'
    assert actor['cases'][0]['cycles'] == 39 and actor['cases'][0]['frames'] == 4680
    io_path = directory / 'observer-io.jsonl'
    io = [json.loads(line) for line in io_path.read_text(encoding='utf8').splitlines()]
    assert [r['sequence'] for r in io] == list(range(len(io)))
    assert io and all(r['status'] == 'WRITTEN' for r in io)
    hashes[str(io_path)] = sha(io_path)
    groups = [{k: group[k] for k in ['dpi', 'indicesMiB', 'exceeded']}
              for group in numeric['numeric']['groups'] if group['metric'] == 'privateBytes']
    assert [group['dpi'] for group in groups] == [1, 1.5, 2]
    assert all(not group['exceeded'] and max(group['indicesMiB'].values()) <= 30.72 for group in groups)
    assert max(numeric['numeric']['peaksMiB'].values()) <= 1228.8
    windows.append(dict(repetition=index, parent=dict(pid=parent[0], birth=parent[1]),
        cycles=39, frames=4680, samples=timeline['completeSamples'],
        peaksMiB=numeric['numeric']['peaksMiB'], privateGrowth=groups,
        originalRssAlert=work['rssAlert'], helperProofs=numeric['lifecycleComparisons'],
        closeMaxMs=work['closeMaxMs'], actorConsoleErrors=actor['consoleErrors'],
        writer=writer, observerIoMaximumMs=max(r['durationMs'] for r in io)))

assert control['identity'] in ['compositor-integration/1', 'ui-stable-shell-integration/1', 'studio-card-clip-integration/1', 'ui-glyph-raster-integration/1', 'studio-metric-flow-integration/1', 'ui-canvas-pool-integration/1']
assert control['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
assert control['controlEvidenceReused'] and not control['newControlCapture']
verify(control['hashes'])
historical_sources = list(control['historicalSourceBindings'])
if control['identity'] == 'ui-canvas-pool-integration/1':
    ancestor_path = control['priorIntegration']
    for expected in ['studio-metric-flow-integration/1', 'ui-glyph-raster-integration/1', 'studio-card-clip-integration/1', 'ui-stable-shell-integration/1', 'compositor-integration/1']:
        ancestor = bind(ancestor_path)
        assert ancestor['identity'] == expected and ancestor['controlNumeric'] == control['controlNumeric']
        verify(ancestor['hashes'], historical_sources)
        historical_sources.extend(dict(source=row.get('source', row.get('original')), snapshot=row['snapshot'], sha256=row['sha256'])
                                  for row in ancestor['historicalSourceBindings'])
        ancestor_path = ancestor.get('priorIntegration')
    assert matrix['hashes'][control['candidate']] == sha(control['candidate'])
    assert control['sourceChanges'] == [str(ROOT/'studio/electron/renderer/native-ui-surface-v2.ts')]
    assert control['addedSources'] == [str(ROOT/'studio/electron/renderer/native-ui-canvas-pool-v2.ts')]
    expected_checks = dict(surface=4, capacity=3, resize=5, pool=4, observerParity=1, ordinary=1)
    assert control['checks'].keys() == expected_checks.keys()
    regression_checks = []
    for name, count in expected_checks.items():
        path = control['checks'][name]; check = bind(path)
        assert check['status'] == 'PASS' and len(check['cases']) == count
        assert all(case['status'] == 'PASS' for case in check['cases'])
        assert check['failures'] == check['skips'] == check['changedInputs'] == []
        verify(check['hashes']); verify(check['artifactHashes'])
        if name == 'surface':
            assert check['cases'][0]['details']['detail']['comparisons'] == 14
            assert check['cases'][3]['details']['detail']['comparisons'] == 24
        if name == 'pool':
            assert [c['id'] for c in check['cases']] == ['context-reuse-empty-state', 'bounded-exclusive-idle-ownership', 'document-loss-and-failure-isolation', 'nine-lifetime-exact-surface-parity']
            reset, bounds, loss, repeated = [bind(c['details']['receipt']) for c in check['cases']]
            assert reset['defaultContext'] and reset['work']['idlePixelBytes'] == 0
            assert bounds['idle']['idle'] == bounds['work']['limit'] == 64
            assert bounds['idle']['discarded'] == 64 and bounds['work']['created'] == 129
            assert bounds['work']['idlePixelBytes'] == loss['work']['idlePixelBytes'] == 0
            assert repeated['lifetimes'] == 9 and repeated['comparisons'] == 27
            assert repeated['created'] == dict(baseline=144, candidate=16)
            assert repeated['work']['idlePixelBytes'] == 0 and repeated['work']['idle'] <= 64
        if name == 'ordinary':
            detail = check['cases'][0]['details']
            assert (detail['cycles'], detail['frames'], detail['staticPixelPairs'], detail['originalAssertions']) == (3, 360, 6, 40)
            assert detail['controlledWriteMs'] >= 190
            pool = bind(Path(detail['receipt']).parent/'canvas-pool-summary.json')
            assert pool['status'] == 'OBSERVED_REUSE' and len(pool['poolRows']) == 3
            count_contexts = detail['productCanvasContexts']
            assert 0 < count_contexts <= 64
            for row in pool['poolRows']:
                assert row['live']['contexts'] == row['closed']['contexts'] == count_contexts
                assert row['live']['identityErrors'] == row['closed']['identityErrors'] == 0
                assert all(c['collected'] or (not c['connected'] and c['width'] == c['height'] == 0 and all(a in ['width', 'height'] for a in c['attributes'])) for c in row['closed']['canvases'])
            assert all(c['cycles'] == 7 for c in pool['poolRows'][-1]['closed']['canvases'])
        regression_checks.append(dict(name=name, path=path, cases=count))
    for path in control['preservedFailures']:
        bind(path)
elif control['identity'] in ['ui-glyph-raster-integration/1', 'studio-metric-flow-integration/1']:
    metric_flow = control['identity'] == 'studio-metric-flow-integration/1'
    ancestor_path = control['priorIntegration']
    ancestors = (['ui-glyph-raster-integration/1'] if metric_flow else []) + ['studio-card-clip-integration/1', 'ui-stable-shell-integration/1', 'compositor-integration/1']
    for expected in ancestors:
        ancestor = bind(ancestor_path)
        assert ancestor['identity'] == expected
        assert ancestor['controlNumeric'] == control['controlNumeric']
        verify(ancestor['hashes'], historical_sources)
        historical_sources.extend(dict(source=row.get('source', row.get('original')), snapshot=row['snapshot'], sha256=row['sha256'])
                                  for row in ancestor['historicalSourceBindings'])
        ancestor_path = ancestor.get('priorIntegration')
    assert matrix['hashes'][control['candidate']] == sha(control['candidate'])
    expected_sources = ['Workbench.tsx', 'styles.css'] if metric_flow else ['native-ui-glyph-cache-v2.ts']
    assert control['sourceChanges'] == [str(ROOT/'studio/electron/renderer'/name) for name in expected_sources]
    expected_checks = dict(surface=4, capacity=3, resize=5, observerParity=1, ordinary=1)
    if metric_flow:
        expected_checks.update(neutral=1, layoutWork=1)
    assert control['checks'].keys() == expected_checks.keys()
    regression_checks = []
    for name, count in expected_checks.items():
        path = control['checks'][name]; check = bind(path)
        assert check['status'] == 'PASS' and len(check['cases']) == count
        assert all(case['status'] == 'PASS' for case in check['cases'])
        assert check['failures'] == check['skips'] == check['changedInputs'] == []
        historical_check = historical_sources if name in ['neutral', 'layoutWork'] else None
        verify(check['hashes'], historical_check); verify(check['artifactHashes'], historical_check)
        if name == 'surface':
            assert check['cases'][0]['details']['detail']['comparisons'] == 14
            assert check['cases'][3]['details']['detail']['comparisons'] == 24
        if name == 'ordinary':
            detail = check['cases'][0]['details']
            assert (detail['cycles'], detail['frames'], detail['staticPixelPairs'], detail['originalAssertions']) == (3, 360, 6, 40)
            assert detail['controlledWriteMs'] >= 190
            if metric_flow:
                assert detail['fullWindowReferencePairs'] == 3
                for cycle, dpi in enumerate([1.5, 2, 1]):
                    directory = Path(detail['receipt']).parent
                    cards = bind(directory / f'metric-flow-{cycle}.json')
                    geometry = bind(directory / f'summary-{cycle}-geometry.json')
                    assert len(cards) == 4 and all(c['display'] == 'block' and c['contentDisplay'] == 'flex' and c['direction'] == 'column' and c['minWidth'] == 'min-content' and c['gap'] == '7px' and c['children'] == 2 and c['contain'] == 'layout paint' and c['radius'] == '0px' for c in cards)
                    assert geometry['dpi'] == dpi and len(geometry['before']) == 12 and geometry['before'] == geometry['after']
            else:
                assert detail['providerDumps'] == 6 and detail['semanticRows'] == 20
                for cycle, dpi in enumerate([1.5, 2, 1]):
                    observed = bind(Path(detail['receipt']).parent / f'text-raster-{cycle}.json')
                    assert observed['dpi'] == dpi and observed['rowCount'] == 20
                    assert observed['text'] and sorted(c['id'] for c in observed['text']) == observed['visibleText']
                    assert all(c['willReadFrequently'] is False for c in observed['text'])
                    assert observed['images'] and all(c['willReadFrequently'] is False for c in observed['images'])
        if name == 'neutral':
            neutral = bind(check['cases'][0]['details']['receipt'])
            assert len(neutral['rows']) == 36 and all(r['geometryEqual'] and r['rgbaEqual'] and r['referenceGeometryEqual'] and r['referenceRgbaEqual'] for r in neutral['rows'])
        if name == 'layoutWork':
            rows = check['cases'][0]['details']['rows']
            assert [r['mode'] for r in rows] == ['grid', 'flow', 'flow', 'grid']
            assert [r['grids'] for r in rows] == [5, 1, 1, 5] and all(r['layoutCount'] == 120 for r in rows)
            assert min(r['types']['blink::GridSizingTrackCollection']['count'] for r in rows if r['mode'] == 'grid') > max(r['types']['blink::GridSizingTrackCollection']['count'] for r in rows if r['mode'] == 'flow')
        regression_checks.append(dict(name=name, path=path, cases=count))
    if metric_flow:
        pixels = bind(control['pixelReview'])
        assert pixels['status'] == 'PIXEL_PARITY_PASS_TRACE_REVIEW_REQUIRED' and len(pixels['comparisons']) == 3
        assert all(c['rgbaEqual'] and c['geometryEqual'] and c['changedPixels'] == 0 for c in pixels['comparisons'])
        verify(pixels['hashes'])
    else:
        providers = bind(control['providerAnalysis'])
        assert providers['identity'] == 'ui-glyph-raster-provider-analysis/1' and providers['status'] == 'ANALYZED_DIAGNOSTIC'
        verify(providers['hashes'])
        assert [(s['cycle'], s['phase'], s['dpi']) for s in providers['samples']] == [(c, p, [1.5, 2, 1][c]) for c in range(3) for p in ['before-close', 'after-close']]
        assert len(control['providerResources']) == 6
        for sample, observed in zip(providers['samples'], control['providerResources'], strict=True):
            groups = [g for g in sample['gpuImageGroups'] if any(label.startswith('CanvasResourceRaster') for label in g['childDebugLabels'])]
            assert observed['canvasRasterImages'] == sum(g['count'] for g in groups)
            assert observed['phase'] == sample['phase'] and observed['dpi'] == sample['dpi']
    for path in control['preservedFailures']:
        bind(path)
elif control['identity'] in ['ui-stable-shell-integration/1', 'studio-card-clip-integration/1']:
    card_clip = control['identity'] == 'studio-card-clip-integration/1'
    if card_clip:
        stable_integration = bind(control['priorIntegration'])
        assert stable_integration['identity'] == 'ui-stable-shell-integration/1'
        assert stable_integration['controlNumeric'] == control['controlNumeric']
        verify(stable_integration['hashes'], historical_sources)
        historical_sources.extend(dict(source=row['original'], snapshot=row['snapshot'], sha256=row['sha256'])
                                  for row in stable_integration['historicalSourceBindings'])
        prior_integration_path = stable_integration['priorIntegration']
    else:
        prior_integration_path = control['priorIntegration']
    historical_sources = [dict(source=row['original'], snapshot=row['snapshot'], sha256=row['sha256'])
                          if 'original' in row else row for row in historical_sources]
    prior_integration = bind(prior_integration_path)
    assert prior_integration['identity'] == 'compositor-integration/1'
    assert prior_integration['controlNumeric'] == control['controlNumeric']
    verify(prior_integration['hashes'], historical_sources)
    historical_sources.extend(prior_integration['historicalSourceBindings'])
    assert matrix['hashes'][control['candidate']] == sha(control['candidate'])
    changed_source = 'studio/electron/renderer/styles.css' if card_clip else 'studio/electron/renderer/native-ui-surface-v2.ts'
    assert control['sourceChanges'] == [str(ROOT/changed_source)]
    expected_checks = dict(surface=3, capacity=3, resize=5, observerParity=1, ordinary=1)
    if card_clip:
        expected_checks.update(clipCommands=1, cssExperiment=1)
        pixels = bind(control['pixelReview'])
        assert pixels['status'] == 'PIXEL_PARITY_PASS_TRACE_REVIEW_REQUIRED'
        assert len(pixels['comparisons']) == 3
        assert all(c['rgbaEqual'] and c['geometryEqual'] and c['changedPixels'] == 0 for c in pixels['comparisons'])
        verify(pixels['hashes'], historical_sources)
    assert control['checks'].keys() == expected_checks.keys()
    regression_checks = []
    for name, count in expected_checks.items():
        path = control['checks'][name]; check = bind(path)
        assert check['status'] == 'PASS' and len(check['cases']) == count
        assert all(case['status'] == 'PASS' for case in check['cases'])
        assert check['failures'] == check['skips'] == check['changedInputs'] == []
        historical_check = historical_sources if name in ['clipCommands', 'cssExperiment'] else None
        verify(check['hashes'], historical_check); verify(check['artifactHashes'], historical_check)
        if name == 'ordinary':
            detail = check['cases'][0]['details']
            assert (detail['cycles'], detail['frames'], detail['staticPixelPairs'], detail['originalAssertions']) == (3, 360, 6, 40)
            if card_clip:
                assert detail['controlledWriteMs'] >= 190
                for cycle, dpi in enumerate([1.5, 2, 1]):
                    observed = bind(Path(detail['receipt']).parent / f'card-clip-{cycle}.json')
                    assert observed['dpi'] == dpi and len(observed['cards']) == 4
                    assert all(c == dict(radius='0px', contain='layout paint', background='rgba(0, 0, 0, 0)', borderWidth='0px', borderStyle='none') for c in observed['cards'])
        if name == 'clipCommands':
            rows = check['cases'][0]['details']['rows']
            assert [r['dpi'] for r in rows] == [1, 1.5, 2]
            for row in rows:
                before, after = row['arms']
                assert row['rgbaEqual'] and row['geometryEqual']
                assert before['counts']['clipRRect'] == 4 and after['counts'].get('clipRRect', 0) == 0
                assert after['counts']['clipRect'] == before['counts']['clipRect'] + 4
                assert before['counts']['drawTextBlob'] == after['counts']['drawTextBlob'] == 8
        regression_checks.append(dict(name=name, path=path, cases=count))
else:
    regression_checks = list(control['checks'])
numeric = bind(control['controlNumeric'])
assert numeric['status'] == 'WITHIN_CONTROL_NUMERIC_ENVELOPE' and numeric['errors'] == []
assert len(numeric['cells']) == 3
assert {c['preset'] for c in numeric['cells']} == {'2d', '3d', 'mixed'}
assert all(c['status'] == 'WITHIN_CONTROL_NUMERIC_ENVELOPE' and not c['errors'] and not c['failures'] for c in numeric['cells'])
verify(numeric['hashes'], historical_sources)
capture = bind(numeric['receipt']['path'])
actor = bind(capture['actorReceipt']['path'])
assert capture['coverage']['status'] == 'COMPLETE_SAMPLED_WINDOW'
assert capture['retirement']['status'] == 'OBSERVED_OWNERS_RETIRED'
assert actor['status'] == 'PASS' and len(actor['cases']) == 4
assert all(c['status'] == 'PASS' for c in actor['cases'])
assert actor['failures'] == actor['skips'] == actor['changedInputs'] == []
for relative, count in [
    ('artifacts/engine-functional/N08/history-stream-work/run-fJ1gZS/result.json', 1),
    ('artifacts/engine-functional/N08/history-stream-semantics/run-GoqSSP/result.json', 4),
    ('artifacts/engine-functional/N08/history-append-reuse/run-DLTzpZ/result.json', 2),
]:
    check_path = ROOT / relative; check = bind(check_path)
    assert check['status'] == 'PASS' and len(check['cases']) == count
    assert all(c['status'] == 'PASS' for c in check['cases'])
    assert check['failures'] == check['skips'] == check['changedInputs'] == []
    verify(check['hashes']); verify(check['artifactHashes'])
    regression_checks.append(dict(path=str(check_path), cases=count))

plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
assert plan['identity'] == 'engine-product-development/1'
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] in ['IMPLEMENTING', 'VERIFYING']
assert all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
# Preserve every earlier progress/failure report as historical evidence. Their
# old source hashes are not represented as current-candidate qualification.
historical = []
for relative in task['evidence']:
    path = ROOT / relative
    hashes[str(path)] = sha(path)
    historical.append(relative)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='memory-correction-acceptance-', dir=ROOT / 'artifacts/engine-product/N08'))
receipt = out / 'result.json'
result = dict(identity='engine-memory-correction-acceptance/1', plan=plan['identity'], task='N08-01', status='PASS',
    acceptedCriteria=[a['id'] for a in task['acceptance']],
    evidence=dict(studio=str(matrix_path), control=str(control_path)), studioWindows=windows,
    controlCells=[{k: c[k] for k in ['preset', 'status', 'growthRiskMiB', 'peaksMiB']} for c in numeric['cells']],
    controlCoverage=capture['coverage'], controlRetirement=capture['retirement'],
    controlEvidenceReused=True, newControlCapture=False, historicalSourceBindings=historical_sources,
    currentRegressionChecks=regression_checks, preservedHistoricalEvidence=historical,
    hashes=hashes, failures=[], skips=[], changedInputs=[], qualification='N08_01_SCOPES_ONLY', formalWholeProfileAdmission=False,
    limitations=[
        'Accepts the known Studio-tree and native MCP control-process corrections under their frozen finite workloads; no whole-engine performance admission.',
        '100ms native sampling plus all recorded boundaries cannot establish unsampled transient maxima. RSS sharing and alerts remain in raw reports.',
        'Preserved older numeric, functional and observation failures are not overwritten or pooled with the three new independent Studio windows.',
        'The old 211.524648ms host scheduling overload was not reproduced by later diagnostics. These changed-source windows do not prove a general scheduler fix.',
        'Allocation traffic identifies repeated history serialization and prior owner corrections; it is not a complete native allocator census or proof of a leak.',
        'Compositor resource capacity bounds the measured reusable tile owner, not total GPU memory. Native MCP evidence is reused only for unchanged executable/runtime/fixture scope; Studio is newly measured.',
        'Stable-shell evidence, when supplied, covers DOM attachment, pixels and staging failure semantics; it does not attribute every OS-private byte to one allocation path. Rejected CSS experiments remain historical failures.',
        'Empty-canvas reuse evidence, when supplied, bounds idle shells and zero requested pixel dimensions; retained browser/driver context memory is covered by numeric windows, not inferred from those dimensions.',
        'Runtime/Player long-window memory, CPU/GPU/presentation, sustained throughput and input latency remain under N08-02/N08-03.',
        'Actual hearing, second audio device, native 192 DPI and privileged GPU observation remain deferred. No installation or publication.',
    ])
# Catch inputs changed while this review was reading them before any acceptance write.
verify(dict(hashes))
receipt.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
relative = receipt.relative_to(ROOT).as_posix()
task['status'] = 'DONE'
task['evidence'].append(relative)
for item in task['acceptance']:
    item['status'] = 'PASS'
    item['evidence'] = [relative]
task['implementation']['completed'].append('当前修正候选的三个独立 Studio 窗口均完成 39 生命周期、4680 帧及完整 100ms 采样，原生控制三预设也通过既定峰值和私有提交增长额度；逐窗原功能、退出、观察器封口及历史保存失败边界已核验。详见 ' + relative + '。')
task['implementation']['remaining'] = []
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(receipt=str(receipt), task=task['id'], status=task['status'])))
