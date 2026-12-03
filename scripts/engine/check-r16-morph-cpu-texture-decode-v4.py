"""Audit private source changes, reproduced PNG baselines and complete float scene data."""
from array import array
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
policy = read(out / 'capture-contract.json'); receipt = read(out / 'result.json'); hashes = {}


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, h):
    p = str(Path(p).resolve()); assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h


for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json', digest(out / 'result.json'))
assert receipt['status'] == 'PASS_EIGHT_PRIVATE_DECODE_CAPTURE_ACTORS_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions'] == 0 and receipt['productSourceChanged'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
assert len(receipt['actors']) == 8 and policy['currentProductSourceInputCount'] == 1682
change = read(out / 'private-source-change.json'); before = Path(change['beforeSnapshot']).read_bytes().decode('utf8'); expected = before
assert digest(change['originalMain']) == change['originalMainSha256'] == digest(change['beforeSnapshot'])
assert len(change['edits']) == 11
for edit in change['edits']:
    assert expected.count(edit['before']) == 1; expected = expected.replace(edit['before'], edit['after'])
expected += change['appendedEntrypoint']
assert expected.encode('utf8') == Path(change['diagnosticMain']).read_bytes() and digest(change['diagnosticMain']) == change['diagnosticMainSha256']
for item in policy['copiedCurrentSource']:
    assert digest(item['source']) == item['sha256'] and digest(item['copy']) == item['copySha256']
    assert item['copy'] in [change['diagnosticMain'],read(policy['privateGlbSourceChange'])['diagnosticSource']] or item['sha256'] == item['copySha256']
assert policy['productSourceChanged'] is False and policy['compilerProfile'] == dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0)
binding = read(policy['currentProductTestBinding']); assert len(binding['sourceHashes']) == 1682
for p, h in binding['sourceHashes'].items(): assert policy['inputs'][p] == h and digest(p) == h
fixture = read(policy['fixture']); original = read(policy['originalMorphFixture']); base = original['snapshot']
names = ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
assert [f['name'] for f in fixture['frames']] == names
assert fixture['frames'][0]['snapshot'] == base
expected = copy.deepcopy(base); expected['tick'] = original['peakTick']; assert fixture['frames'][1]['snapshot'] == expected
morph = read(Path(fixture['root']) / base['payload']['drawables'][0]['morph']['morphPath'])
for frame, target in zip(fixture['frames'][2:], morph['targets']):
    expected = copy.deepcopy(base); expected['payload']['drawables'][0]['morph']['weights'] = {target['id']: 1}
    assert frame['snapshot'] == expected and frame['name'] == 'expression-' + target['name'].replace(' ', '-').lower()
