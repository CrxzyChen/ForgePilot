"""Audit exact control images, private integration, reuse and scoped cost samples."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def bind(p, h=None):
    p = str(Path(p).resolve()); h = digest(p) if h is None else h
    assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h

def png(p):
    bind(p); image = Image.open(p).convert('RGBA'); assert image.size == (640, 480); return image.tobytes()

def summary(values):
    assert values and all(math.isfinite(v) and v > 0 for v in values)
    values = sorted(values); n = len(values)
    return dict(count=n, minimumMs=values[0], medianMs=(values[(n - 1) // 2] + values[n // 2]) / 2,
        p95Ms=values[math.ceil(n * .95) - 1], maximumMs=values[-1], meanMs=sum(values) / n)

for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json')
assert receipt['status'] == 'PASS_FOURTEEN_PRIVATE_INTEGRATION_ACTORS_ONLY' and not receipt['changedInputs']
assert receipt['originalNativeTestExecutions'] == 0 and receipt['productSourceChanged'] is False
assert receipt['originalOraclesTolerancesAndBudgetsChanged'] is False and len(receipt['actors']) == 14
compile_outcome = read(out / 'compiler-outcome.json'); assert compile_outcome['exitCode'] == 0 and not compile_outcome['timedOut']
assert policy['compilerProfile'] == dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0)
assert policy['measurementPlan']['preparedSceneReuseAfterFirstFrame'] is True
assert policy['measurementPlan']['measuredFrames'] == 600 and policy['measurementPlan']['warmupFrames'] == 60
assert policy['measurementPlan']['resolutions'] == [[640, 480], [1280, 720]] and policy['measurementPlan']['repeats'] == 3
for name in ['private-source-change.json', 'private-glb-source-change.json']:
    change = read(out / name); before = Path(change['beforeSnapshot']).read_bytes().decode('utf8'); after = before
    for edit in change['edits']:
        assert after.count(edit['before']) == 1; after = after.replace(edit['before'], edit['after'])
    if name == 'private-source-change.json': after += change['appendedEntrypoint']
    target = change['diagnosticMain' if name == 'private-source-change.json' else 'diagnosticSource']
    assert after.encode('utf8') == Path(target).read_bytes()
for copied in policy['copiedCurrentSource']:
    assert digest(copied['source']) == copied['sha256'] and digest(copied['copy']) == copied['copySha256']
    if Path(copied['copy']).name not in ['main.rs', 'static_mesh_gpu.rs']: assert copied['copySha256'] == copied['sha256']
assert len(policy['copiedCurrentSource']) == 286
names = ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
prior = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode/prepared-4dnjxuim'
transfer = ROOT / 'artifacts/engine-functional/r16-gpu-output-transfer/capture-9rm2xoig'
oracle = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2'
controls = []; measurements = []; costs = []; resize = []; fields = 0; decode_logs = 0; gpu_contexts = 0
expected = [(task, gpu, mode) for task in ['capture', 'cost', 'resize'] for gpu in ['nvidia', 'iris'] for mode in (['hardware', 'linear', 'integrated'] if task == 'capture' else ['hardware', 'integrated'])]
assert [(a['task'], a['gpu'], a['mode']) for a in receipt['actors']] == expected
for actor in receipt['actors']:
    task, gpu, mode = actor['task'], actor['gpu'], actor['mode']; folder = out / (task + '-' + gpu + '-' + mode); report = actor['actualReport']
    assert actor == read(folder / 'outcome.json') and report == read(folder / 'stdout.txt')
    assert actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut'] and actor['originalNativeTestExecutions'] == 0
    assert type(actor['pid']) is int and actor['pid'] > 0 and read(folder / 'started.json') == dict(pid=actor['pid'], command=actor['command'])
    assert actor['command'] == [policy['executable'], policy['fixture'], str(folder), task]
    adapter = next(a for a in policy['actors'] if a['name'] == gpu)
    count = {'capture': 5, 'cost': 6, 'resize': 1}[task]; gpu_contexts += count
    assert len(actor['actualAdapterRaw']) == count and all(adapter['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actor['actualAdapterRaw'])
    selected = actor['selectedEnvironment']; assert selected['R16_PRIVATE_TRANSFER'] == ('1' if mode == 'integrated' else '0')
    assert selected['R16_PRIVATE_TEXTURE_DECODE'] == ('hardware' if mode == 'hardware' else 'cpu-float32')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8').splitlines()
    source_uploads = [json.loads(s.split(' ', 1)[1]) for s in stderr if s.startswith('private-glb-source-upload ')]
    decoded = [json.loads(s.split(' ', 1)[1]) for s in stderr if s.startswith('private-color-texture-decode ')]
    assert len(source_uploads) == count and len(decoded) == (0 if mode == 'hardware' else count)
    decode_logs += len(decoded)
    for upload in source_uploads:
        assert upload == dict(cpuDecode=mode != 'hardware', srgb=True, sourceFormat='Rgba8UnormSrgb' if mode == 'hardware' else 'Rgba32Float',
            level=0, width=4, height=1, sourceStride=4 if mode == 'hardware' else 16, uploadedBytes=16 if mode == 'hardware' else 64)
    if task == 'capture':
        assert [r['name'] for r in report['frames']] == names and report['sourceToOutputCpuReadbacks'] == report['sourceToOutputCpuUploads'] == 0
        for row in report['frames']:
            name = row['name']; assert row['sampleCount'] == 4 and row['terminalTransferSamples'] == (1 if mode == 'integrated' else 0)
            work = row['work']['colorTargets']; assert work['targetGenerations'] == 1 and work['pipelineCreations'] == (1 if mode == 'integrated' else 0)
            if mode == 'linear':
                path = folder / (name + '.rgba32float.raw'); bind(path); data = path.read_bytes(); values = array('f'); values.frombytes(data)
                assert len(data) == 4915200 and all(math.isfinite(v) for v in values); fields += len(values)
                control = prior / (gpu + '-cpu-float32-float32') / path.name; bind(control); assert data == control.read_bytes()
            else:
                path = folder / (name + '.png'); data = png(path)
                control = prior / (gpu + '-hardware-srgb8') / path.name if mode == 'hardware' else transfer / gpu / (name + '.rgba8.raw')
                bind(control); control_data = png(control) if mode == 'hardware' else control.read_bytes()
                assert data == control_data, (gpu, mode, name, 'control image changed')
                if mode == 'integrated':
                    ref = png(oracle / path.name); delta = [abs(a - b) for a, b in zip(data, ref)]
                    mean = sum(delta) / len(delta); fraction = sum(d > 2 for d in delta) / len(delta)
                    measurements.append(dict(gpu=gpu, name=name, meanAbsoluteChannelError=mean, fractionOverTwo=fraction,
                        originalMeanLimit=.1, originalFractionLimit=.005, originalNumericPredicatePassed=mean <= .1 and fraction <= .005, originalNativeCaseExecuted=False))
            controls.append(dict(task=task, gpu=gpu, mode=mode, name=name, exactControl=True))
    elif task == 'cost':
        assert [(r['width'], r['height'], r['repeat']) for r in report['cells']] == [(w, h, rep) for w, h in [(640, 480), (1280, 720)] for rep in range(1, 4)]
        for cell in report['cells']:
            assert cell['preparedSceneReuseAfterFirstFrame'] is True and cell['renderCallScope'].startswith('Cached prepared-scene')
            assert cell['warmupFrames'] == 60 and cell['measuredFrames'] == 600 and cell['pixelReadbacksDuringCostFrames'] == 0 and cell['queueWaitAfterEachFrameOutsideRenderCallMs'] is True
            before, warm, after = [cell[k] for k in ['workBefore', 'workAfterWarm', 'workAfterMeasured']]
            for key in ['animationModelDecodes', 'animationSourceParses', 'animationGpuUploads', 'ownedResourceGpuPayloadBytes']:
                assert warm[key] == after[key], (gpu, mode, key, 'warm resource work or ownership changed')
            for key in ['staticResourceWork', 'textureWork']:
                assert {k: v for k, v in warm[key].items() if k != 'cache_hits'} == {k: v for k, v in after[key].items() if k != 'cache_hits'}, (gpu, mode, key)
            target = after['colorTargets']; assert target['targetGenerations'] == 1 and target['pipelineCreations'] == (1 if mode == 'integrated' else 0)
            assert target['bindGroupCreations'] == (1 if mode == 'integrated' else 0) and target['explicitTransferPasses'] == (660 if mode == 'integrated' else 0)
            assert target['sourceToOutputCpuReadbacks'] == target['sourceToOutputCpuUploads'] == 0
            pixels = cell['width'] * cell['height']; bytes_ = pixels * (84 if mode == 'integrated' else 20)
            assert after['msaaColorBytes'] + target['linearTargetBytes'] + target['outputTargetBytes'] == bytes_
            raw = cell['gpu']['samples']; wall = cell['renderCallSamples']; assert len(raw) == len(wall) == 660 and cell['gpu']['singleReadbackAfterAllFrames'] is True
            assert [r['frame'] for r in raw] == [r['frame'] for r in wall] == list(range(1, 661))
            period = cell['gpu']['timestampPeriodNs']; assert math.isfinite(period) and period > 0
            for row in raw:
                assert row['renderBegin'] > 0 and row['renderEnd'] > row['renderBegin']
                assert row['renderEncoderMs'] == (row['renderEnd'] - row['renderBegin']) * period / 1e6
                if mode == 'integrated':
                    assert row['renderBegin'] <= row['transferBegin'] < row['transferEnd'] <= row['renderEnd']
                    assert row['transferMs'] == (row['transferEnd'] - row['transferBegin']) * period / 1e6
                else: assert row['transferBegin'] is row['transferEnd'] is row['transferMs'] is None
            costs.append(dict(gpu=gpu, mode=mode, width=cell['width'], height=cell['height'], repeat=cell['repeat'],
                renderEncoder=summary([r['renderEncoderMs'] for r in raw[60:]]), transfer=summary([r['transferMs'] for r in raw[60:]]) if mode == 'integrated' else None,
                renderCall=summary([r['renderCallMs'] for r in wall[60:]]), hotResourceWorkDeltaZero=True, hotColorTargetsReused=True,
                colorTargetPayloadBytes=bytes_, ownedResourceGpuPayloadBytes=after['ownedResourceGpuPayloadBytes']))
    else:
        assert report['deviceDestroyCalled'] is True and len(report['reports']) == 5
        rows = [r['colorTargets'] for r in report['reports']]
        assert [r['targetGenerations'] for r in rows] == [1, 1, 2, 2, 3]
        assert [(r['width'], r['height']) for r in rows] == [(640, 480), (640, 480), (1280, 720), (1280, 720), (640, 480)]
        assert all(r['pipelineCreations'] == (1 if mode == 'integrated' else 0) for r in rows)
        assert [r['bindGroupCreations'] for r in rows] == ([1, 1, 2, 2, 3] if mode == 'integrated' else [0] * 5)
        resize.append(dict(gpu=gpu, mode=mode, targetGenerations=[1, 1, 2, 2, 3], pipelineReused=True, deviceDestroyCalled=True))
assert len(controls) == 30 and len(measurements) == 10 and fields == 12288000 and len(costs) == 24 and len(resize) == 4 and gpu_contexts == 58 and decode_logs == 34
comparisons = []
for candidate in [c for c in costs if c['mode'] == 'integrated']:
    base = next(c for c in costs if c['mode'] == 'hardware' and all(c[k] == candidate[k] for k in ['gpu', 'width', 'height', 'repeat']))
    comparisons.append(dict(gpu=candidate['gpu'], width=candidate['width'], height=candidate['height'], repeat=candidate['repeat'],
        renderEncoderMedianDeltaMs=candidate['renderEncoder']['medianMs'] - base['renderEncoder']['medianMs'],
        renderEncoderP95DeltaMs=candidate['renderEncoder']['p95Ms'] - base['renderEncoder']['p95Ms'],
        colorTargetPayloadDeltaBytes=candidate['colorTargetPayloadBytes'] - base['colorTargetPayloadBytes'],
        staticOwnedPayloadDeltaBytes=candidate['ownedResourceGpuPayloadBytes'] - base['ownedResourceGpuPayloadBytes']))
result = dict(identity='r16-private-color-integrated-audit/1', status='PASS_PRIVATE_INTEGRATED_COLOR_AND_SCOPED_COST_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-and-structured-private-edits', 'fourteen-owned-terminal-hardware-actors', 'thirty-exact-control-images',
        'ten-original-numeric-predicates-measured', 'twenty-four-complete-bounded-timestamp-cells', 'warm-resource-work-and-color-target-reuse', 'four-private-resize-and-destroy-cells']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], controls=controls, imageNumericMeasurements=measurements,
    originalNumericPredicatePassCount=sum(m['originalNumericPredicatePassed'] for m in measurements), costs=costs, costComparisons=comparisons, resize=resize,
    gpuContexts=58, actualColorDecodeUploads=34, capturedFrames=30, costRenderFrames=15840, measuredRenderFrames=14400, completeWarmAndMeasuredGpuTimestampFrames=15840,
    sourceToOutputCpuReadbacks=0, sourceToOutputCpuUploads=0, sourceColorAllocationMultiplier=4, colorTargetPayloadMultiplier=4.2,
    costScope='Private cached prepared-scene render encoder shadow/main/terminal transfer only;animation/resource preparation bypassed afterfirst frame,queuewait/presentation/compositor and complete Studio qualification excluded;renderCall samples are prepared scene only.',
    preparedSceneReuseAfterFirstFrame=True, fullRenderCallCost='NOT_MEASURED_INITIAL_COLLECTOR_TIMED_OUT', integratedRendererOutput=True, productSourceChanged=False, productCorrectionAdopted=False, productRebuilt=False, publicProjectSdkAdmission=False,
    originalNativeTestExecutions=0, originalOraclesTolerancesAndBudgetsChanged=False, defaultOriginalMorphOutcome='FAIL', sourceFormatCostQualified=False,
    presentedFrameQualification='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], originalNumericPredicatePassCount=result['originalNumericPredicatePassCount'], actors=14,
    capturedFrames=30, costCells=24, gpuContexts=58, comparisons=comparisons)))
