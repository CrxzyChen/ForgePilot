"""Verify a frozen interrupted prefix using unchanged original per-cell assertions.

This cannot produce a full-collection or formal acceptance result.
"""
import ast
import copy
import hashlib
import json
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def validate_prefix(matrix, audit, profile):
    assert matrix['status'] == 'RUNNING' and matrix['mode'] == 'FULL_PER_SLOT_PAIR'
    assert 'changedInputs' not in matrix and 'artifacts' not in matrix
    assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
    assert audit['status'] == 'INTERRUPTED_BATCH_PRESERVED_INPUTS_UNCHANGED'
    assert audit['changedInputs'] == [] and audit['bindingCount'] == len(matrix['bindings']) == 7715
    assert audit['actualExitCode'] is None and audit['actualSignal'] is None
    assert not Path(audit['missingExitRecord']).exists()
    assert profile['repetitions'] == [1, 2, 3]
    expected = [(r, p, mode) for r in [1, 2] for p in profile['presets']
                for mode in (list(reversed(profile['modes'])) if r == 2 else profile['modes'])]
    assert len(expected) == len(matrix['cells']) == len(audit['completed']) == 12
    assert [(c['repetition'], c['preset'], c['captureMode']) for c in matrix['cells']] == expected
    for cell, saved in zip(matrix['cells'], audit['completed'], strict=True):
        assert cell['status'] == 'PASS' and saved['normalExit'] is True
        assert saved['id'] == cell['id']
        assert saved['result'] == {'path': cell['result'], 'sha256': cell['sha256']}


