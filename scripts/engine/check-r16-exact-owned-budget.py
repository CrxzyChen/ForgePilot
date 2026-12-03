"""Audit the versioned setup correction without changing historical failures."""
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    p = Path(p).resolve()
    return dict(path=str(p), sha256=sha(p))


def verify_native(text, code, name, adapters):
    assert code == 0
    assert text.count('running 1 test') == text.count('test ' + name + ' ... ') == 1
    assert re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text)
    assert adapters and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)', a) for a in adapters)


def reject(name, fn):
    try:
        fn()
    except AssertionError:
        return dict(id=name, status='PASS_REJECTED')
    raise AssertionError('Corrupt evidence accepted: ' + name)


spec, result = read(OUT / 'contract.json'), read(OUT / 'result.json')
assert result['status'] == 'PASS_SCOPED_EXACT_OWNED_BUDGET'
assert result['changedInputs'] == result['skips'] == []
for p, h in {**result['hashes'], **result['artifactHashes']}.items():
    assert sha(p) == h, p
before = Path(spec['before']['path']).read_text()
source = Path(spec['source']).read_text()
assert sha(spec['before']['path']) == spec['before']['sha256']
assert before.count(spec['edit']['before']) == 1
assert source == before.replace(spec['edit']['before'], spec['edit']['after'])
proof = read(OUT / 'assertion-preservation.json')['proof']
selected = next(p for p in proof if 'animation_revision_closure_preserves_unaffected_resources' in p['originId'])
assert selected['assertions'] == 16 and selected['beforeHash'] == selected['afterHash'] and selected['status'] == 'PASS'
assert len(proof) == 677 and all(p['status'] == 'PASS' for p in proof)
main = (ROOT / 'crates/player/src/main.rs').read_text()
assert '#[cfg(test)]\nmod animation_revision_test;' in main
baseline = read(ROOT / spec['baseline'])
failed = next(c for c in baseline['cases'] if c['id'] == spec['test'])
assert failed['status'] == 'FAIL'
old_stderr = Path(failed['artifactDirectory']) / 'stderr.txt'
assert sha(old_stderr) == baseline['artifactHashes'][str(old_stderr)]
assert 'STATIC_RESOURCE_GPU_BUDGET_EXCEEDED' in old_stderr.read_text()
assert read(ROOT / spec['historicalProposal'])['ownerApproval'] is None
expected = [spec['test'], 'native_scene_resource_tests::native_scene_resource_commit_cancels_and_retains_across_100_switches']
assert [c['id'] for c in result['cases']] == expected
binding = read(OUT / 'test-build-binding.json')
assert binding['compilerProfile']['test'] and binding['compilerProfile']['opt_level'] == '3'
assert sha(binding['executable']) == binding['executableSha256']
controls = []
for case in result['cases']:
    assert case['status'] == 'PASS' and not case['timedOut']
    assert case['command'] == [binding['executable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
    folder = Path(case['folder'])
    text = (folder / 'stdout.txt').read_text()
    adapters = [s for s in (folder / 'stderr.txt').read_text().splitlines() if s.startswith('animation-profile-adapter ')]
    assert adapters == case['adapters']
    verify_native(text, case['exitCode'], case['id'], adapters)
    for name, mutated, code, devices in [
        ('zero-tests', text.replace('running 1 test', 'running 0 tests'), 0, adapters),
        ('wrong-identity', text.replace(case['id'], 'other::test'), 0, adapters),
        ('ignored', text.replace('0 ignored', '1 ignored'), 0, adapters),
        ('nonzero-exit', text, 101, adapters),
        ('no-device', text, 0, []),
        ('cpu-device', text, 0, ['device_type: Cpu']),
    ]:
        controls.append(reject(case['id'] + '/' + name, lambda: verify_native(mutated, code, case['id'], devices)))
closure = read(OUT / 'case-0/native/closure.json')
assert closure['result'] == 'PASS' and closure['performanceQualification'] == 'NOT_RUN'
assert [r['mode'] for r in closure['scenarios']] == ['ordinary', 'exact-fit']
pixels = []
for row in closure['scenarios']:
    for k, v in dict(coldUploads=4, revisionUploads=1, restoreUploads=1, warmAdditionalWork=0,
                     unaffectedAllocationsRetained=3, pixelDifference=0).items():
        assert type(row[k]) is int and row[k] == v
    assert row['residentPayloadBytes'] > 0 and row['budgetBytes'] > row['residentPayloadBytes']
    if row['mode'] == 'ordinary':
        assert row['budgetBytes'] == 384 * 1024 * 1024
    base = OUT / f"case-0/native/{row['mode']}-reference.png"
    with Image.open(base) as image:
        expected_pixels = image.convert('RGBA').tobytes()
        assert image.size == (1280, 720)
    for suffix in ['revised', 'warm-0', 'warm-1', 'restored']:
        path = OUT / f"case-0/native/{row['mode']}-{suffix}.png"
        with Image.open(path) as image:
            assert image.size == (1280, 720) and image.convert('RGBA').tobytes() == expected_pixels
        pixels.append(dict(reference=ref(base), candidate=ref(path), differingRgbaPixels=0))
    work = read(OUT / f"case-0/native/{row['mode']}-work.json")
    assert (work['sourceParses'], work['modelDecodes'], work['gpuUploads']) == (1, 5, 5)
    assert work['budget'] == row['budgetBytes'] and work['payload'] == row['residentPayloadBytes']
scopes = read(OUT / 'case-1/fixture/gpu-payload-scopes-result.json')
assert scopes['status'] == 'PASS'
for k, v in dict(staticAssetBytes=392, instanceBytes=296, ownedResourceBytes=688,
                 narrowBudgetRejected=392, exactOwnedBudgetAccepted=688, releasedStaticBytes=0, releasedOwnedBytes=0).items():
    assert type(scopes[k]) is int and scopes[k] == v
assert scopes['oneExtraByteRejected'] is True
scene = read(OUT / 'case-1/fixture/scene-resources-result.json')
assert scene['status'] == 'PASS' and scene['pid'] == result['cases'][1]['pid']
assert len(scene['cycles']) == 100
for i, row in enumerate(scene['cycles'], 1):
    assert row['cycle'] == i and row['uploads'] == i + 1 and row['bytes'] == 392
    assert row['scene'] == ('fixture:b' if i % 2 else 'fixture:a')
assert scene['work']['gpu_uploads'] == scene['work']['decoded_models'] == 101
assert scene['lane']['discarded'] == scene['lane']['cancelled'] == 1
with Image.open(OUT / 'case-1/fixture/final.png') as image:
    assert image.size == (256, 256)
    foreground = sum(g > 60 and g > r for r, g, b, a in image.convert('RGBA').getdata())
assert foreground == scene['foregroundPixels'] > 100
audit = dict(identity=spec['identity'], status='PASS_AMENDED_FIXTURE_AND_ORIGINAL_OWNERSHIP_CONTROL',
             result=ref(OUT / 'result.json'), auditor=ref(Path(__file__)), contract=ref(OUT / 'contract.json'),
             historicalFailure=ref(ROOT / spec['baseline']), originalAssertions=selected, preservedRustIdentities=677,
             executedIdentities=expected, scenarios=closure['scenarios'], unchangedDefaultBudgetBytes=384 * 1024 * 1024,
             completeOwnershipControl=scopes, sceneCycles=100, exactRgbaPairs=pixels, rejectedCorruptions=controls,
             productionBudgetChanged=False, sourceChangeScope='One cfg(test) fixture setup expression',
             qualification='NOT_RUN', formalAdmission=False)
target = OUT / 'audit-result.json'
assert not target.exists()
target.write_text(json.dumps(audit, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(audit=str(target), status=audit['status'], nativeTests=2, exactRgbaPairs=len(pixels), rejectedCorruptions=len(controls))))
