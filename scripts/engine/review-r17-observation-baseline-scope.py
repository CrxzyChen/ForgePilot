"""Recheck frozen baseline bytes and original observable-parity assertions.

Historical baseline coverage is distinct from current product qualification.
"""
import ast
import copy
import hashlib
import json
import math
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def main():
    policy_path = ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
    plan_path = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
    policy, plan = read(policy_path), read(plan_path)
    mapping = next(c for c in policy['caseMapping'] if c['id'] == 'P87-02-C3')
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P87-02')
    assert mapping['dimensions'] == ['baseline'] and task['kind'] == 'baseline'
    record_path = ROOT / 'artifacts/engine-functional/r17-observation-cost-v2/record-g8we35jx/record.json'
    record = read(record_path)
    assembly = read(ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json')
    assert sha(record_path) == assembly['references']['observationCostV2']['receiptSha256']
    gate_path = Path(record['gate'])
    assert sha(gate_path) == record['bindings'][str(gate_path)]
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 27
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    # Reuse historical provenance as historical. Do not require later source
    # implementation to remain byte-identical to its own failure baseline.
    assert set(gate['sourceSnapshots']) == set(gate['hashes'])
    for original, snapshot in gate['sourceSnapshots'].items():
        assert sha(gate_path.parent / snapshot) == gate['hashes'][original], original
    for path, expected in gate['artifactHashes'].items():
        assert sha(path) == expected, path
    profile_path = ROOT / 'docs/testing/R17-OBSERVATION-COST-v2.json'
    assert sha(profile_path) == record['bindings'][str(profile_path)]
    profile = read(profile_path)
    prior_path = ROOT / profile['priorFailure']
    prior = read(prior_path)
    assert sha(prior_path) == record['bindings'][str(prior_path)]
    assert prior['status'] == 'FAIL' and len(prior['failures']) == 27
    prior_raw_path = next(p for p in prior['artifactHashes'] if p.endswith('observations.json'))
    assert sha(prior_raw_path) == prior['artifactHashes'][prior_raw_path]
    recorder_path = ROOT / 'scripts/engine/record-r17-observation-cost-v2.py'
    assert sha(recorder_path) == record['bindings'][str(recorder_path)]
    tree = ast.parse(recorder_path.read_text(encoding='utf8'), filename=str(recorder_path))
    start = next(i for i, n in enumerate(tree.body) if isinstance(n, ast.Assign)
                 and ast.unparse(n.targets[0]) == 'raw_root')
    end = next(i for i, n in enumerate(tree.body) if isinstance(n, ast.Assign)
               and ast.unparse(n.targets[0]).startswith('bindings[str(Path(__file__)'))
    nodes = tree.body[start:end]
    assert any(isinstance(n, ast.FunctionDef) and n.name == 'validate' for n in nodes)
    scope = {'ROOT': ROOT, 'read': read, 'sha': sha, 'Path': Path, 'copy': copy, 'math': math,
             'profile': profile, 'gate': gate, 'prior_rows': read(prior_raw_path),
             'bindings': copy.deepcopy(record['bindings'])}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(recorder_path), 'exec'), scope)
    assert len(scope['rows']) == len(scope['groups']) == 27
    assert sum(len(r['samples']) for r in scope['rows']) == 2916
    assert scope['groups'] == record['groups'] and scope['contrasts'] == record['withinRepetitionContrasts']
    assert scope['controls'] == record['corruptionControls'] and len(scope['controls']) == 7
    root = ROOT / 'artifacts/engine-functional/r17-acceptance-gate-scope'
    out = Path(tempfile.mkdtemp(prefix='baseline-coverage-', dir=root))
    report = {'identity': 'r17-observation-baseline-scope-review/1',
              'status': 'SCOPED_HISTORICAL_BASELINE_COVERAGE_VERIFIED', 'case': 'P87-02-C3',
              'reviewer': ref(__file__), 'policy': ref(policy_path), 'plan': ref(plan_path),
              'profile': ref(profile_path), 'record': ref(record_path), 'gate': ref(gate_path),
              'originalRecorder': ref(recorder_path), 'originalAssertionLines': [nodes[0].lineno, nodes[-1].end_lineno],
              'originalAssertionAstSha256': hashlib.sha256(ast.dump(ast.Module(body=nodes, type_ignores=[]), include_attributes=False).encode()).hexdigest(),
              'historicalSourceSnapshotsVerified': len(gate['sourceSnapshots']),
              'rawArtifactsVerified': len(gate['artifactHashes']), 'cases': 27, 'rawTicks': 2916,
              'measuredTicks': 2700, 'warmTicks': 216, 'originalPrefixTicks': 864,
              'observableParity': 'Exact committed Tick records and all selected final components across default/counters/projection modes for each preset.',
              'projectionOwnersRetired': 27, 'checkpointUnavailableChecks': 27,
              'preservedFailure': ref(prior_path), 'preservedFailureCases': 27,
              'corruptionControls': scope['controls'], 'currentSourceReadmission': False,
              'limits': ['This rechecks the frozen historical baseline, not the current product source/binary or complete R17 case admission.',
                         'Complete solver state remains unavailable; observable parity does not prove solver or external-I/O rollback.',
                         'GUI/MCP/physical-input, memory and later numeric performance qualification remain separate original obligations.',
                         'No new measurement, numeric-equivalence threshold, runtime change, formal case promotion or roadmap advance.'],
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    target = out / 'audit.json'
    target.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'audit': ref(target), 'snapshots': len(gate['sourceSnapshots']), 'cases': 27, 'rawTicks': 2916, 'controls': 7}))


if __name__ == '__main__':
    main()
