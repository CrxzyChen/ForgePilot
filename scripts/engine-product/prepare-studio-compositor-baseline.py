"""Freeze the measured reusable owner and exact pre-integration source."""
import hashlib
import json
from pathlib import Path
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract_path = ROOT / 'docs/development/contracts/N08-STUDIO-COMPOSITOR-CAPACITY.json'
contract = read(contract_path)
analysis_path = ROOT / contract['diagnostic']
analysis = read(analysis_path)
assert analysis['status'] == 'ANALYZED_DIAGNOSTIC'
hashes = dict(analysis['hashes'])
for path, expected in hashes.items():
    assert sha(path) == expected, path
rows = [r for r in analysis['samples'] if r['dpi'] == 2]
assert len(rows) == 3
for row in rows:
    assert row['tileAccounting']['mapped'] == row['tileAccounting']['count']
    assert row['tileAccounting']['unmapped'] == []
    assert row['tileAccounting']['bytes']['inUse'] == 56000512
    assert row['tileAccounting']['bytes']['size'] > 128 * 1048576
out = Path(tempfile.mkdtemp(prefix='studio-compositor-before-', dir=ROOT / 'artifacts/engine-product/N08'))
snapshots = {}
for relative in ['studio/electron/main.ts', 'studio/electron/renderer-memory-policy.ts']:
    source = ROOT / relative
    snapshot = out / source.name
    snapshot.write_bytes(source.read_bytes())
    snapshots[relative] = dict(snapshot=str(snapshot), sha256=sha(snapshot))
references = []
for url in contract['references']:
    output = out / url.rsplit('/', 1)[1]
    with urllib.request.urlopen(url, timeout=30) as response:
        output.write_bytes(response.read())
    references.append(dict(url=url, path=str(output), sha256=sha(output)))
for path in [Path(__file__), contract_path, analysis_path]:
    hashes[str(path)] = sha(path)
result = dict(identity='studio-compositor-capacity-baseline/1', status='FAIL_SELECTED_RESOURCE_CAPACITY',
    qualification='NOT_RUN', budgetMiB=128, inUseMiB=53.40625,
    observedDpi2=[dict(cycle=r['cycle'], tileAccounting=r['tileAccounting']) for r in rows],
    snapshots=snapshots, references=references, hashes=hashes,
    limitations=['The selected compositor capacity is newly frozen internal policy. It is distinct from and does not replace the adopted Studio whole-tree envelope.',
                 'This baseline locates a reusable owner above the selected capacity; it does not prove the entire original private-commit failure is caused by that owner.'])
path = out / 'result.json'
path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(path), status=result['status'], snapshots=snapshots)))
