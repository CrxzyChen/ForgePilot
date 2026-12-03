"""Freeze the unmeasured cells, projecting setup and retaining the original actor/verifier."""
import ast
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))

prior_method_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-timing/prepared-vj01mq0g/method.json'
prior_method = read(prior_method_path)
for p, h in prior_method['bindings'].items():
    assert sha(p) == h, p
prior_report_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-timing/verified-vjw56u0a/verification.json'
prior_report = read(prior_report_path)
assert prior_report['status'] == 'SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED'
assert prior_report['coverage']['cells'] == 2 and prior_report['coverage']['requiredSkips'] == 0
assert ref(prior_report['matrix']['path']) == prior_report['matrix']
prior_matrix = read(prior_report['matrix']['path'])
for p, h in prior_matrix['bindings'].items():
    assert sha(p) == h, p
prepared_path = Path(prior_method['prepared']['path'])
prepared = read(prepared_path)
for p, h in (prepared['sources'] | prepared['copied'] | prepared['hashes']).items():
    assert sha(p) == h, p
policy = read(prior_method['policy']['path'])
profile = read(ROOT/policy['originalProfile'])
assert profile['presets'] == ['2d','3d','mixed'] and profile['repetitions'] == [1,2,3]
assert profile['modes'] == ['common','full'] and profile['warmCycles'] == 8 and profile['measuredCycles'] == 100
completed = [{k:c[k] for k in ['preset','repetition','captureMode']} for c in prior_matrix['cells']]
assert completed == policy['schedule']
schedule = [dict(preset=p,repetition=r,captureMode=m) for r in profile['repetitions'] for p in profile['presets']
            for m in (profile['modes'][::-1] if r==2 else profile['modes'])]
schedule = [c for c in schedule if c not in completed]
assert len(schedule) == 16
pilot_schedule = [c for c in schedule if c['repetition']==1]
assert len(pilot_schedule) == 4
base = ROOT/'artifacts/engine-functional/r17-ordinary-approval-remainder'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-',dir=base))
policy.update(identity='r17-ordinary-approval-remainder/1',
    scope='Sixteen remaining current ordinary approval authoring cells plus separately reusable prior3d/repetition1 pair. Original samples, actors and cell assertions retained. Not physical input, memory or whole-round qualification.',
    schedule=schedule, pilotSchedule=pilot_schedule,
    pilot=dict(cyclesPerCell=3,forward=96,undos=96,actions=672),
    measurement=dict(warmCycles=8,measuredCycles=100,operationsPerCycle=8,forwardPerCell=864,
        forwardTotal=13824,undoTotal=13824,actionsTotal=96768,measuredGroups=896),
    preservedPair=ref(prior_report_path), preservedPairPilot=prior_matrix['pilot'],
    originalScopedContract=prior_method['policy'],
    method=[
        'Execute the original schedule minus the already verified3d repetition1 common/full pair. Preserve repetition2 reversed arm order. Do not repeat or overwrite the completed pair.',
        'Verify current source/build/tool/reference-machine equality before each batch. Run four short2d/mixed pilot cells; reuse the still-bound3d pilot. Keep pilots out of measured samples.',
        'Project only setup, schedule, output paths and aggregate/pairing counts. Original collector business loop remains byte-identical; original independent per-cell verifier AST remains unchanged.',
        'Sequential fresh application sessions, original8warm/100measured per slot, full durable-source/undo/review oracles and complete IPC evidence. No timing-selected retry, lowered budgets, manual pruning, forced GC or parallel benchmark.',
        'The prior pair was collected earlier. Any eventual18-cell assembly must record that chronology and verify exact applicable bindings/machine identity. Do not claim a single continuous run or causal before/after improvement.',
        'Retain all failures, skips and outliers. Collection success is not performance acceptance. Common remains instrumented; physical input, compositor and memory qualification remain separate.'
    ])
