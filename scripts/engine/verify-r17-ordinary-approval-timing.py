"""Apply the original complete cell verifier, then inspect the scoped pair."""
import ast
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))
def bound(r):
    assert ref(r['path']) == r, r
path, exit_path = map(lambda p: Path(p).resolve(), sys.argv[1:3])
matrix = read(path)
assert matrix['identity'] == 'r17-ordinary-approval-timing/1'
assert matrix['mode'] in ['PILOT', 'FULL_PER_SLOT_PAIR']
is_pilot = matrix['mode'] == 'PILOT'
assert matrix['status'] == ('COLLECTED_PREVIEW_CLEANUP_PILOT_REQUIRES_REVIEW' if is_pilot else 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW')
assert matrix['changedInputs'] == [] and matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
for k in ['method','policy','profile','prepared']:
    bound(matrix[k])
method, policy, profile = [read(matrix[k]['path']) for k in ['method','policy','profile']]
assert method['prepared'] == matrix['prepared'] and method['policy'] == matrix['policy'] and method['originalProfile'] == matrix['profile']
assert [{k:c[k] for k in ['preset','repetition','captureMode']} for c in matrix['cells']] == policy['schedule'] == [dict(preset='3d',repetition=1,captureMode=m) for m in ['common','full']]
for p,h in matrix['bindings'].items():
    assert sha(p) == h,p
for p,s in matrix['sources'].items():
    bound(s);assert s['sha256'] == matrix['bindings'][p]
for p,h in matrix['artifacts'].items():
    assert sha(p) == h,p
assert {Path(p).resolve() for p in matrix['artifacts']} == {p.resolve() for p in path.parent.rglob('*') if p.is_file() and p.resolve()!=path}
driver=read(exit_path)
assert driver['exitCode']==0 and driver['signal'] is None
assert Path(driver['command'][1]).resolve()==Path(method['actor']).resolve()
assert driver['command'][2]==('pilot' if is_pilot else 'full') and Path(driver['command'][3]).resolve()==Path(matrix['prepared']['path']).resolve()
record_path=exit_path.with_name(exit_path.name.replace('-exit.json','-driver.json'))
stdout_path=exit_path.with_name(exit_path.name.replace('-exit.json','-stdout.txt'))
assert all(driver[k]==v for k,v in read(record_path).items())
output=[json.loads(s) for s in stdout_path.read_text(encoding='utf8').splitlines()]
assert Path(output[-1]['matrix']).resolve()==path and output[-1]['status']==matrix['status']
assert [r['id'] for r in output if 'id' in r]==['1-3d-common','1-3d-full']
if not is_pilot:
    bound(matrix['pilot']);pilot=read(matrix['pilot']['path'])
    assert pilot['status']=='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED'
    assert pilot['prepared']==matrix['prepared'] and pilot['policy']==matrix['policy']
    assert Path(driver['command'][4]).resolve()==Path(matrix['pilot']['path']).resolve()
original=method['originalVerifier'];bound(original)
source=Path(original['path']).read_text(encoding='utf8');tree=ast.parse(source)
loop=next(n for n in tree.body if isinstance(n,ast.For) and ast.unparse(n.target)=='cell' and ast.unparse(n.iter)=="matrix['cells']")
scope={'__file__':original['path'],'__name__':'scoped_ordinary_approval_timing'}
exec(compile(ast.Module(body=[n for n in tree.body if n.lineno<25],type_ignores=[]),original['path'],'exec'),scope)
coverage={k:0 for k in ['cells','forward','verifiedUndos','completeReplies','unchangedConsoleUndos','requiredSkips','actions','measuredGroups','pilotGroups','fullCaptureCells','commonOnlyCells']}
scope.update(path=path,matrix=matrix,profile=profile,contract=read(ROOT/profile['observerContract']),fixture=read(ROOT/profile['fixture']),reference=read(ROOT/profile['referenceProfile']),is_pilot=is_pilot,phases=[('pilot',3)] if is_pilot else [('warm',8),('measured',100)],expected_forward=24 if is_pilot else 864,expected_actions=168 if is_pilot else 6048,coverage=coverage,reports=[],source_arms={},distributions=[],handler_groups=[])
out=Path(tempfile.mkdtemp(prefix='verified-',dir=path.parent.parent));target=out/'verification.json'
report=dict(status='RUNNING',matrix=ref(path),prepared=matrix['prepared'],policy=matrix['policy'],verifier=ref(__file__),originalVerifier=original,originalCellLoopAstSha256=hashlib.sha256(ast.dump(loop,include_attributes=False).encode()).hexdigest(),driverExit=ref(exit_path),driverRecord=ref(record_path),driverStdout=ref(stdout_path),qualification='NOT_RUN',formalAdmission=False)
def save():target.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
save();print(json.dumps(dict(verification=str(target),status='RUNNING')),flush=True)
try:
    exec(compile(ast.Module(body=[loop],type_ignores=[]),original['path'],'exec'),scope)
    assert coverage['cells']==2 and coverage['fullCaptureCells']==coverage['commonOnlyCells']==1 and coverage['requiredSkips']==0
    assert coverage['forward']==coverage['verifiedUndos']==(48 if is_pilot else 1728)
    assert coverage['actions']==(336 if is_pilot else 12096)
    assert coverage['pilotGroups']==(112 if is_pilot else 0) and coverage['measuredGroups']==(0 if is_pilot else 112)
    assert scope['source_arms'][('3d',1,'common')]==scope['source_arms'][('3d',1,'full')]
    distributions=scope['distributions'];paired=[]
    for c in [d for d in distributions if d['captureMode']=='common']:
        f=next(d for d in distributions if d['captureMode']=='full' and all(d[k]==c[k] for k in ['phase','slot','kind']))
        assert c['exactPaths']==f['exactPaths'] and c['cycleStratumCounts']==f['cycleStratumCounts']
        for endpoint,cm in c['metrics'].items():
            fm=f['metrics'][endpoint];assert fm['n']==cm['n']
            paired.append({k:c[k] for k in ['phase','slot','kind']}|dict(endpoint=endpoint,common=cm,full=fm,fullMinusCommonP95=fm['p95']-cm['p95']))
    findings=[{k:d[k] for k in ['captureMode','slot','kind']}|dict(endpoint=e,**m) for d in distributions if d['phase']=='measured' for e,m in d['metrics'].items() if m['p95']>policy['referenceTargetMs']]
    for p,h in matrix['bindings'].items():assert sha(p)==h,p
    bound(report['matrix'])
    report.update(status='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED' if is_pilot else 'SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED',coverage=coverage,cells=scope['reports'],distributions=distributions,handlerGroups=scope['handler_groups'],pairedDescriptiveMetrics=paired,aboveReferenceP95=findings,limits=policy['scope'],sourcePair='EXACT_SOURCE_AND_OPERATION_EQUIVALENCE')
    save();print(json.dumps(dict(verification=ref(target),status=report['status'],coverage=coverage,aboveReferenceP95=len(findings))),flush=True)
except Exception:
    report.update(status='FAIL',error=traceback.format_exc(),coverage=coverage);save();raise
