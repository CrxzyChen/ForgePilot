"""Audit all private GPU timestamps, ownership/reuse counters and resize paths."""
import hashlib
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-compact')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'cost-contract.json'); receipt = read(out / 'result.json'); hashes = {}

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def bind(p, h=None):
    p = str(Path(p).resolve()); h = digest(p) if h is None else h; assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h

def summary(values):
    assert values and all(math.isfinite(v) and v > 0 for v in values); values = sorted(values); n = len(values)
    return dict(count=n, minimumMs=values[0], medianMs=(values[(n - 1) // 2] + values[n // 2]) / 2, p95Ms=values[math.ceil(n * .95) - 1], maximumMs=values[-1], meanMs=sum(values) / n)

for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json')
assert receipt['status'] == 'PASS_EIGHT_PRIVATE_COMPACT_COST_ACTORS_ONLY' and not receipt['changedInputs']
assert receipt['originalNativeTestExecutions'] == 0 and receipt['productSourceChanged'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
image_audit = read(policy['priorImageAudit']); rows = [r for r in image_audit['measurements'] if r['variant'] == policy['selectedVariant']]
assert len(rows) == 10 and all(r['originalNumericPredicatePassed'] for r in rows)
assert policy['warmupFrames'] == 60 and policy['measuredFrames'] == 600 and policy['repeats'] == 3 and policy['resolutions'] == [[640, 480], [1280, 720]]
expected = [(t, gpu, mode) for t in ['cost', 'resize'] for gpu in ['nvidia', 'iris'] for mode in ['hardware', policy['selectedVariant']]]
assert [(a['task'], a['gpu'], a['mode']) for a in receipt['actors']] == expected
costs = []; resize = []; contexts = 0; uploads = 0
for actor in receipt['actors']:
    task, gpu, mode = actor['task'], actor['gpu'], actor['mode']; hardware = mode == 'hardware'; folder = out / (task + '-' + gpu + '-' + mode); report = actor['actualReport']
    assert actor == read(folder / 'outcome.json') and report == read(folder / 'stdout.txt')
    assert actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut'] and actor['originalNativeTestExecutions'] == 0
    assert type(actor['pid']) is int and actor['pid'] > 0 and read(folder / 'started.json') == dict(pid=actor['pid'], command=actor['command'])
    assert actor['command'] == [policy['executable'], policy['fixture'], str(folder), task]
    adapter = next(a for a in policy['actors'] if a['name'] == gpu); count = 6 if task == 'cost' else 1; contexts += count
    assert len(actor['actualAdapterRaw']) == count and all(adapter['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actor['actualAdapterRaw'])
    assert actor['selectedEnvironment']['R16_PRIVATE_COST'] == ('1' if task == 'cost' else '0')
    source_bits = 8 if hardware else policy['sourceBits']; target_bits = 8 if hardware else policy['targetBits']
    source_stride = {8: 4, 16: 8, 32: 16}[source_bits]; bpp = {8: 20, 16: 44, 32: 84}[target_bits]
    logs = (folder / 'stderr.txt').read_text(encoding='utf8').splitlines()
    source = [json.loads(s.split(' ', 1)[1]) for s in logs if s.startswith('private-glb-source-upload ')]
    converted = [json.loads(s.split(' ', 1)[1]) for s in logs if s.startswith('private-color-texture-decode ')]
    assert len(source) == count and len(converted) == (0 if hardware else count); uploads += len(source)
    assert all(u == dict(cpuDecode=not hardware, srgb=True, sourceFormat={8: 'Rgba8UnormSrgb', 16: 'Rgba16Float', 32: 'Rgba32Float'}[source_bits], level=0, width=4, height=1, sourceStride=source_stride, uploadedBytes=source_stride * 4) for u in source)
    if task == 'cost':
        assert [(c['width'], c['height'], c['repeat']) for c in report['cells']] == [(w, h, r) for w, h in [(640, 480), (1280, 720)] for r in range(1, 4)]
        for cell in report['cells']:
            assert cell['warmupFrames'] == 60 and cell['measuredFrames'] == 600 and cell['pixelReadbacksDuringCostFrames'] == 0 and cell['preparedSceneReuseAfterFirstFrame'] is True and cell['queueWaitAfterEachFrameOutsideRenderCallMs'] is True
            warm, after = [cell[k] for k in ['workAfterWarm', 'workAfterMeasured']]
            for key in ['animationModelDecodes', 'animationSourceParses', 'animationGpuUploads', 'ownedResourceGpuPayloadBytes']:
                assert warm[key] == after[key]
            for key in ['staticResourceWork', 'textureWork']:
                assert {k: v for k, v in warm[key].items() if k != 'cache_hits'} == {k: v for k, v in after[key].items() if k != 'cache_hits'}
            target = after['colorTargets']; assert target['targetGenerations'] == 1 and target['pipelineCreations'] == target['bindGroupCreations'] == (0 if hardware else 1)
            assert target['explicitTransferPasses'] == (0 if hardware else 660) and target['sourceToOutputCpuReadbacks'] == target['sourceToOutputCpuUploads'] == 0
            bytes_ = cell['width'] * cell['height'] * bpp
            assert after['msaaColorBytes'] + target['linearTargetBytes'] + target['outputTargetBytes'] == bytes_
            raw = cell['gpu']['samples']; wall = cell['renderCallSamples']; assert len(raw) == len(wall) == 660 and cell['gpu']['singleReadbackAfterAllFrames'] is True
            assert [r['frame'] for r in raw] == [r['frame'] for r in wall] == list(range(1, 661)); period = cell['gpu']['timestampPeriodNs']; assert math.isfinite(period) and period > 0
            for row in raw:
                assert row['renderBegin'] > 0 and row['renderEnd'] > row['renderBegin'] and row['renderEncoderMs'] == (row['renderEnd'] - row['renderBegin']) * period / 1e6
                if hardware: assert row['transferBegin'] is row['transferEnd'] is row['transferMs'] is None
                else:
                    assert row['renderBegin'] <= row['transferBegin'] < row['transferEnd'] <= row['renderEnd'] and row['transferMs'] == (row['transferEnd'] - row['transferBegin']) * period / 1e6
            costs.append(dict(gpu=gpu, mode=mode, width=cell['width'], height=cell['height'], repeat=cell['repeat'], renderEncoder=summary([r['renderEncoderMs'] for r in raw[60:]]),
                transfer=None if hardware else summary([r['transferMs'] for r in raw[60:]]), renderCall=summary([r['renderCallMs'] for r in wall[60:]]),
                hotResourceWorkDeltaZero=True, hotColorTargetsReused=True, colorTargetPayloadBytes=bytes_, ownedResourceGpuPayloadBytes=after['ownedResourceGpuPayloadBytes']))
    else:
        assert report['deviceDestroyCalled'] is True and len(report['reports']) == 5
        target = [r['colorTargets'] for r in report['reports']]; assert [r['targetGenerations'] for r in target] == [1, 1, 2, 2, 3]
        assert [(r['width'], r['height']) for r in target] == [(640, 480), (640, 480), (1280, 720), (1280, 720), (640, 480)]
        assert all(r['pipelineCreations'] == (0 if hardware else 1) for r in target)
        assert [r['bindGroupCreations'] for r in target] == ([0] * 5 if hardware else [1, 1, 2, 2, 3])
        resize.append(dict(gpu=gpu, mode=mode, pipelineReused=True, targetGenerations=[1, 1, 2, 2, 3], deviceDestroyCalled=True))
assert len(costs) == 24 and len(resize) == 4 and contexts == uploads == 28
comparisons = []
for c in [r for r in costs if r['mode'] != 'hardware']:
    base = next(r for r in costs if r['mode'] == 'hardware' and all(r[k] == c[k] for k in ['gpu', 'width', 'height', 'repeat']))
    delta = c['ownedResourceGpuPayloadBytes'] - base['ownedResourceGpuPayloadBytes']; assert delta == (16 if policy['sourceBits'] == 16 else 48)
    comparisons.append(dict(gpu=c['gpu'], width=c['width'], height=c['height'], repeat=c['repeat'], renderEncoderMedianDeltaMs=c['renderEncoder']['medianMs'] - base['renderEncoder']['medianMs'],
        renderEncoderP95DeltaMs=c['renderEncoder']['p95Ms'] - base['renderEncoder']['p95Ms'], colorTargetPayloadDeltaBytes=c['colorTargetPayloadBytes'] - base['colorTargetPayloadBytes'], staticOwnedPayloadDeltaBytes=delta))
result = dict(identity='r16-private-color-compact-cost-audit/1', status='PASS_PRIVATE_COMPACT_FORMAT_SCOPED_COST_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['eligible-unchanged-original-image-predicates', 'eight-terminal-owned-hardware-actors', 'twenty-four-complete-bounded-timestamp-cells', 'prepared-scene-resource-and-color-target-reuse', 'four-resize-and-device-destroy-cells']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], selectedVariant=policy['selectedVariant'], costs=costs, comparisons=comparisons, resize=resize,
    diagnosticActors=8, diagnosticGpuContexts=28, actualGlbUploads=28, costCells=24, measuredRenderFrames=14400, completeWarmAndMeasuredFrames=15840,
    sourceColorAllocationMultiplier=2 if policy['sourceBits'] == 16 else 4, colorTargetPayloadMultiplier=2.2 if policy['targetBits'] == 16 else 4.2,
    preparedSceneReuseAfterFirstFrame=True, fullRenderCallCost='NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT', originalNativeTestExecutions=0,
    productSourceChanged=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False, defaultOriginalMorphOutcome='FAIL',
    actualPresentedFrames='NOT_RUN', sourceFormatCostQualified=False, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    scope=policy['scope'])
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], selectedVariant=policy['selectedVariant'], comparisons=comparisons, measuredFrames=14400)))
