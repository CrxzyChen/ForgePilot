"""Bind the current audited source/build for fresh common/full arms, not historical timing reuse."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-capture-cost-pair-v3'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
cache = {}


def sha(p):
    p = Path(p).resolve()
    if p not in cache:
        with p.open('rb') as stream:
            cache[p] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[p]


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


def checked(r):
    assert ref(r['path']) == r, r['path']
    return read(r['path'])


prior_path = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost/current-authoring-revision-njp6019e/revision.json'
prior = read(prior_path)
historical = checked(prior['historicalFullCollection'])
assert historical['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert historical['coverage']['cells'] == 9
assert historical['coverage']['forward'] == historical['coverage']['verifiedUndos'] == 7776
assert historical['coverage']['requiredSkips'] == 0
old_matrix = checked(historical['matrix'])
assert old_matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW' and not old_matrix['changedInputs']
for key in ['profile', 'contract', 'verifier', 'sourceOracle']:
    assert ref(historical[key]['path']) == historical[key]

audit_path = ROOT / 'artifacts/engine-functional/r17-workbench-long-session-refresh/audit-8eGjfS/audit.json'
audit = read(audit_path)
assert audit['status'] == 'SCOPED_REFRESH_AND_HISTORY_LONG_SESSION_VERIFIED'
long = checked(audit['verification'])
assert long['status'] == 'SCOPED_LONG_SESSION_DIAGNOSTIC_VERIFIED'
assert long['coverage'] == {'cells': 1, 'forward': 864, 'verifiedUndos': 864, 'actions': 6048, 'requiredSkips': 0}
assert long['sourceRestored'] and long['normalClose']
assert long['incremental']['fullReads'] == 0 and long['snapshotWork']['actualProjections'] == 864
current_matrix = checked(long['matrix'])
assert not current_matrix['changedInputs']
for p, h in current_matrix['bindings'].items():
    assert sha(p) == h, p
repair = checked(audit['repairs'][1])
assert repair['status'] == 'SCOPED_HISTORY_SINGLE_SNAPSHOT_IMPLEMENTATION_VERIFIED'
for p, h in repair['production'].items():
    assert sha(p) == h, p
evidence = [ref(audit_path), audit['verification'], long['matrix'], long['verifier'], long['snapshotVerifier'],
            *audit['repairs'], repair['work'], repair['journey'], *repair['checks'].values(),
            repair['semantics'], repair['incrementalRegression'], repair['observerControls']]
for r in evidence:
    assert ref(r['path']) == r

prepared_path = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost/prepared-bHFwHw/prepared.json'
prepared = read(prepared_path)
assert prepared['status'] == 'PREPARED_NOT_MEASURED'
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
assert read(prepared_path.parent / 'build-result.json')['exitCode'] == 0
for group in ['sources', 'copied', 'hashes']:
    for p, h in prepared[group].items():
        assert sha(p) == h, p

BASE.mkdir(exist_ok=True, parents=True)
out = Path(tempfile.mkdtemp(prefix='revision-', dir=BASE))
differences = []
for p, old in old_matrix['bindings'].items():
    current = sha(p)
    if current == old:
        continue
    # Every admitted historical delta is a real current production source, covered
    # by both the current repair audit and the independently verified long replay.
    assert p in prepared['sources'] and prepared['sources'][p] == current, p
    assert repair['production'].get(p) == current and current_matrix['bindings'].get(p) == current, p
    target = out / 'sources' / Path(p).resolve().relative_to(ROOT)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(Path(p).read_bytes())
    differences.append({'path': str(Path(p).resolve()), 'beforeSha256': old, 'afterSha256': current, 'afterSnapshot': ref(target)})
assert len(differences) == 20
new_sources = {p: h for p, h in prepared['sources'].items() if p not in old_matrix['bindings']}
for p, h in new_sources.items():
    assert current_matrix['bindings'].get(p) == h, p
parity = {}
for name in ['sdk', 'schemas', 'templates']:
    def manifest(root):
        return {p.relative_to(root).as_posix(): sha(p) for p in root.rglob('*') if p.is_file()}
    current = manifest(ROOT / name)
    assert current == manifest(Path(prepared['applicationRoot']) / name)
    parity[name] = len(current)
report = {'identity': 'r17-authoring-product-revision/3', 'status': 'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED',
          'historicalFullCollection': prior['historicalFullCollection'], 'historicalRevision': ref(prior_path),
          'prepared': ref(prepared_path), 'currentLongAudit': ref(audit_path), 'currentLongMatrix': long['matrix'],
          'currentProductionAudit': audit['repairs'][1], 'evidence': evidence, 'sourceChanges': differences,
          'addedSources': new_sources, 'resourceParity': parity, 'checker': ref(__file__),
          'historicalAboveReferenceP95': len(historical['aboveReferenceP95']),
          'qualification': 'NOT_RUN', 'formalAdmission': False,
          'limits': 'Twenty explicitly enumerated historical source deltas include prior compute/phase and diff-lifetime work plus incremental refresh and final history snapshot. Current prepared sources/build and current audited long replay are bound in full. This is provenance admission, not attribution of every delta to the two latest repairs. No historical cell is a current arm; preserve all old failures. Fresh six-cell pilot precedes unchanged eighteen-cell pairing.'}
(out / 'revision.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'revision': ref(out / 'revision.json'), 'changes': len(differences), 'addedSources': len(new_sources), 'resourceParity': parity}))
