"""Reject incomplete or incompatible evidence before assembling the current18cells.

Run only after the live measurement finishes. This exercises the assembler on
the retained independently verified pair and altered in-memory copies, without
changing any original evidence or repeating the GUI workload.
"""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
source = ROOT/'scripts/engine/assemble-r17-ordinary-approval-timing.py'
spec = importlib.util.spec_from_file_location('ordinary_approval_assembly',source)
assembly = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assembly)
report_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-timing/verified-vjw56u0a/verification.json'
report = assembly.read(report_path)
expected = [(1,'3d','common'),(1,'3d','full')]
status = 'SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED'
matrix = assembly.read(report['matrix']['path'])
assembly.bound(report['matrix'])
base = ROOT/'artifacts/engine-functional/r17-ordinary-approval-remainder'
out = Path(tempfile.mkdtemp(prefix='assembly-controls-',dir=base))
results = []
bindings = [assembly.ref(p) for p in [Path(__file__),source,assembly.ORIGINAL,report_path,report['matrix']['path']]]


def check(name, action, reject=False):
    try:
        if reject:
            try:
                action()
            except AssertionError:
                pass
            else:
                raise AssertionError('Invalid evidence was accepted')
        else:
            action()
        results.append(dict(id=name,status='PASS',expectedRejection=reject))
    except Exception:
        results.append(dict(id=name,status='FAIL',expectedRejection=reject,error=traceback.format_exc()))


def altered_report(change):
    value=copy.deepcopy(report)
    change(value)
    assembly.validate_report(value,expected,status)


def changed_epoch(section,value):
    other=copy.deepcopy(matrix)
    other[section]=value
    assembly.original.validate_epoch(matrix,other)


check('retained-two-cell-original-coverage-and-distribution-acceptance',lambda:assembly.validate_report(report,expected,status))
check('pilot-result-is-not-measurement',lambda:altered_report(lambda r:r.update(status='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED')),True)
check('missing-cell',lambda:altered_report(lambda r:r['cells'].pop()),True)
check('duplicate-cell',lambda:altered_report(lambda r:r['cells'].__setitem__(1,copy.deepcopy(r['cells'][0]))),True)
check('missing-measured-group',lambda:altered_report(lambda r:r['distributions'].pop()),True)
check('duplicate-distribution-group',lambda:altered_report(lambda r:r['distributions'].append(copy.deepcopy(r['distributions'][0]))),True)


def measured(r):
    return next(d for d in r['distributions'] if d['phase']=='measured')


check('ninety-nine-measured-samples',lambda:altered_report(lambda r:measured(r)['metrics']['settledMs'].update(n=99)),True)
check('changed-cycle-strata',lambda:altered_report(lambda r:measured(r).update(cycleStratumCounts=[33,33,34])),True)
check('nonfinite-tail',lambda:altered_report(lambda r:measured(r)['metrics']['settledMs'].update(p95=float('nan'))),True)
check('quantile-exceeds-maximum',lambda:altered_report(lambda r:measured(r)['metrics']['settledMs'].update(p95=measured(r)['metrics']['settledMs']['max']+1)),True)
check('required-skip',lambda:altered_report(lambda r:r['coverage'].update(requiredSkips=1)),True)
check('missing-verified-undo',lambda:altered_report(lambda r:r['coverage'].update(verifiedUndos=1727)),True)
check('unproven-source-pair',lambda:altered_report(lambda r:r.update(sourcePair='NOT_RUN')),True)
check('same-epoch',lambda:assembly.original.validate_epoch(matrix,copy.deepcopy(matrix)))
check('different-prepared-build',lambda:changed_epoch('prepared',dict(matrix['prepared'],sha256='0'*64)),True)
check('different-machine',lambda:changed_epoch('hardware',dict(matrix['hardware'],id='different-machine')),True)
check('different-tool-version',lambda:changed_epoch('versions',dict(matrix['versions'],electron='different-version')),True)


def different_binding():
    other=copy.deepcopy(matrix)
    first=next(iter(other['bindings']))
    other['bindings'][first]='0'*64
    assembly.original.validate_epoch(matrix,other)


check('changed-shared-source-binding',different_binding,True)
check('running-batch-is-not-terminal',lambda:assembly.original.require_terminal(dict(matrix,status='RUNNING'),'r17-ordinary-approval-timing/1'),True)
check('failed-batch-is-not-terminal',lambda:assembly.original.require_terminal(dict(matrix,status='FAIL'),'r17-ordinary-approval-timing/1'),True)
check('pilot-batch-is-not-full',lambda:assembly.original.require_terminal(dict(matrix,mode='PILOT'),'r17-ordinary-approval-timing/1'),True)
fake_matrix=out/'fixture/result.json'
files=[fake_matrix.parent/'first.json',fake_matrix.parent/'second.json']
check('exact-artifact-inventory',lambda:assembly.original.validate_inventory(files,files,fake_matrix))
check('missing-artifact',lambda:assembly.original.validate_inventory(files,files[:1],fake_matrix),True)
check('unlisted-artifact',lambda:assembly.original.validate_inventory(files,files+[fake_matrix.parent/'extra.json'],fake_matrix),True)
check('duplicate-artifact-alias',lambda:assembly.original.validate_inventory(files+[files[0]],files,fake_matrix),True)
check('outside-batch-artifact',lambda:assembly.original.validate_inventory([out/'outside.json'],[out/'outside.json'],fake_matrix),True)
for binding in bindings:
    assembly.bound(binding)
assert report==assembly.read(report_path)
result=dict(status='PASS' if all(c['status']=='PASS' for c in results) else 'FAIL',
    cases=results,failures=[c for c in results if c['status']=='FAIL'],skips=[],bindings=bindings,
    qualification='NOT_RUN',formalAdmission=False,
    scope='Assembler rejection controls only; original retained pair accepted unchanged, altered in-memory evidence rejected. Does not validate the live16cells or promote formal acceptance.')
path=out/'record.json'
path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(path),status=result['status'],cases=len(results),failures=len(result['failures']))))
if result['failures']:
    raise SystemExit(1)
