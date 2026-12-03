"""Inventory current source bindings of accepted receipts; never reaccept cases."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PLAN = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
BASE = ROOT / 'artifacts/engine-functional/source-currency-inventory'

def sha(path):
    try:
        with path.open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
    except OSError as error: return dict(error=str(error))

def main():
    BASE.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    initial_plan_hash = sha(PLAN)
    initial_script_hash = sha(Path(__file__).resolve())
    plan = json.loads(PLAN.read_text(encoding='utf8'))
    bindings, receipts = [], []
    for round in plan['rounds']:
        for task in round['tasks']:
            if task['status'] != 'PASSED': continue
            for evidence in task['evidence']:
                path = ROOT / evidence
                report = json.loads(path.read_text(encoding='utf8'))
                assert report['status'] == 'PASS' and not report['failures'] and not report['skips'] and not report['changedInputs']
                assert [c['id'] for c in report['cases']] == [c['id'] for c in task['cases']]
                assert all(c['status'] == 'PASS' for c in report['cases'])
                receipts.append(dict(task=task['id'], kind=task['kind'], path=evidence, sha256=sha(path),
                    recordedCases=report['cases'], rawArtifactBindings=len(report.get('artifactHashes', {}))))
                for source, expected in report['hashes'].items():
                    actual = (path.parent / report['sourceSnapshots'][source]).resolve() if task['kind'] == 'baseline' else (ROOT / source).resolve()
                    bindings.append(dict(task=task['id'], kind=task['kind'], source=source, recorded=expected, checkedPath=str(actual)))
    paths = list(dict.fromkeys(Path(b['checkedPath']) for b in bindings))
    with ThreadPoolExecutor(max_workers=4) as pool:
        current = dict(zip(paths, pool.map(sha, paths)))
    changed = []
    for binding in bindings:
        value = current[Path(binding['checkedPath'])]
        if value != binding['recorded']: changed.append(dict(**binding, current=value))
    by_task = {r['task']: sum(b['task'] == r['task'] for b in changed) for r in receipts}
    unique_changed = len({b['checkedPath'] for b in changed})
    assert len(receipts) == plan['accepted'] == 32
    assert sum(len(r['recordedCases']) for r in receipts) == 128
    # Plan/receipt stability is checked; live source hashes are point observations.
    assert sha(PLAN) == initial_plan_hash
    assert sha(Path(__file__).resolve()) == initial_script_hash
    assert all(sha(ROOT / r['path']) == r['sha256'] for r in receipts)
    report = dict(identity='functional-source-currency-inventory/1', status='INVENTORY_ONLY_NOT_ACCEPTANCE',
        qualification='NOT_RUN', formalEvidencePromotion=False, globalPlanningAdmission=False,
        acceptedTaskCount=plan['accepted'], originalCaseCoverage=128, checkedBindings=len(bindings),
        uniqueCheckedFiles=len(paths), changedBindingCount=len(changed), uniqueChangedFiles=unique_changed,
        changedBindingsByTask=by_task, changedBindings=changed, receipts=receipts,
        rawArtifactCurrency='NOT_CHECKED_IN_THIS_SOURCE_ONLY_INVENTORY',
        liveSourceStability='POINT_HASH_OBSERVATIONS_NOT_RECHECKED_NOT_ACCEPTANCE',
        scope='Baselines checked against their preserved sourceSnapshots; all other source bindings against current files. Recorded PASS and128case identities retained; source currency alone is not current functional acceptance.',
        hashes={str(PLAN): initial_plan_hash, str(Path(__file__).resolve()): initial_script_hash},
        artifactHashes={str(ROOT / r['path']): r['sha256'] for r in receipts})
    (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps({k: report[k] for k in ['status', 'checkedBindings', 'uniqueCheckedFiles', 'changedBindingCount', 'uniqueChangedFiles', 'changedBindingsByTask']} | dict(receipt=str(out / 'result.json'))))

if __name__ == '__main__': main()
