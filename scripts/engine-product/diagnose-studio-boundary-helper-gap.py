"""Locate actual boundary-only owners; never relax or rerun qualification."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/engine'))
import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r16_process_lifecycle as lifecycle

spec = importlib.util.spec_from_file_location('original_work', ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py')
work = importlib.util.module_from_spec(spec)
spec.loader.exec_module(work)
reader = binding.Reader()
matrix_path = Path(sys.argv[1]).resolve()
matrix = reader.bind(policy.reference(matrix_path))
assert matrix['status'] == 'INCOMPLETE_OR_FAILED'
assert matrix['changedInputs'] == [] and matrix['environmentStable']
method = reader.bind(policy.reference(matrix_path.parent / 'method.json'))
context_hash = binding.digest(method['context'])
original_method = reader.bind(method['originalMethod'])
rows = []
for window in matrix['windows']:
    directory = Path(window['collected']['directory'])
    numeric = reader.bind(policy.reference(directory / 'numeric-result.json'))
    if numeric['status'] != 'INCOMPLETE_EVIDENCE':
        continue
    assert 'LIFECYCLE_OWNER_NOT_SAMPLED' in numeric['error']
    assert window['collected']['status'] == 'PASS_SAMPLED_WINDOW'
    run = reader.bind(policy.reference(directory / 'numeric-run.json'))
    cycles = reader.bind(run['cycles'])
    original = work.evaluate(cycles, original_method)
    assert original['observedResourceAndWorkChecks'] == 'PASS' and original['failures'] == []
    lifetime = lifecycle.load(run, cycles, reader, context_hash)
    missing = {}
    for cycle in cycles:
        tree = cycle['afterCloseTree']
        for owner in tree['processes']:
            key = lifecycle.key(owner)
            if key in lifetime['owners']:
                continue
            lifecycle.scm_ancestry(key, tree, lifetime['parent'])
            before = [e for e in lifetime['events'] if int(e['sample']['observation']['afterUnixNs']) <= int(tree['beforeUnixNs'])]
            after = [e for e in lifetime['events'] if int(e['sample']['observation']['beforeUnixNs']) >= int(tree['afterUnixNs'])]
            assert before and after
            neighbors = []
            for event in [before[-1], after[0]]:
                observed = event['sample']['observation']
                assert all(lifecycle.key(p) != key for p in observed['processes'])
                neighbors.append(dict(kind=event['kind'], beforeUnixNs=observed['beforeUnixNs'], afterUnixNs=observed['afterUnixNs'], absent=True))
            row = missing.setdefault(key, dict(owner=owner, boundaries=[], periodicObservations=0,
                ancestry='ORIGINAL_SCM_ANCESTRY_CHECK_PASSED', retirementAdmission='NOT_ESTABLISHED'))
            row['boundaries'].append(dict(cycle=cycle['cycle'], beforeUnixNs=tree['beforeUnixNs'], afterUnixNs=tree['afterUnixNs'],
                wholeTreeRssBytes=tree['rssBytes'], wholeTreePrivateBytes=tree['privateBytes'], neighboringPeriodicSnapshots=neighbors))
    assert missing
    rows.append(dict(repetition=window['collected']['repetition'], originalNumeric=numeric, originalWork=original,
        completeSamples=len(lifetime['events']), missingOwners=list(missing.values()),
        periodicPeaks=lifetime['sampledTreePeaks'], observedPeakIncludingBoundaries={
            key: max(lifetime['sampledTreePeaks'][key], max(c['afterCloseTree'][key] for c in cycles))
            for key in ['rssBytes', 'privateBytes']},
        interpretation='Actual boundary observations are retained, not synthetic periodic samples. No finite-helper admission or qualification inferred.'))
assert rows and reader.stable()
for path in [Path(__file__), Path(lifecycle.__file__), Path(binding.__file__), Path(work.__file__), Path(sys.executable)]:
    reader.bind(policy.reference(path), parse=False)
out = Path(tempfile.mkdtemp(prefix='studio-boundary-helper-gap-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='engine-studio-boundary-helper-gap/1', status='BOUNDARY_ONLY_HELPERS_IDENTIFIED_NOT_QUALIFIED',
    matrix=str(matrix_path), windows=rows, sourceUnchanged=reader.stable(), hashes=reader.hashes,
    qualification='NOT_RUN', workloadRerun=False, originalFailurePreserved=True)
out.write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], windows=[dict(repetition=r['repetition'], completeSamples=r['completeSamples'],
    owners=[dict(pid=o['owner']['pid'], birth=o['owner']['birthFileTime100ns'], name=o['owner']['name']) for o in r['missingOwners']]) for r in rows])))
