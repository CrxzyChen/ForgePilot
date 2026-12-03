"""Classify strict historical image differences; never admit the baseline-free test."""
import hashlib
import json
from pathlib import Path
import struct
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
policy = json.loads(config.read_text(encoding='utf8'))
hashes = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    assert path not in hashes or hashes[path] == expected
    hashes[path] = expected


def bits(value):
    if isinstance(value, dict):
        return {k: bits(v) for k, v in value.items()}
    if isinstance(value, list):
        return [bits(v) for v in value]
    assert type(value) in (int, float)
    return struct.unpack('<I', struct.pack('<f', value))[0]


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt = read(policy['receipt'])
out = Path(policy['receipt']).parent
contract = read(out / 'contract.json')
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
bind(policy['receipt'], digest(policy['receipt']))
assert len(receipt['cases']) == 1 and not receipt['changedInputs'] and not receipt['failures'] and not receipt['skips']
case = receipt['cases'][0]
assert case['id'] == contract['cases'][0]['id'] and case['status'] == case['nativeHarnessStatus'] == 'PASS'
assert case['exitCode'] == 0 and case['timedOut'] is False and case['hardwareAdapterAccepted'] is True
assert len(case['actualAdapterRaw']) == 3
assert 'AIGAME_NODE_RESIDENCY_BASELINE' not in case['selectedEnvironment']
assert contract['removedEnvironment'] == ['AIGAME_NODE_RESIDENCY_BASELINE']
assert contract['qualification'] == 'DIAGNOSTIC_ONLY_BASELINE_BRANCH_NOT_EXECUTED'
assert receipt['formalAdmission'] is False and receipt['qualification'] == 'NOT_RUN'
assert case['command'] == [contract['testExecutable'], '--exact', case['id'], '--ignored', '--nocapture', '--test-threads=1']
assert read(out / 'case-0-started.json') == dict(id=case['id'], pid=case['pid'], command=case['command'])
assert read(out / 'case-0.json') == case
strict = read(contract['preservedStrictReceipt'])['cases'][2]
assert strict['status'] == strict['nativeHarnessStatus'] == 'FAIL' and strict['exitCode'] == 101
old, new = read(Path(contract['baseline']) / 'node.json'), read(out / 'case-0/native/node.json')
assert len(old) == len(new) == 3
rows = []
for index, (before, after) in enumerate(zip(old, new)):
    first, second = out / f'case-0/native/case-{index}.png', Path(contract['baseline']) / f'case-{index}.png'
    with Image.open(first) as a, Image.open(second) as b:
        a, b = a.convert('RGBA'), b.convert('RGBA')
        assert a.size == b.size == (1280, 720)
        differences, channels, max_delta, bounds = 0, [0] * 4, 0, None
        for position, (x, y) in enumerate(zip(a.get_flattened_data(), b.get_flattened_data())):
            if x == y:
                continue
            differences += 1
            px, py = position % 1280, position // 1280
            bounds = [px, py, px, py] if bounds is None else [min(bounds[0], px), min(bounds[1], py), max(bounds[2], px), max(bounds[3], py)]
            for channel, (xx, yy) in enumerate(zip(x, y)):
                channels[channel] += int(xx != yy)
                max_delta = max(max_delta, abs(xx - yy))
    assert after['case'] == index and after['work'] == dict(sourceParses=1, modelDecodes=1, gpuUploads=1)
    assert after['releasePayload'] == 0
    row = dict(case=index, currentImage=str(first), originalImage=str(second), size=[1280, 720],
               differingRgbaPixels=differences, differingChannelCounts=channels, maximumAbsoluteChannelDelta=max_delta,
               differenceBounds=bounds, originalCenterF32BitsEqual=bits(before['centers']) == bits(after['centers']),
               coldWork=after['work'], releasePayload=after['releasePayload'],
               strictOriginalPixelComparison='PASS' if differences == 0 else 'FAIL')
    if index == 0:
        prior = Path(strict['artifactDirectory']) / 'native/case-0.png'
        with Image.open(prior) as p, Image.open(first) as q:
            assert p.convert('RGBA').tobytes() == q.convert('RGBA').tobytes()
        row['sameCurrentColdPixelsAsPreservedStrictFailure'] = True
    rows.append(row)
    bind(first, digest(first))
    bind(second, digest(second))
assert rows[0]['strictOriginalPixelComparison'] == 'FAIL'
assert not (out / 'case-0/native/rejected-0.png').exists()
for path, expected in hashes.items():
    assert digest(path) == expected, path
result = dict(identity=policy['identity'], status='DIAGNOSTIC_CLASSIFICATION_ONLY_STRICT_NATIVE_FAILURE_REMAINS',
    receipt=policy['receipt'], strictOriginalFailure=contract['preservedStrictReceipt'], observations=rows,
    nativeHarnessStatus='PASS_WITH_BASELINE_BRANCH_NOT_EXECUTED',
    executedCaseStatus='DIAGNOSTIC_ONLY_NOT_ORIGINAL_CASE_ACCEPTANCE',
    selectedOriginalIgnoredIdentityQualification='FAIL_PRESERVED_STRICT_RUN',
    warmValidationSharingFrameCacheAndInvalidationAssertions='NOT_EXECUTED_IN_THIS_DIAGNOSTIC',
    actualAdapterRaw=case['actualAdapterRaw'], rootCause='UNRESOLVED',
    historicalSourceAndDependencyChanges='MULTIPLE_CHANGES_NO_SINGLE_CAUSE_ADMITTED',
    hashes=hashes, changedInputs=[], failures=[], skips=[], formalAdmission=False, qualification='NOT_RUN',
    criteriaChange=False, oracleChange=False, addedPixelTolerance=False, historicalProjectSdkAdmission=False)
with Path(policy['output']).open('x', encoding='utf8') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
print(json.dumps(dict(status=result['status'], observations=rows, rootCause=result['rootCause'])))