policy_path = out/'contract.json'
policy_path.write_text(json.dumps(policy,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
actor_path, verifier_path, method_path = out/'collect.mjs', out/'verify.py', out/'method.json'
source = Path(prior_method['actor']).read_text(encoding='utf8')
patches = []

def patch(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before,after)
    patches.append(dict(before=before,after=after))

patch(json.dumps(str(prior_method_path)),json.dumps(str(method_path)))
patch(json.dumps(prior_method['policy']['path']),json.dumps(str(policy_path)))
patch('jobs=policy.schedule;', "jobs=mode==='pilot'?policy.pilotSchedule:policy.schedule;")
patch('assert.equal(pilot.coverage.forward,48);assert.equal(pilot.coverage.verifiedUndos,48);',
      'assert.equal(pilot.coverage.forward,96);assert.equal(pilot.coverage.verifiedUndos,96);')
patch("assert.equal(pilot.status,'SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED');",
      "assert.equal(pilot.status,'SCOPED_ORDINARY_APPROVAL_REMAINDER_PILOT_VERIFIED');")
patch("resolve('artifacts/engine-functional/r17-ordinary-approval-timing')",
      "resolve('artifacts/engine-functional/r17-ordinary-approval-remainder')")
anchor="const inputs=[process.argv[1]"
patch(anchor,"const prior=readJson(policy.preservedPair.path);assert.equal(hashFile(policy.preservedPair.path),policy.preservedPair.sha256);const priorMatrix=readJson(prior.matrix.path);assert.equal(hashFile(prior.matrix.path),prior.matrix.sha256);assert.deepEqual(priorMatrix.hardware,referenceMachine());assert.deepEqual(priorMatrix.versions,{node:process.versions,electron:readJson('node_modules/electron/package.json').version});for(const[p,h]of Object.entries(priorMatrix.bindings))assert.equal(hashFile(p),h,p);for(const[p,h]of Object.entries(bindings))if(p in priorMatrix.bindings)assert.equal(h,priorMatrix.bindings[p],p);\n"+anchor)
original_body = Path(prior_method['originalActor']['path']).read_text(encoding='utf8').split('const delay=',1)[1]
assert source.split('const delay=',1)[1] == original_body
actor_path.write_text(source,encoding='utf8')
actor_patches = patches
original_verifier = ROOT/'scripts/engine/verify-r17-ordinary-approval-timing.py'
source = original_verifier.read_text(encoding='utf8')
patches = []
patch('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')\nsys.path.insert(0,str(ROOT/"scripts/engine"))')
patch("assert matrix['identity'] == 'r17-ordinary-approval-timing/1'", "assert matrix['identity'] == 'r17-ordinary-approval-remainder/1'")
patch("assert [{k:c[k] for k in ['preset','repetition','captureMode']} for c in matrix['cells']] == policy['schedule'] == [dict(preset='3d',repetition=1,captureMode=m) for m in ['common','full']]",
      "schedule=policy['pilotSchedule'] if is_pilot else policy['schedule']\nassert [{k:c[k] for k in ['preset','repetition','captureMode']} for c in matrix['cells']] == schedule\nn=len(schedule);assert n==(4 if is_pilot else 16)")
patch("assert [r['id'] for r in output if 'id' in r]==['1-3d-common','1-3d-full']",
      "assert [r['id'] for r in output if 'id' in r]==[str(c['repetition'])+'-'+c['preset']+'-'+c['captureMode'] for c in schedule]")
patch("assert pilot['status']=='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED'", "assert pilot['status']=='SCOPED_ORDINARY_APPROVAL_REMAINDER_PILOT_VERIFIED'")
patch("assert coverage['cells']==2 and coverage['fullCaptureCells']==coverage['commonOnlyCells']==1 and coverage['requiredSkips']==0",
      "assert coverage['cells']==n and coverage['fullCaptureCells']==coverage['commonOnlyCells']==n//2 and coverage['requiredSkips']==0")
patch("assert coverage['forward']==coverage['verifiedUndos']==(48 if is_pilot else 1728)", "assert coverage['forward']==coverage['verifiedUndos']==n*(24 if is_pilot else 864)")
patch("assert coverage['actions']==(336 if is_pilot else 12096)", "assert coverage['actions']==n*(168 if is_pilot else 6048)")
patch("assert coverage['pilotGroups']==(112 if is_pilot else 0) and coverage['measuredGroups']==(0 if is_pilot else 112)",
      "assert coverage['pilotGroups']==(n*56 if is_pilot else 0) and coverage['measuredGroups']==(0 if is_pilot else n*56)")
patch("assert scope['source_arms'][('3d',1,'common')]==scope['source_arms'][('3d',1,'full')]",
      "for preset,repetition in {(c['preset'],c['repetition']) for c in schedule}:\n        assert scope['source_arms'][(preset,repetition,'common')]==scope['source_arms'][(preset,repetition,'full')]")
patch("all(d[k]==c[k] for k in ['phase','slot','kind'])", "all(d[k]==c[k] for k in ['preset','repetition','phase','slot','kind'])")
patch("paired.append({k:c[k] for k in ['phase','slot','kind']}", "paired.append({k:c[k] for k in ['preset','repetition','phase','slot','kind']}")
patch("findings=[{k:d[k] for k in ['captureMode','slot','kind']}", "findings=[{k:d[k] for k in ['preset','repetition','captureMode','slot','kind']}")
patch("status='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED' if is_pilot else 'SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED'",
      "status='SCOPED_ORDINARY_APPROVAL_REMAINDER_PILOT_VERIFIED' if is_pilot else 'SCOPED_ORDINARY_APPROVAL_REMAINDER_MEASURED'")
ast.parse(source)
verifier_path.write_text(source,encoding='utf8')
paths = [Path(__file__),prior_method_path,prior_report_path,Path(prior_report['matrix']['path']),
    Path(prior_matrix['pilot']['path']),policy_path,actor_path,verifier_path,prepared_path,original_verifier,
    Path(prior_method['originalActor']['path']),Path(prior_method['originalVerifier']['path']),
    ROOT/policy['originalProfile'],ROOT/policy['repairRecord'],ROOT/'scripts/engine/run-r17-ordinary-approval-timing.mjs']
method = dict(status='FROZEN_BEFORE_REMAINDER_PILOT',actor=str(actor_path),verifier=ref(verifier_path),
    prepared=ref(prepared_path),policy=ref(policy_path),originalProfile=prior_method['originalProfile'],
    originalActor=prior_method['originalActor'],originalVerifier=prior_method['originalVerifier'],
    projectedVerifierSource=ref(original_verifier),actorPatches=actor_patches,verifierPatches=patches,
    businessLoopSha256=prior_method['businessLoopSha256'],originalBusinessLoopIdentical=True,
    bindings={str(p):sha(p) for p in paths},qualification='NOT_RUN',formalAdmission=False)
method_path.write_text(json.dumps(method,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print(json.dumps(dict(method=str(method_path),actor=str(actor_path),verifier=str(verifier_path),policy=str(policy_path))))