def main():
    policy_path = ROOT / 'docs/testing/R17-CAPTURE-PAIR-INTERRUPTION-REUSE-v1.json'
    policy = read(policy_path)
    path = ROOT / policy['originalMatrix']
    matrix = read(path)
    audit_path = ROOT / policy['interruptionAudit']
    audit = read(audit_path)
    profile = read(ROOT / policy['originalProfile'])
    validate_prefix(matrix, audit, profile)
    assert ref(path) == audit['originalMatrix']
    verifier_path = ROOT / policy['originalVerifier']['path']
    assert sha(verifier_path) == policy['originalVerifier']['sha256']
    assert sha(ROOT / policy['originalActor']['path']) == policy['originalActor']['sha256']
    assert read(ROOT / policy['environmentAfter'])['identityMatches'] is True
    source = verifier_path.read_text(encoding='utf8')
    tree = ast.parse(source, filename=str(verifier_path))
    cell_loop = next(n for n in tree.body if isinstance(n, ast.For)
                     and ast.unparse(n.target) == 'cell' and ast.unparse(n.iter) == "matrix['cells']")
    bootstrap = [n for n in tree.body if n.lineno < 25]
    prefix = [n for n in tree.body if 27 <= n.lineno < cell_loop.lineno]
    # These seven statements are exclusively complete-batch finalization/index/count
    # requirements. The interrupted-prefix contract checks their scoped replacements.
    excluded_lines = {29, 30, 105, 106, 108, 109, 111}
    exclusions = [{'line': n.lineno, 'original': ast.get_source_segment(source, n)}
                  for n in prefix if n.lineno in excluded_lines]
    assert len(exclusions) == 7
    prefix = [n for n in prefix if n.lineno not in excluded_lines]
    cell_code = compile(ast.Module(body=cell_loop.body, type_ignores=[]), str(verifier_path), 'exec')
    cell_ast_sha = hashlib.sha256(ast.dump(cell_loop, include_attributes=False).encode()).hexdigest()
    controls = []
    mutations = [
        ('missing-session', lambda m, a: m['cells'].pop()),
        ('duplicate-session', lambda m, a: m['cells'].__setitem__(1, copy.deepcopy(m['cells'][0]))),
        ('reordered-sessions', lambda m, a: m['cells'].reverse()),
        ('failed-session', lambda m, a: m['cells'][0].update(status='FAIL')),
        ('forced-exit', lambda m, a: a['completed'][0].update(normalExit=False)),
        ('input-drift', lambda m, a: a['changedInputs'].append('changed')),
        ('fabricated-driver-success', lambda m, a: a.update(actualExitCode=0)),
        ('wrong-retained-result', lambda m, a: a['completed'][0]['result'].update(sha256='0' * 64)),
    ]
    for name, mutate in mutations:
        candidate, saved = copy.deepcopy(matrix), copy.deepcopy(audit)
        mutate(candidate, saved)
        try:
            validate_prefix(candidate, saved, profile)
        except AssertionError:
            controls.append({'case': name, 'rejected': True})
        else:
            raise AssertionError('Invalid prefix admitted: ' + name)
    base = path.parent.parent
    out = Path(tempfile.mkdtemp(prefix='prefix-controls-' if '--check-only' in sys.argv else 'prefix-verification-', dir=base))
    bindings = [ref(policy_path), ref(audit_path), ref(verifier_path), ref(__file__), ref(path),
                ref(ROOT / policy['environmentAfter'])]
    result = {'identity': 'r17-capture-pair-completed-prefix/1', 'status': 'CONTROLS_VERIFIED_ONLY',
              'inputs': bindings, 'originalCellLoopAstSha256': cell_ast_sha,
              'originalCellLoopLines': [cell_loop.lineno, cell_loop.end_lineno],
              'batchStatementsReplaced': exclusions, 'admissionControls': controls,
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    target = out / 'verification.json'
    def save():
        target.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    save()
    print(json.dumps({'output': str(target), 'status': result['status']}), flush=True)
    if '--check-only' in sys.argv:
        return
    try:
        result['status'] = 'VERIFYING_PRESERVED_INVENTORY'
        save()
        inventory_ref = audit['evidenceInventory']
        assert ref(inventory_ref['path']) == inventory_ref
        inventory = read(inventory_ref['path'])
        assert len(inventory) == audit['preservedFiles']
        indexed = {Path(r['path']).resolve() for r in inventory}
        assert len(indexed) == len(inventory)
        assert indexed == {p.resolve() for p in path.parent.rglob('*') if p.is_file()}
        for i, record in enumerate(inventory, 1):
            assert ref(record['path']) == {k: record[k] for k in ['path', 'sha256']}, record['path']
            assert Path(record['path']).stat().st_size == record['bytes']
            if i % 5000 == 0:
                print(json.dumps({'inventoryChecked': i, 'total': len(inventory)}), flush=True)
        scope = {'__file__': str(verifier_path), '__name__': 'r17_completed_prefix',
                 'path': path, 'matrix': matrix, 'expected_cells': 12}
        exec(compile(ast.Module(body=bootstrap + prefix, type_ignores=[]), str(verifier_path), 'exec'), scope)
        result['status'] = 'VERIFYING_COMPLETE_SESSIONS'
        save()
        for cell in matrix['cells']:
            scope['cell'] = cell
            exec(cell_code, scope)
            result['coverage'] = scope['coverage']
            result['verifiedCellIds'] = [r['result']['path'] for r in scope['reports']]
            save()
            print(json.dumps({'verifiedCell': cell['id'], 'coverage': scope['coverage']}), flush=True)
        coverage = scope['coverage']
        assert coverage['cells'] == 12
        assert coverage['forward'] == coverage['verifiedUndos'] == 10368
        assert coverage['actions'] == 72576 and coverage['measuredGroups'] == 672
        assert coverage['pilotGroups'] == coverage['requiredSkips'] == 0
        assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == 6
        # Preserve the original pair-comparison body and descriptive metric loop.
        pair_loop = next(n for n in tree.body if isinstance(n, ast.For) and ast.unparse(n.target) == 'repetition')
        scope['source_pairs'] = []
        for repetition in [1, 2]:
            scope['repetition'] = repetition
            exec(compile(ast.Module(body=pair_loop.body, type_ignores=[]), str(verifier_path), 'exec'), scope)
        descriptive = [n for n in tree.body if 435 <= n.lineno <= 443]
        assert len(descriptive) == 3
        exec(compile(ast.Module(body=descriptive, type_ignores=[]), str(verifier_path), 'exec'), scope)
        assert len(scope['source_pairs']) == 6 and len(scope['distributions']) == 1344
        assert len(scope['paired']) == 2112
        for p, expected in matrix['bindings'].items():
            assert sha(p) == expected, p
        assert all(ref(r['path']) == r for r in bindings)
        result.update(status='SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE',
                      inventory=inventory_ref, preservedFiles=len(inventory), bindingCount=len(matrix['bindings']),
                      coverage=coverage, cells=scope['reports'], sourcePairs=scope['source_pairs'],
                      distributions=scope['distributions'], handlerGroups=scope['handler_groups'],
                      pairedDescriptiveMetrics=scope['paired'], aboveReferenceP95=scope['findings'],
                      originalEvidenceUnchanged=True, remainingSessions=6,
                      limits='Only both complete original repetitions are verified. The interrupted third repetition and absent whole-driver exit remain incomplete; this is not a completed18-session matrix, unobserved-product equivalence or performance/formal qualification.')
        save()
        print(json.dumps({'verification': ref(target), 'coverage': coverage}), flush=True)
    except BaseException:
        result.update(status='FAIL', error=traceback.format_exc())
        save()
        raise


if __name__ == '__main__':
    main()
