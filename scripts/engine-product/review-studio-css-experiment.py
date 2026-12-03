"""Review full-window CSS experiment PNGs offline without relaxing transport."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path, folder, contract_path = [Path(p).resolve() for p in sys.argv[1:4]]
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
details = gate['cases'][0]['details']
assert details['cycles'] == 3 and details['frames'] == 360
assert details['staticPixelPairs'] == 6 and details['originalAssertions'] == 40
hashes = {**gate['hashes'], **gate['artifactHashes']}
for p, expected in hashes.items():
    assert sha(p) == expected, p
comparisons = []
for cycle in range(3):
    before_path, after_path = [folder/f'summary-{cycle}-{phase}.png' for phase in ['on', 'off']]
    geometry_path = folder/f'summary-{cycle}-geometry.json'
    geometry = read(geometry_path)
    with Image.open(before_path) as before, Image.open(after_path) as after:
        a, b = before.convert('RGBA'), after.convert('RGBA')
        assert a.size == b.size
        difference = ImageChops.difference(a, b)
        changed_pixels = sum(value != 0 for value in memoryview(difference.tobytes()).cast('I'))
        comparisons.append(dict(cycle=cycle, dpi=geometry['dpi'], size=list(a.size),
            geometryEqual=geometry['before'] == geometry['after'], rgbaEqual=a.tobytes() == b.tobytes(),
            changedPixels=changed_pixels, rgbDifferenceBounds=difference.convert('RGB').getbbox(),
            alphaDifferenceBounds=difference.getchannel('A').getbbox()))
    for p in [before_path, after_path, geometry_path]:
        hashes[str(p)] = sha(p)
for p in [gate_path, contract_path, Path(__file__).resolve()]:
    hashes[str(p)] = sha(p)
passed = all(c['geometryEqual'] and c['rgbaEqual'] for c in comparisons)
out = Path(tempfile.mkdtemp(prefix='studio-css-experiment-review-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-css-experiment-review/1',
    status='PIXEL_PARITY_PASS_TRACE_REVIEW_REQUIRED' if passed else 'REJECTED_PIXEL_PARITY',
    qualification='NOT_RUN', adoption='NOT_AUTHORIZED_BY_THIS_REVIEW', gate=str(gate_path), contract=str(contract_path),
    functionalCases=dict(passed=1, failed=0, skipped=0, cycles=3, frames=360, originalAssertions=40),
    comparisons=comparisons, hashes=hashes,
    limitations=['The functional gate does not establish visual parity or memory qualification.',
        'Exact full-window RGBA is required by the frozen experiment. Pixel failure alone rejects adoption; no reduced crop or tolerance may turn it green.',
        'A pixel pass would still require trace review, ordinary-entry integration and relevant numerical qualification.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], comparisons=comparisons)))
