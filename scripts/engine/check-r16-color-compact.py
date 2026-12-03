"""Measure format alternatives against unchanged exact controls and original image predicates."""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-compact')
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

def decode(encoded, bits):
    out = bytearray()
    for i, byte in enumerate(encoded):
        v = byte / 255.0
        if i % 4 != 3: v = v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
        f32 = struct.unpack('<f', struct.pack('<f', v))[0]
        out.extend(struct.pack('<e' if bits == 16 else '<f', f32))
    return bytes(out)

for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json')
assert receipt['status'] == 'PASS_EIGHT_PRIVATE_COMPACT_CAPTURES_ONLY' and not receipt['changedInputs']
assert receipt['originalNativeTestExecutions'] == 0 and receipt['productSourceChanged'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
compiler = read(out / 'compiler-outcome.json'); assert compiler['exitCode'] == 0 and not compiler['timedOut']
assert policy['compilerProfile'] == dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0)
half = next(r for r in policy['existingDependencies'] if r['crate'] == 'half'); assert policy['externs']['half'] == half['library']
assert half['sha256'] == '1beca2827cd7f7192f895525f44e8d391a3ffc560224c70fd850dc9eebfed7e1'
for file in ['private-source-change.json', 'private-glb-source-change.json']:
    change = read(out / file); text = Path(change['beforeSnapshot']).read_bytes().decode('utf8')
    for edit in change['edits']:
        assert text.count(edit['before']) == 1; text = text.replace(edit['before'], edit['after'])
    if file == 'private-source-change.json': text += change['appendedEntrypoint']
    target = change['diagnosticMain' if file == 'private-source-change.json' else 'diagnosticSource']
    assert text.encode('utf8') == Path(target).read_bytes()
for item in policy['copiedCurrentSource']:
    assert digest(item['source']) == item['sha256'] and digest(item['copy']) == item['copySha256']
    if Path(item['copy']).name not in ['main.rs', 'static_mesh_gpu.rs']: assert item['copySha256'] == item['sha256']
