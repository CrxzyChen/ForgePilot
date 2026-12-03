"""Project only collector setup; retain the entire existing business loop."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p):
    p = Path(p).resolve()
    return dict(path=str(p), sha256=sha(p))
policy_path = ROOT / 'docs/testing/R17-ORDINARY-APPROVAL-TIMING-v1.json'
policy = read(policy_path)
assert policy['status'] == 'FROZEN_BEFORE_CURRENT_MEASUREMENT'
prepared_path = (ROOT / policy['prepared']).resolve()
prepared = read(prepared_path)
assert prepared['status'] == 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY'
for p, h in (prepared['sources'] | prepared['copied'] | prepared['hashes']).items():
    assert sha(p) == h, p
repair = read(ROOT / policy['repairRecord'])
assert repair['status'] == 'SCOPED_ORDINARY_APPROVAL_ISOLATION_VERIFIED'
assert repair['privateDelivery'] == ref(prepared_path)
base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-timing'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
original = ROOT / policy['originalActor']
source = original.read_text(encoding='utf8')
imports = source.split('const mode=', 1)[0]
body = 'const delay=' + source.split('const delay=', 1)[1]
setup = r'''
const mode=process.argv[2],authoringRendererTiming=authoringRendererTimingV2;
assert(['pilot','full'].includes(mode));
const methodPath=METHOD_PATH,method=readJson(methodPath),policyPath=POLICY_PATH,policy=readJson(policyPath);
for(const[p,h]of Object.entries(method.bindings))assert.equal(hashFile(p),h,p);
const preparedPath=resolve(process.argv[3]),prepared=readJson(preparedPath);
assert.deepEqual({path:preparedPath,sha256:hashFile(preparedPath)},method.prepared);
const profilePath=policy.originalProfile,profile=readJson(profilePath),observerPath=profile.observerContract,observer=readJson(observerPath),fixture=readJson(profile.fixture);
const expectedForward=mode==='pilot'?24:864,expectedActions=expectedForward*7,jobs=policy.schedule;
assert.equal(profile.warmCycles,8);assert.equal(profile.measuredCycles,100);
const bindings={...prepared.sources,...prepared.copied,...prepared.hashes,...method.bindings,[methodPath]:hashFile(methodPath)};
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const inputs=[process.argv[1],methodPath,policyPath,preparedPath,profilePath,'scripts/engine/reference-machine.ts','scripts/r10/architecture-inventory.ts','node_modules/electron/package.json','scripts/engine/r17-authoring-capture-pair-main-v3.mjs','scripts/engine/r17-authoring-delivery-preload.cjs','scripts/engine/r17-authoring-renderer-timing.mjs','scripts/engine/r17-authoring-renderer-timing-v2.mjs','scripts/engine/r17-authoring-fixture-v5.ts','scripts/engine/evidence.ts',observerPath,observer.profile,profile.fixture,profile.referenceProfile,'scripts/engine/r17-authoring-stored-receipt.mjs','scripts/engine/r17_authoring_source_oracle.py','scripts/engine/r17_authoring_pair_source_oracle.py',process.execPath,prepared.runtimeExecutable];
for(const p of inputs)bindings[p]=hashFile(p);
let pilotPath=null;
if(mode==='full'){
 assert(process.argv[4]);pilotPath=resolve(process.argv[4]);const pilot=readJson(pilotPath);
 assert.equal(pilot.status,'SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED');assert.equal(pilot.coverage.forward,48);assert.equal(pilot.coverage.verifiedUndos,48);assert.equal(pilot.coverage.requiredSkips,0);
 assert.deepEqual(pilot.prepared,method.prepared);assert.deepEqual(pilot.policy,method.policy);
 for(const r of[pilot.matrix,pilot.verifier,pilot.driverExit])assert.equal(hashFile(r.path),r.sha256);
 const pm=readJson(pilot.matrix.path);assert.deepEqual(pm.changedInputs,[]);assert.deepEqual(pm.bindings,bindings);
 for(const[p,h]of Object.entries(pm.artifacts))assert.equal(hashFile(p),h,p);
}
const base=resolve('artifacts/engine-functional/r17-ordinary-approval-timing');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,mode==='pilot'?'pilot-':'measure-'));
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const sources={};for(const p of inputs.filter(p=>/\.(?:json|mjs|cjs|ts|py)$/u.test(p))){const target=join(out,'sources',relative(process.cwd(),resolve(p)));mkdirSync(dirname(target),{recursive:true});copyFileSync(p,target);sources[p]={path:target,sha256:hashFile(target)};}
const matrix={identity:policy.identity,status:'RUNNING',mode:mode==='pilot'?'PILOT':'FULL_PER_SLOT_PAIR',scope:policy.scope,method:{path:methodPath,sha256:hashFile(methodPath)},policy:method.policy,profile:method.originalProfile,prepared:method.prepared,pilot:pilotPath?{path:pilotPath,sha256:hashFile(pilotPath)}:null,hardware:referenceMachine(),versions:{node:process.versions,electron:readJson('node_modules/electron/package.json').version},cells:[],bindings,sources,qualification:'NOT_RUN',formalAdmission:false};write(join(out,'result.json'),matrix);console.log(JSON.stringify({matrix:out,totalCells:jobs.length}));
'''.replace('METHOD_PATH', json.dumps(str(out / 'method.json'))).replace('POLICY_PATH', json.dumps(str(policy_path)))
projected = imports + setup + body
projected = re.sub(r"from '([.][^']+)'", lambda m: 'from ' + json.dumps((original.parent / m.group(1)).resolve().as_uri()), projected)
assert projected.split('const delay=', 1)[1] == source.split('const delay=', 1)[1]
actor = out / 'collect.mjs'
actor.write_text(projected, encoding='utf8')
paths = [Path(__file__), policy_path, prepared_path, original, actor, ROOT / policy['originalVerifier'], ROOT / policy['originalProfile'],
         ROOT / policy['repairRecord'], ROOT / 'scripts/engine/verify-r17-ordinary-approval-timing.py', ROOT / 'scripts/engine/run-r17-ordinary-approval-timing.mjs']
method = dict(status='FROZEN_BEFORE_PILOT', actor=str(actor), prepared=ref(prepared_path), policy=ref(policy_path), originalProfile=ref(ROOT / policy['originalProfile']),
    originalActor=ref(original), originalVerifier=ref(ROOT / policy['originalVerifier']),
    businessLoopSha256=hashlib.sha256(body.encode()).hexdigest(), originalBusinessLoopIdentical=True,
    bindings={str(p):sha(p) for p in paths}, qualification='NOT_RUN', formalAdmission=False)
(out / 'method.json').write_text(json.dumps(method, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(method=str(out / 'method.json'), actor=str(actor), prepared=str(prepared_path))))
