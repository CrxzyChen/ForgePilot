"""Keep the allocator/alias checks while comparing phase-addressed dumps."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
original_path = ROOT/'scripts/engine-product/analyze-studio-gpu-allocations.py'
original = source = original_path.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='stable-shell-gpu-pairs-analysis-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change("assert attribution['selected'] == [6, 7, 8, 18, 19, 20, 36, 37, 38]", "assert attribution['selected'] == [dict(cycle=c, phase=p) for c in [6, 18, 36] for p in ['before-close', 'after-close']]")
change("assert [r['cycle'] for r in attribution['rows']] == attribution['selected']", "assert [dict(cycle=r['cycle'], phase=r['phase']) for r in attribution['rows']] == attribution['selected']")
change("str(row['cycle']) + '-trace.json'", "str(row['cycle']) + '-' + row['phase'] + '-trace.json'")
change("cycle['afterCloseTree']['processes']", "cycle['beforeCloseTree' if row['phase'] == 'before-close' else 'afterCloseTree']['processes']")
change("samples.append(dict(cycle=row['cycle'], dpi=", "samples.append(dict(cycle=row['cycle'], phase=row['phase'], dpi=")
change("comparisons = []\nfor dpi in [1, 1.5, 2]:\n    selected = [sample for sample in samples if sample['dpi'] == dpi]\n    assert len(selected) == 3", """for sample in samples:
    classified = {}
    # Only disjoint top-level mailbox nodes. Child labels describe the backing;
    # child byte sizes must not be added to their parents or to aliased tiles.
    for image in sample['gpuImages']:
        labels = tuple(sorted({node['strings']['debug label'] for node in sample['roles']['GPU']['allocators']
            if node['name'].startswith(image['name'] + '/') and 'debug label' in node['strings']}))
        key = (image['strings'].get('usage'), image['strings'].get('type'), labels)
        classified.setdefault(key, []).append(image)
    sample['gpuImageGroups'] = [dict(usage=k[0], backingType=k[1], childDebugLabels=list(k[2]),
        count=len(images), sizeBytes=sum(i['bytes']['size'] for i in images) if all('size' in i['bytes'] for i in images) else None,
        members=[i['name'] for i in images]) for k, images in classified.items()]
comparisons = []
assert all(s['dpi'] == 1.5 for s in samples)
comparison_groups = [(p, [s for s in samples if s['phase'] == p]) for p in ['before-close', 'after-close']] + [('retirement-' + str(c), [s for s in samples if s['cycle'] == c]) for c in [6, 18, 36]]
for label, selected in comparison_groups:
    assert len(selected) == (2 if label.startswith('retirement-') else 3)""")
change("comparisons.append(dict(dpi=dpi, role=role,", "comparisons.append(dict(dpi=1.5, phaseComparison=label, role=role,")
change("identity='studio-gpu-allocation-analysis/1'", "identity='stable-shell-gpu-pairs-analysis/1'")
change("'Native close samples precede diagnostic dumps; this is adjacent owner evidence, not an atomic allocator decomposition.'", "'Native before/after-close samples precede their phase dump; these are adjacent owner evidence, not atomic allocator decompositions. Paused does not mean all compositor activity is idle.'")
change("root / 'gpu-allocation-analysis.json'", "root / 'gpu-pairs-analysis.json'")
change("gpu=[dict(dpi=c['dpi'],", "gpu=[dict(phaseComparison=c['phaseComparison'], dpi=c['dpi'],")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'analyze.py'
entry.write_text(source, encoding='utf8', newline='\n')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='stable-shell-gpu-pairs-analysis-specialization/1', original=str(original_path), originalSha256=sha(original_path), generated=str(entry), generatedSha256=sha(entry), wrapperSha256=sha(__file__), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, capture_output=True, text=True, encoding='utf8')
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr, qualification='NOT_RUN'), indent=2), encoding='utf8')
print(run.stdout, end=''); print(run.stderr, end='', file=sys.stderr)
sys.exit(run.returncode)