assert len(policy['copiedCurrentSource']) == 286
names = ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
variants = ['source32-target32', 'source16-target32', 'source32-target16', 'source16-target16']
assert [(a['gpu'], a['variant']) for a in receipt['actors']] == [(gpu, v) for gpu in ['nvidia', 'iris'] for v in variants]
control = ROOT / 'artifacts/engine-functional/r16-color-integrated-renderer/prepared-qu49kwy5'
oracle = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2'
hardware = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode/prepared-4dnjxuim'
encoded = bytes(c for i in range(256) for c in [i, i * 17 % 256, i * 37 % 256, i])
fixture = read(policy['fixture']); texture = Path(fixture['root']) / 'assets/images/114869318299aec2f1da7cfaad3222e2fd2f0abf23bbd18d86670ba72f33c9d0.png'
bind(texture); palette = Image.open(texture).convert('RGBA').tobytes(); assert len(palette) == 16
measurements = []; exact = []; neutral = []; upload_proof = []; images = {}
for actor in receipt['actors']:
    gpu, variant, bits, target_bits = actor['gpu'], actor['variant'], actor['sourceBits'], actor['targetBits']; folder = out / (gpu + '-' + variant)
    report = actor['actualReport']; assert actor == read(folder / 'outcome.json') and report == read(folder / 'stdout.txt')
    assert actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut'] and actor['originalNativeTestExecutions'] == 0
    assert type(actor['pid']) is int and actor['pid'] > 0 and read(folder / 'started.json') == dict(pid=actor['pid'], command=actor['command'])
    assert actor['command'] == [policy['executable'], policy['fixture'], str(folder), 'capture']
    adapter = next(a for a in policy['actors'] if a['name'] == gpu)
    assert len(actor['actualAdapterRaw']) == 5 and all(adapter['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actor['actualAdapterRaw'])
    assert actor['selectedEnvironment']['R16_PRIVATE_SOURCE_BITS'] == str(bits) and actor['selectedEnvironment']['R16_PRIVATE_TARGET_BITS'] == str(target_bits)
    assert actor['selectedEnvironment']['R16_PRIVATE_COST'] == '0' and report['sourceToOutputCpuReadbacks'] == report['sourceToOutputCpuUploads'] == 0
    neutral_file = folder / 'neutral-srgb-decoded.raw'; bind(neutral_file); assert neutral_file.read_bytes() == decode(encoded, bits)
    neutral.append(dict(gpu=gpu, variant=variant, encodedByteLevels=256, rgbaScalarFields=1024, decodedBytes=2048 if bits == 16 else 4096, exactIndependentConversion=True))
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8').splitlines()
    decodes = [json.loads(s.split(' ', 1)[1]) for s in stderr if s.startswith('private-color-texture-decode ')]
    uploads = [json.loads(s.split(' ', 1)[1]) for s in stderr if s.startswith('private-glb-source-upload ')]
    charges = [json.loads(s.split(' ', 1)[1]) for s in stderr if s.startswith('private-glb-owned-charge ')]
    assert len(decodes) == 6 and len(uploads) == len(charges) == 5
    for i, d in enumerate(decodes):
        data = encoded if i == 0 else palette; expected = decode(data, bits)
        assert d == dict(sourceBytes=len(data), linearBytes=len(expected), sourceSha256=hashlib.sha256(data).hexdigest(), linearSha256=hashlib.sha256(expected).hexdigest(), sourceStride=4, outputStride=8 if bits == 16 else 16)
    for u in uploads:
        assert u == dict(cpuDecode=True, srgb=True, sourceFormat='Rgba16Float' if bits == 16 else 'Rgba32Float', level=0, width=4, height=1, sourceStride=8 if bits == 16 else 16, uploadedBytes=32 if bits == 16 else 64)
    assert all(c['geometryShared'] is False and c['limitBytes'] == 402653184 for c in charges)
    upload_proof.append(dict(gpu=gpu, variant=variant, actualGlbColorUploads=5, decodedNeutralPlusSceneTextures=6, sourceStride=8 if bits == 16 else 16, unchangedLimitBytes=402653184))
    assert [r['name'] for r in report['frames']] == names
    hardware_report = read(hardware / (gpu + '-hardware-srgb8/stdout.txt'))
    for row in report['frames']:
        name = row['name']; data = png(folder / (name + '.png')); ref = png(oracle / (name + '.png'))
        assert row['sampleCount'] == 4 and row['terminalTransferSamples'] == 1 and row['outputFormat'] == 'Bgra8Unorm'
        assert row['sourceAttachmentFormat'] == ('Rgba16Float' if target_bits == 16 else 'Rgba32Float')
        target = row['work']['colorTargets']; assert target['sourceFormat'] == row['sourceAttachmentFormat'] and target['targetGenerations'] == target['pipelineCreations'] == target['bindGroupCreations'] == target['explicitTransferPasses'] == 1
        pixels = 640 * 480; total = row['work']['msaaColorBytes'] + target['linearTargetBytes'] + target['outputTargetBytes']
        assert total == pixels * (44 if target_bits == 16 else 84)
        hardware_work = next(r for r in hardware_report['frames'] if r['name'] == name)
        # Older capture lacks an owned helper report; use its actual native GLB owned charge for source-format delta.
        old_charges = [json.loads(s.split(' ', 1)[1]) for s in (hardware / (gpu + '-hardware-srgb8/stderr.txt')).read_text(encoding='utf8').splitlines() if s.startswith('private-glb-owned-charge ')]
        assert charges[names.index(name)]['ownedBytes'] == old_charges[names.index(name)]['ownedBytes'] + (16 if bits == 16 else 48)
        if variant == 'source32-target32':
            assert data == png(control / ('capture-' + gpu + '-integrated') / (name + '.png')); exact.append(dict(gpu=gpu, name=name, exact=True))
        delta = [abs(a - b) for a, b in zip(data, ref)]; mean = sum(delta) / len(delta); fraction = sum(d > 2 for d in delta) / len(delta)
        measurements.append(dict(gpu=gpu, variant=variant, name=name, sourceBits=bits, targetBits=target_bits, meanAbsoluteChannelError=mean,
            fractionOverTwo=fraction, originalMeanLimit=.1, originalFractionLimit=.005, originalNumericPredicatePassed=mean <= .1 and fraction <= .005,
            sourceColorAllocationMultiplier=2 if bits == 16 else 4, colorTargetPayloadMultiplier=2.2 if target_bits == 16 else 4.2,
            colorTargetPayloadBytes=total, originalNativeCaseExecuted=False))
        images[gpu, variant, name] = data
assert len(measurements) == 40 and len(exact) == 10 and len(neutral) == len(upload_proof) == 8
summaries = []
for variant in variants:
    rows = [r for r in measurements if r['variant'] == variant]
    summaries.append(dict(variant=variant, originalNumericPredicatePassCount=sum(r['originalNumericPredicatePassed'] for r in rows), numericPredicateTotal=10,
        failures=[dict(gpu=r['gpu'], name=r['name'], mean=r['meanAbsoluteChannelError'], fractionOverTwo=r['fractionOverTwo']) for r in rows if not r['originalNumericPredicatePassed']]))
eligible = [r['variant'] for r in summaries if r['originalNumericPredicatePassCount'] == 10]
preferred = next((v for v in ['source16-target16', 'source16-target32', 'source32-target16'] if v in eligible), None)
result = dict(identity='r16-private-color-compact-audit/1', status='PASS_PRIVATE_COMPACT_FORMAT_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-and-structured-private-edits', 'eight-terminal-owned-hardware-actors', 'eight-independent-256-level-color-conversions',
        'forty-native-scene-source-upload-and-byte-charges', 'ten-exact-previous-float32-integrated-controls', 'forty-original-image-numeric-predicates-measured']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], measurements=measurements, variantSummaries=summaries,
    exactControls=exact, neutralDecodeChecks=neutral, sourceUploadProof=upload_proof, eligibleNumericVariants=eligible, preferredLowerMemoryVariant=preferred,
    capturedFrames=40, diagnosticGpuContexts=40, actualGlbColorUploads=40, neutralDecodeScalarFields=8192,
    integratedRendererOutput=True, sourceToOutputCpuReadbacks=0, sourceToOutputCpuUploads=0, productSourceChanged=False, productCorrectionAdopted=False,
    originalNativeTestExecutions=0, originalOraclesTolerancesAndBudgetsChanged=False, defaultOriginalMorphOutcome='FAIL',
    originalNativeFullCase='NOT_RUN_ON_PRODUCT', compactFormatCost='NOT_RUN', publicProjectSdkAdmission=False,
    actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    scope='Current private renderer format matrix;CPUstandard source decode uses previously bound half2.7.1 only forFloat16 packing. Original shaders/scene/oracles/limits preserved. '
        'Per-stage mixed formats measured separately. Independent complete byte-level conversion checks,actual GLBupload charges,and previousFloat32 integrated exact controls. '
        'Image numerical predicates are measurements,not original native full case execution,product adoption,cost/presented-frame qualification or StudioRSS root cause.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], summaries=summaries, preferredLowerMemoryVariant=preferred, frames=40, originalNativeTestExecutions=0)))
