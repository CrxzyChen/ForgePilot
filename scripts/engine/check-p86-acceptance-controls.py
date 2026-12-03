"""Detached rejection controls for the whole-round evidence assembler."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('closing', ROOT / 'scripts/engine/check-p86-acceptance.py')
closing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(closing)


def main():
    base = ROOT / 'artifacts/engine-functional/r16-closing-controls'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    controls = []

    def check(name, condition):
        assert condition, name
        controls.append(dict(id=name, status='PASS'))

    good = dict(status='PASS', cases=[dict(id='C1', status='PASS'), dict(id='C2', status='PASS')],
                failures=[], skips=[], changedInputs=[])
    check('positive-exact-case-receipt', not closing.receipt_issues(good, ['C1', 'C2']))
    for name, mutate in [
        ('reject-reordered-original-identities', lambda x:x['cases'].reverse()),
        ('reject-duplicate-original-identities', lambda x:x['cases'][1].update(id='C1')),
        ('reject-missing-required-case', lambda x:x['cases'].pop()),
        ('reject-nonpassing-case-under-pass-label', lambda x:x['cases'][1].update(status='FAIL')),
        ('reject-failure-under-pass-label', lambda x:x['failures'].append(dict(id='C2'))),
        ('reject-required-skip-under-pass-label', lambda x:x['skips'].append('device')),
        ('reject-changed-input-under-pass-label', lambda x:x['changedInputs'].append('binary')),
    ]:
        value = copy.deepcopy(good)
        mutate(value)
        check(name, bool(closing.receipt_issues(value, ['C1', 'C2'])))
    check('budget-exact-boundary-and-negative-growth', closing.numeric(8, 8)
          and closing.numeric(-1, 16, allow_negative=True))
    for name, value in [('reject-over-budget', 8.001), ('reject-negative-duration', -1),
                        ('reject-NaN', float('nan')), ('reject-infinity', float('inf')),
                        ('reject-nonnumeric', '7'), ('reject-boolean', True)]:
        check(name, not closing.numeric(value, 8))
    # Real detached files prove that the scanner distinguishes source drift from
    # immutable raw-artifact corruption. No product or original receipt is edited.
    source, artifact = out / 'source.txt', out / 'raw.txt'
    source.write_text('before', encoding='utf8')
    artifact.write_text('raw', encoding='utf8')
    report = dict(**good, hashes={str(source):closing.digest(source)},
                  artifactHashes={str(artifact):closing.digest(artifact)})
    path = out / 'detached-receipt.json'
    path.write_text(json.dumps(report), encoding='utf8')
    policy = dict(receipts={'detached':dict(path=str(path), sha256=closing.digest(path),
                       caseIds=['C1', 'C2'], status='PASS', scope='Detached rejection control only')})
    row = closing.Inspector(policy).inspect('detached')
    check('positive-current-source-and-artifact-bindings', row['sourceCurrency'] == 'MATCH'
          and not row['changedArtifacts'])
    source.write_text('after', encoding='utf8')
    row = closing.Inspector(policy).inspect('detached')
    check('source-drift-is-visible-with-raw-intact', len(row['currentlyChangedSources']) == 1
          and row['sourceCurrency'] == 'HISTORICAL_OR_CHANGED' and not row['changedArtifacts'])
    artifact.write_text('changed raw', encoding='utf8')
    row = closing.Inspector(policy).inspect('detached')
    check('artifact-corruption-is-visible-separately', len(row['changedArtifacts']) == 1)
    altered = copy.deepcopy(policy)
    altered['receipts']['detached']['sha256'] = '0' * 64
    try:
        closing.Inspector(altered).inspect('detached')
    except AssertionError:
        check('reject-changed-selected-receipt', True)
    else:
        raise AssertionError('Changed selected receipt admitted')
    snapshot = out / 'baseline-source.txt'
    snapshot.write_text('before', encoding='utf8')
    report.update(scope='BASELINE', sourceSnapshots={str(source):snapshot.name})
    report['artifactHashes'] = {str(artifact):closing.digest(artifact)}
    path.write_text(json.dumps(report), encoding='utf8')
    policy['receipts']['detached']['sha256'] = closing.digest(path)
    row = closing.Inspector(policy).inspect('detached')
    check('baseline-snapshot-does-not-readmit-current-source', row['sourceCurrency'] == 'HISTORICAL_OR_CHANGED'
          and row['baselineSnapshots'][0]['status'] == 'MATCH')
    snapshot.write_text('wrong baseline', encoding='utf8')
    row = closing.Inspector(policy).inspect('detached')
    check('reject-altered-baseline-snapshot', row['baselineSnapshots'][0]['status'] == 'MISSING_OR_CHANGED')
    result = dict(identity='r16-closing-acceptance-controls/1', status='PASS', cases=controls,
                  failures=[], skips=[], changedInputs=[], hashes={str(Path(__file__)):closing.digest(__file__),
                    str(Path(spec.origin)):closing.digest(spec.origin)},
                  qualification='NOT_RUN', scope='Detached evidence/budget corruption controls only.')
    target = out / 'result.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status='PASS', cases=len(controls), path=str(target))))


if __name__ == '__main__':
    main()
