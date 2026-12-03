"""Prove failures on complete cohorts without admitting unproved helper lifetimes."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/engine'))
import memory_acceptance_policy as policy
import memory_profile_v3 as numeric
import r16_bounded_trend_admission as binding
import r16_process_lifecycle as lifecycle

reader = binding.Reader()
matrix_path = Path(sys.argv[1]).resolve()
matrix = reader.bind(policy.reference(matrix_path))
assert matrix['changedInputs'] == [] and matrix['environmentStable']
method = reader.bind(policy.reference(matrix_path.parent / 'method.json'))
active = policy.load_active_policy()
assert method['memoryAcceptancePolicy'] == active['reference']
profile = next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope'] == 'Studio owned viewport process tree')
budget = profile['privateDriftBudgetPerWindow']
spec = importlib.util.spec_from_file_location('original_work', ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py')
work = importlib.util.module_from_spec(spec)
spec.loader.exec_module(work)
original_method = reader.bind(method['originalMethod'])
windows = []
for window in matrix['windows']:
    directory = Path(window['collected']['directory'])
    original_result = reader.bind(policy.reference(directory / 'numeric-result.json'))
    run = reader.bind(policy.reference(directory / 'numeric-run.json'))
    cycles = reader.bind(run['cycles'])
    observed = work.evaluate(cycles, original_method)
    assert observed['observedResourceAndWorkChecks'] == 'PASS' and not observed['failures']
    lifetime = lifecycle.load(run, cycles, reader, binding.digest(method['context']))
    groups = []
    for group in binding.reference.review_cycles(cycles)['groups']:
        if group['metric'] != 'privateBytes':
            continue
        incomplete = [o for o in group['processes'] if not o['completeTenPoints']]
        if incomplete:
            groups.append(dict(dpi=group['dpi'], status='NOT_ADMITTED_INCOMPLETE_COHORT', owners=incomplete))
            continue
        tree = numeric.series_risk(group['aggregate'], 30)
        owners = [dict(pid=o['pid'], birth=o['birth'], **numeric.series_risk(o, 30)) for o in group['processes']]
        assert all((o['pid'], o['birth']) in lifetime['owners'] for o in owners)
        positive = {k: sum(o[k] for o in owners) for k in ['endpointMiB', 'slopeWindowMiB']}
        failed = [k for k, v in {**{'tree.' + k: tree[k] for k in positive}, **{'positiveOwners.' + k: v for k, v in positive.items()}}.items() if v > budget]
        groups.append(dict(dpi=group['dpi'], status='FAIL_COMPLETE_GROUP' if failed else 'WITHIN_COMPLETE_GROUP',
            tree=tree, owners=owners, positiveOwners=positive, failures=failed, samples=group['aggregate']['samples']))
    heap = []
    for cycle in cycles:
        tree = cycle['afterCloseTree']
        owner = next(p for p in tree['processes'] if p['pid'] == tree['rootPid'] and p['birthFileTime100ns'] == tree['rootBirth'])
        heap.append(dict(cycle=cycle['cycle'], privateBytes=owner['privateBytes'], main=cycle['afterCloseMain']))
    windows.append(dict(repetition=run['repetition'], originalStatus=original_result['status'], groups=groups, mainHeapBoundaries=heap,
        originalWork=observed, completeSamples=len(lifetime['events'])))
assert any(g['status'] == 'FAIL_COMPLETE_GROUP' for w in windows for g in w['groups'])
for path in [Path(__file__), Path(numeric.__file__), Path(binding.__file__), Path(binding.reference.__file__), Path(lifecycle.__file__), Path(work.__file__), Path(sys.executable)]:
    reader.bind(policy.reference(path), parse=False)
for path, digest in active['hashes'].items():
    reader.bind(dict(path=path, sha256=digest), parse=False)
assert reader.stable()
result = dict(identity='engine-studio-complete-group-failures/1', status='PROVEN_NUMERIC_FAILURES_WITH_OTHER_EVIDENCE_INCOMPLETE',
    matrix=str(matrix_path), privateDriftBudgetMiB=budget, windows=windows, hashes=reader.hashes,
    qualification='NOT_RUN', originalFailurePreserved=True, workloadRerun=False,
    interpretation='Complete groups alone prove failure. Missing helpers are not admitted or zero-filled. Heap and native counters are adjacent observations, not an exact native allocation decomposition or proof of leak causality.')
out = Path(tempfile.mkdtemp(prefix='studio-complete-group-failures-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], failures=[dict(repetition=w['repetition'], dpi=g['dpi'], tree=g['tree']) for w in windows for g in w['groups'] if g['status'] == 'FAIL_COMPLETE_GROUP'])))
