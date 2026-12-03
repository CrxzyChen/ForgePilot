"""Assemble independently verified current 2+16 cells; never rerun the workload.

Use only after both drivers and verifiers terminate. Original distribution and
inventory checks are reused; metadata is checked against this experiment.
"""
import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = ROOT/'scripts/engine/assemble-r17-current-capture-qualification.py'
spec = importlib.util.spec_from_file_location('original_capture_assembly', ORIGINAL)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)
read, ref, bound = original.read, original.ref, original.bound
FIELDS = original.FIELDS


def validate_report(report, expected, status):
    assert report['status'] == status
    # Preserve every original coverage/distribution assertion. Only the two old
    # experiment identity/status checks are replaced by the check above.
    tree = ast.parse(ORIGINAL.read_text(encoding='utf8'))
    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'validate_report')
    assert [ast.unparse(n) for n in fn.body[:2]] == [
        "assert report['identity'] == 'r17-preview-cleanup-replay-verification/1'",
        "assert report['status'] == 'SCOPED_PREVIEW_CLEANUP_REPLAY_VERIFIED'",
    ]
    fn.body = fn.body[2:]
    namespace = dict(vars(original))
    exec(compile(ast.Module(body=[fn], type_ignores=[]), str(ORIGINAL), 'exec'), namespace)
    namespace['validate_report'](report, expected)