assert len(policy['neutralResourceCopies']) == 12
for item in policy['neutralResourceCopies']: bind(item['source'], item['sha256']); bind(item['copy'], item['sha256'])
for actor in receipt['actors']:
    folder = out / (actor['gpu'] + '-' + actor['decode'] + '-' + actor['mode']); expected_gpu = next(a for a in policy['actors'] if a['name'] == actor['gpu'])
    assert actor == read(folder / 'outcome.json') and actor['status'] == 'PASS' and actor['exitCode'] == 0 and not actor['timedOut']
    assert type(actor['pid']) is int and actor['pid'] > 0 and actor['originalTestExecutions'] == 0
    assert read(folder / 'started.json') == dict(pid=actor['pid'], command=actor['command'])
    assert actor['command'] == [policy['executable'], policy['fixture'], str(folder)]
    assert actor['selectedEnvironment'] == {**expected_gpu['environment'], 'R16_PRIVATE_FLOAT32': '1' if actor['mode'] == 'float32' else '0', 'R16_PRIVATE_TEXTURE_DECODE': actor['decode'], 'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder), 'TMP': str(folder)}
    actual = [s for s in (folder / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
    assert actor['actualAdapterRaw'] == actual and len(actual) == 5 and all(expected_gpu['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actual)
    assert actor['actualReport'] == read(folder / 'stdout.txt')
    assert [f['name'] for f in actor['actualReport']['frames']] == names
    assert all(f['width'] == 640 and f['height'] == 480 and f['sampleCount'] == 4 for f in actor['actualReport']['frames'])
assert [a['gpu'] + '/' + a['decode'] + '/' + a['mode'] for a in receipt['actors']] == [g + '/' + d + '/' + m for g in ['nvidia', 'iris'] for d in ['hardware', 'cpu-float32'] for m in ['srgb8', 'float32']]
assert policy['sourceTextureDecodeModes'] == ['hardware', 'cpu-float32']
assert policy['sourceByteTextureStride'] == 4 and policy['alternativeColorSourceStride'] == 16 and policy['sourceFormatCostQualified'] is False
assert [e['id'] for e in change['edits']][-4:] == ['private-once-per-resource-standard-color-decode-and-actual-admission-bytes',
    'private-float-color-source-texture', 'private-complete-color-source-row-upload', 'private-source-format-actual-residency-byte-accounting']
assert 'FLOAT32_FILTERABLE' in change['edits'][1]['after']
gpu_change=read(policy['privateGlbSourceChange']); bind(policy['privateGlbSourceChange'],digest(policy['privateGlbSourceChange']))
assert len(gpu_change['edits'])==6 and digest(gpu_change['originalSource'])==gpu_change['originalSourceSha256']==digest(gpu_change['beforeSnapshot'])
gpu_expected=Path(gpu_change['beforeSnapshot']).read_bytes().decode('utf8')
for edit in gpu_change['edits']:
    assert gpu_expected.count(edit['before'])==1;gpu_expected=gpu_expected.replace(edit['before'],edit['after'])
assert gpu_expected.encode('utf8')==Path(gpu_change['diagnosticSource']).read_bytes()
bind(gpu_change['diagnosticSource'],gpu_change['diagnosticSourceSha256'])
palette=ROOT/'artifacts/engine-functional/r16-morph-float-scene/prepared-nuxnsd_4/resources/assets/images/114869318299aec2f1da7cfaad3222e2fd2f0abf23bbd18d86670ba72f33c9d0.png'
bind(palette,digest(palette));im=Image.open(palette).convert('RGBA');assert im.size==(4,1);encoded=im.tobytes()
import struct
linear=b''.join(struct.pack('<f',v/255 if i%4==3 else v/255/12.92 if v/255<=0.04045 else ((v/255+0.055)/1.055)**2.4) for i,v in enumerate(encoded))
assert len(encoded)==16 and len(linear)==64
source_upload_proofs=[]; charges={}
for actor in receipt['actors']:
    folder=out/(actor['gpu']+'-'+actor['decode']+'-'+actor['mode']);lines=(folder/'stderr.txt').read_text(encoding='utf8').splitlines()
    decode_rows=[json.loads(l.split(' ',1)[1]) for l in lines if l.startswith('private-color-texture-decode ')]
    uploads=[json.loads(l.split(' ',1)[1]) for l in lines if l.startswith('private-glb-source-upload ')]
    owned=[json.loads(l.split(' ',1)[1]) for l in lines if l.startswith('private-glb-owned-charge ')]
    cpu=actor['decode']=='cpu-float32'
    assert len(uploads)==len(owned)==5 and len(decode_rows)==(5 if cpu else 0)
    expected_upload=dict(cpuDecode=cpu,srgb=True,sourceFormat='Rgba32Float' if cpu else 'Rgba8UnormSrgb',level=0,width=4,height=1,sourceStride=16 if cpu else 4,uploadedBytes=64 if cpu else 16)
    assert uploads==[expected_upload]*5
    if cpu:
        expected_decode=dict(sourceBytes=16,linearBytes=64,sourceSha256=hashlib.sha256(encoded).hexdigest(),linearSha256=hashlib.sha256(linear).hexdigest(),sourceStride=4,outputStride=16)
        assert decode_rows==[expected_decode]*5
    assert all(r['geometryShared'] is False and r['ownedBytes']<=r['limitBytes'] for r in owned)
    charges[actor['gpu'],actor['decode'],actor['mode']]=owned
    source_upload_proofs.append(dict(gpu=actor['gpu'],decode=actor['decode'],mode=actor['mode'],sourceUploads=uploads,cpuDecodes=decode_rows,ownedAdmissionCharges=owned))
for gpu in ['nvidia','iris']:
    for mode in ['srgb8','float32']:
        a,b=charges[gpu,'hardware',mode],charges[gpu,'cpu-float32',mode]
        assert all(y['ownedBytes']==x['ownedBytes']+48 and y['limitBytes']==x['limitBytes'] for x,y in zip(a,b))
prior = ROOT / 'artifacts/engine-functional/r16-morph-float-scene/prepared-nuxnsd_4'
prior_audit = read(prior / 'audit-result.json'); assert prior_audit['status'] == 'PASS_PRIVATE_FLOAT_SCENE_MEASUREMENT_AUDIT_ONLY'
bind(prior / 'audit-result.json', digest(prior / 'audit-result.json'))
references = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation/prepared-e_7yb8f2'
control_pairs = []; image_errors = []; float_comparisons = []; fields = 0
for name in names:
    values = {}; raws = {}; images = {}
    reference_path = references / (name + '.png'); bind(reference_path, digest(reference_path))
    reference = Image.open(reference_path).convert('RGBA'); assert reference.size == (640, 480)
    ref = reference.tobytes()
    for gpu in ['nvidia', 'iris']:
        for decode in ['hardware', 'cpu-float32']:
            raw_path = out / (gpu + '-' + decode + '-float32') / (name + '.rgba32float.raw'); raw = raw_path.read_bytes()
            assert len(raw) == 4915200
            values[gpu, decode] = array('f'); values[gpu, decode].frombytes(raw)
            assert len(values[gpu, decode]) == 1228800 and all(math.isfinite(v) for v in values[gpu, decode]); fields += 1228800
            raws[gpu, decode] = raw
            p = out / (gpu + '-' + decode + '-srgb8') / (name + '.png'); im = Image.open(p).convert('RGBA'); assert im.size == (640, 480)
            data = im.tobytes(); images[gpu, decode] = data
            delta = [abs(a - b) for a, b in zip(data, ref)]; mean = sum(delta) / len(delta); fraction = sum(d > 2 for d in delta) / len(delta)
            image_errors.append(dict(name=name, gpu=gpu, decode=decode, reference=str(reference_path), image=str(p),
                meanAbsoluteChannelError=mean, fractionOverTwo=fraction, originalMeanLimit=0.1, originalFractionLimit=0.005,
                originalImageNumericPredicatePassed=mean <= 0.1 and fraction <= 0.005, originalNativeCaseExecuted=False))
        old = prior / (gpu + '-float32') / (name + '.rgba32float.raw'); bind(old, digest(old))
        assert old.read_bytes() == raws[gpu, 'hardware']; control_pairs.append(dict(gpu=gpu, name=name, mode='float32', fullOutputEqual=True))
        old = prior / (gpu + '-srgb8') / (name + '.png'); bind(old, digest(old))
        assert Image.open(old).convert('RGBA').tobytes() == images[gpu, 'hardware']; control_pairs.append(dict(gpu=gpu, name=name, mode='srgb8', fullOutputEqual=True))
    for decode in ['hardware', 'cpu-float32']:
        a, b = values['nvidia', decode], values['iris', decode]; ra, rb = raws['nvidia', decode], raws['iris', decode]
        image_a, image_b = images['nvidia', decode], images['iris', decode]
        float_comparisons.append(dict(name=name, decode=decode,
            floatBitDifferentPixels=sum(ra[i:i + 16] != rb[i:i + 16] for i in range(0, len(ra), 16)),
            maximumFloatAbsoluteDifference=max(abs(x - y) for x, y in zip(a, b)),
            meanFloatAbsoluteDifference=sum(abs(x - y) for x, y in zip(a, b)) / len(a),
            imageDifferentPixels=sum(image_a[i:i + 4] != image_b[i:i + 4] for i in range(0, len(image_a), 4)),
            mean8BitAbsoluteChannelDifference=sum(abs(x - y) for x, y in zip(image_a, image_b)) / len(image_a)))
assert len(control_pairs) == 20 and len(image_errors) == 20 and fields == 24576000
nv_hardware_smile = next(r for r in image_errors if r['name'] == 'expression-smile' and r['gpu'] == 'nvidia' and r['decode'] == 'hardware')
assert nv_hardware_smile['meanAbsoluteChannelError'] == 0.1057080078125 and nv_hardware_smile['originalImageNumericPredicatePassed'] is False
result = dict(identity='r16-private-cpu-texture-decode-audit/1', status='PASS_PRIVATE_CPU_DECODE_ALTERNATIVE_MEASUREMENT_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['current-source-and-bounded-private-instrumentation', 'original-neutral-scene-and-three-expressions',
        'eight-terminal-owned-gpu-format-actors', 'twenty-exact-hardware-mode-controls',
        'twenty-complete-four-sample-finite-float-readbacks', 'unchanged-original-image-numeric-predicates-measured', 'independent-source-decode-comparisons']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], privateSourceChange=change,
    originalSceneResourcesCopied=12, originalNativeTestExecutions=0, frameCount=40, floatFrames=20, fullFloatFields=fields,
    actualLoggedGpuContexts=40, hardwareModeControlPairs=control_pairs, imageNumericMeasurements=image_errors, crossAdapterMeasurements=float_comparisons,
    sourceUploadExecutionProof=source_upload_proofs, actualModifiedGlbColorUploads=20, colorDecodeAppliedToOriginalMesh=True, privateGlbSourceChange=gpu_change, sourceTextureByteStride=4, alternativeColorSourceByteStride=16, colorSourceAllocationMultiplier=4,
    privateSourceAdmissionAndResidencyChargeUsesActualFormatBytes=True, sourceFormatCostQualified=False,
    sourceAdmissionChanged=False, productSourceChanged=False, productCorrectionAdopted=False, originalOraclesTolerancesAndBudgetsChanged=False,
    defaultOriginalMorphOutcome='FAIL', defaultOriginalNodeOutcome='FAIL', exactFitBudgetOutcome='FAIL',
    historicalWebglAdapterProvenance='UNKNOWN', StudioMemoryLeakRootCause='UNRESOLVED', actualPresentedFrames='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
    scope='Generic private once-per-admitted-color-resource CPUstandard sRGBdecode toFloat32 source;linear data textures unchanged. '
        'Actual16Bcolor texel admission/cache residency charged without budget change. Hardware controls retain original shaders,bytes and pipeline and reproduce20prior captures. '
        'Same original referencePNG numeric mean/fraction predicates measured independently;not original Rustcase execution or promotion. '
        'Float32 sources require extra filter feature and4times color source allocation;resource/performance/host coverage unqualified. No product correction adopted or StudioRSS cause inferred.')
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], frames=40, controlPairs=20, imageNumericMeasurements=image_errors, crossAdapterMeasurements=float_comparisons)))
