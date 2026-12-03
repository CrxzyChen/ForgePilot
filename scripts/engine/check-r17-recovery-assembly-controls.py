"""Detached metadata controls; synthetic third-repetition data is never persisted."""
import copy
import importlib.util
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
assembler = ROOT / 'scripts/engine/assemble-r17-capture-pair-recovery.py'
spec = importlib.util.spec_from_file_location('recovery_assembly', assembler)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
prefix_path = Path(sys.argv[1]).resolve()
prefix = module.read(prefix_path)
assert prefix['status'] == 'SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE'
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-CAPTURE-COST-PAIR-v3.json'
profile = module.read(profile_path)


def third_repetition(rows):
    result = copy.deepcopy([r for r in rows if r['repetition'] == 1])
    for row in result:
        row['repetition'] = 3
        if 'result' in row and isinstance(row['result'], dict):
            row['result']['path'] = 'SYNTHETIC_NOT_AN_ARTIFACT/' + row['preset'] + '/' + row['captureMode']
    return result


suffix = {'identity': 'r17-capture-pair-remainder-verification/1',
          'status': 'SCOPED_REMAINING_SIX_SESSIONS_VERIFIED',
          'originalCellLoopAstSha256': prefix['originalCellLoopAstSha256'],
          'qualification': 'NOT_RUN', 'formalAdmission': False,
          'coverage': {k: v // 2 for k, v in prefix['coverage'].items()},
          **{k: third_repetition(prefix[k]) for k in ['cells', 'distributions', 'sourcePairs', 'pairedDescriptiveMetrics', 'aboveReferenceP95']}}
# Actual complete reply counts need not be equal between repetitions. The pure
# structural validator does not claim that this synthetic value was measured.
checks = []


def check(name, mutate=None):
    p, s = copy.deepcopy(prefix), copy.deepcopy(suffix)
    if mutate:
        mutate(p, s)
    rejected = False
    try:
        module.validate_reports(p, s, profile)
    except AssertionError:
        rejected = True
    assert rejected == bool(mutate), name
    checks.append({'case': name, 'expected': 'REJECT' if mutate else 'ACCEPT',
                   'actual': 'REJECT' if rejected else 'ACCEPT'})


check('synthetic-consistent-structure-only')
check('incomplete-suffix', lambda p, s: s.update(status='RUNNING'))
check('missing-session', lambda p, s: s['cells'].pop())
check('reordered-session', lambda p, s: s['cells'].reverse())
check('reused-old-result-path', lambda p, s: s['cells'][0].update(result=copy.deepcopy(p['cells'][0]['result'])))
check('insufficient-actions', lambda p, s: s['coverage'].update(actions=36287))
check('required-skip', lambda p, s: s['coverage'].update(requiredSkips=1))
check('different-cell-oracle', lambda p, s: s.update(originalCellLoopAstSha256='0' * 64))
check('duplicate-distribution', lambda p, s: s['distributions'].__setitem__(1, copy.deepcopy(s['distributions'][0])))
check('reduced-measured-samples', lambda p, s: next(d for d in s['distributions'] if d['phase'] == 'measured')['metrics']['secondAnimationFrameMs'].update(n=99))
check('wrong-repetition-pair', lambda p, s: s['sourcePairs'][0].update(repetition=2))
check('fabricated-formal-admission', lambda p, s: s.update(formalAdmission=True))

base = ROOT / 'artifacts/engine-functional/r17-workbench-capture-pair-recovery-v1'
out = Path(tempfile.mkdtemp(prefix='assembly-controls-', dir=base))
report = {'identity': 'r17-recovery-assembly-controls/1', 'status': 'SCOPED_ASSEMBLY_METADATA_CONTROLS_VERIFIED',
          'checker': module.ref(__file__), 'assembler': module.ref(assembler), 'prefix': module.ref(prefix_path),
          'profile': module.ref(profile_path), 'checks': checks,
          'limits': 'Synthetic third-repetition structure exists only in memory. This tests the pure aggregate shape/admission checks, not source authenticity, timing, GUI or completed collection. Main assembly separately requires actual hashed independent prefix/suffix reports and the real normal suffix-driver exit.',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
target = out / 'result.json'
target.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': module.ref(target), 'checks': len(checks)}))