def main():
    prior_path, remainder_path = [Path(p).resolve() for p in sys.argv[1:3]]
    reports = [read(prior_path), read(remainder_path)]
    matrices = [read(r['matrix']['path']) for r in reports]
    for matrix, identity in zip(matrices, ['r17-ordinary-approval-timing/1','r17-ordinary-approval-remainder/1']):
        original.require_terminal(matrix, identity)
    a, b = matrices
    shared = original.validate_epoch(a, b)
    bound(a['profile'])
    profile = read(a['profile']['path'])
    assert profile['identity'] == 'r17-workbench-capture-cost-pair/3'
    assert profile['presets'] == ['2d','3d','mixed'] and profile['repetitions'] == [1,2,3]
    assert profile['modes'] == ['common','full']
    assert profile['warmCycles'] == 8 and profile['measuredCycles'] == 100 and profile['referenceTargetMs'] == 1000
    order = [(r,p,m) for r in profile['repetitions'] for p in profile['presets']
             for m in (profile['modes'][::-1] if r==2 else profile['modes'])]
    retained = [(1,'3d','common'),(1,'3d','full')]
    remaining = [c for c in order if c not in retained]
    validate_report(reports[0],retained,'SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED')
    validate_report(reports[1],remaining,'SCOPED_ORDINARY_APPROVAL_REMAINDER_MEASURED')
    assert reports[0]['originalVerifier'] == reports[1]['originalVerifier']
    bound(reports[0]['originalVerifier'])
    tree = ast.parse(Path(reports[0]['originalVerifier']['path']).read_text(encoding='utf8'))
    loop = next(n for n in tree.body if isinstance(n,ast.For) and ast.unparse(n.target)=='cell' and ast.unparse(n.iter)=="matrix['cells']")
    loop_hash = hashlib.sha256(ast.dump(loop,include_attributes=False).encode()).hexdigest()
    assert all(r['originalCellLoopAstSha256']==loop_hash for r in reports)
    all_bindings, batch_specific, chronology = {}, [], []
    for index,(report,matrix) in enumerate(zip(reports,matrices)):
        for key in ['matrix','prepared','policy','verifier','driverExit','driverRecord','driverStdout']:
            bound(report[key])
        for key in ['prepared','policy']:
            assert report[key] == matrix[key]
        bound(matrix['method'])
        method = read(matrix['method']['path'])
        assert matrix['bindings'][matrix['method']['path']] == matrix['method']['sha256']
        assert method['prepared'] == matrix['prepared'] and method['policy'] == matrix['policy']
        assert method['originalProfile'] == matrix['profile'] and method['originalBusinessLoopIdentical'] is True
        body = Path(method['actor']).read_text(encoding='utf8').split('const delay=',1)[1]
        original_body = Path(method['originalActor']['path']).read_text(encoding='utf8').split('const delay=',1)[1]
        assert body == original_body
        assert hashlib.sha256(('const delay='+body).encode()).hexdigest() == method['businessLoopSha256']
        policy = read(matrix['policy']['path'])
        assert Path(policy['prepared']).resolve() == Path(matrix['prepared']['path']).resolve()
        assert Path(policy['originalProfile']).resolve() == Path(matrix['profile']['path']).resolve()
        assert policy['schedule'] == [{k:c[k] for k in ['preset','repetition','captureMode']} for c in matrix['cells']]
        bound(matrix['pilot'])
        pilot = read(matrix['pilot']['path'])
        assert pilot['status'] == ['SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED','SCOPED_ORDINARY_APPROVAL_REMAINDER_PILOT_VERIFIED'][index]
        assert pilot['coverage']['cells'] == [2,4][index] and pilot['coverage']['requiredSkips'] == 0
        assert pilot['prepared'] == matrix['prepared'] and pilot['policy'] == matrix['policy']
        for key in ['matrix','verifier','driverExit']:
            bound(pilot[key])
        if index:
            assert policy['preservedPair'] == ref(prior_path)
            assert policy['preservedPairPilot'] == matrices[0]['pilot']
            assert method['verifier'] == report['verifier']
        driver = read(report['driverExit']['path'])
        assert driver['exitCode']==0 and driver['signal'] is None
        assert Path(driver['command'][1]).resolve() == Path(method['actor']).resolve()
        assert driver['command'][2] == 'full' and Path(driver['command'][4]).resolve() == Path(matrix['pilot']['path']).resolve()
        assert all(driver[k]==v for k,v in read(report['driverRecord']['path']).items())
        chronology.append({k:driver[k] for k in ['startedUtc','finishedUtc','pid','command']})
        assert [c['result'] for c in report['cells']] == [dict(path=c['result'],sha256=c['sha256']) for c in matrix['cells']]
        assert all(c['status']=='PASS' for c in matrix['cells'])
        original.validate_inventory(matrix['artifacts'],
            [p for p in Path(report['matrix']['path']).parent.rglob('*') if p.is_file() and p.resolve()!=Path(report['matrix']['path']).resolve()], report['matrix']['path'])
        extra = set(matrix['bindings']) - shared
        allowed = set(method['bindings']) | {matrix['method']['path']}
        assert extra <= allowed, extra-allowed
        batch_specific.append(sorted(extra))
        for entries in [matrix['bindings'],matrix['artifacts']]:
            for p,h in entries.items():
                assert p not in all_bindings or all_bindings[p]==h,p
                all_bindings[p]=h
    # Hash raw evidence only after collection, not concurrently with measurement.
    for p,h in all_bindings.items():
        assert ref(p)['sha256']==h,p
    cells = [c for r in reports for c in r['cells']]
    assert len(cells)==len({c['result']['path'] for c in cells})==18
    assert set(map(original.cell_key,cells))==set(order)
    groups = [g for r in reports for g in r['distributions']]
    lookup = {original.cell_key(g)+(g['phase'],g['slot'],g['kind']):g for g in groups}
    assert len(lookup)==len(groups)
    pairs=[]
    for c in groups:
        if c['captureMode']!='common':continue
        f=lookup[(c['repetition'],c['preset'],'full',c['phase'],c['slot'],c['kind'])]
        assert c['exactPaths']==f['exactPaths'] and c['cycleStratumCounts']==f['cycleStratumCounts']
        for endpoint,metric in c['metrics'].items():
            observed=f['metrics'][endpoint]
            pairs.append({k:c[k] for k in ['preset','repetition','phase','slot','kind']}|dict(endpoint=endpoint,common=metric,full=observed,p95Difference=observed['p95']-metric['p95']))
    findings=[{k:g[k] for k in [*FIELDS,'slot','kind']}|dict(endpoint=e,**m) for g in groups if g['phase']=='measured' for e,m in g['metrics'].items() if m['p95']>profile['referenceTargetMs']]
    coverage={k:sum(r['coverage'][k] for r in reports) for k in reports[0]['coverage']}
    assert coverage['cells']==18 and coverage['forward']==coverage['verifiedUndos']==15552
    assert coverage['actions']==108864 and coverage['measuredGroups']==1008 and coverage['requiredSkips']==coverage['pilotGroups']==0
    assert len(pairs)==3168 and sum(p['phase']=='measured' for p in pairs)==1584
    out=Path(tempfile.mkdtemp(prefix='assembled-',dir=remainder_path.parent.parent))
    target=out/'verification.json'
    result=dict(identity='r17-ordinary-approval-timing-assembly/1',status='SCOPED_CURRENT_ORDINARY_APPROVAL_18_CELLS_VERIFIED',
        assembler=ref(__file__),originalAssemblyChecks=ref(ORIGINAL),retained2=ref(prior_path),current16=ref(remainder_path),
        profile=a['profile'],prepared=a['prepared'],hardware=a['hardware'],versions=a['versions'],
        rawMatrices=[r['matrix'] for r in reports],driverExits=[r['driverExit'] for r in reports],wholeDriverExit=None,
        actualBatchChronology=chronology,checkedBindings=len(all_bindings),sharedBindings=len(shared),batchSpecificBindings=batch_specific,
        originalCellLoopAstSha256=loop_hash,coverage=coverage,cells=cells,distributions=groups,pairedDescriptiveMetrics=pairs,
        handlerGroups=[g for r in reports for g in r['handlerGroups']],aboveReferenceP95=findings,
        referenceTimingStatus='ABOVE_REFERENCE' if findings else 'WITHIN_REFERENCE',qualification='NOT_RUN',formalAdmission=False,
        limits=['Two separately completed batches on the same verified build/source/machine, not one uninterrupted run.',
            'All original18 cells and1008measured groups required; retained prior pair is not repeated or selected by latency.',
            'All historical failures and current outliers remain. Common instrumentation remains present; differences are descriptive.',
            'Physical input/compositor, full process memory, device evidence and formal round dependencies remain separate.'])
    target.write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
    print(json.dumps(dict(verification=ref(target),coverage=coverage,aboveReferenceP95=len(findings))))


if __name__=='__main__':
    main()
