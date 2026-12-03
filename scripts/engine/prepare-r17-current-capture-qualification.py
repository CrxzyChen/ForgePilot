"""Prepare the original sixteen cells missing from the current source epoch."""
import ast
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-current-capture-qualification'
IDENTITY = 'r17-current-capture-qualification/1'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))


def save(p, value):
    p.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
old_prepared = ROOT / 'artifacts/engine-functional/r17-current-mixed-remainder/prepared-nnd0dhb1/prepared.json'
manifest = read(old_prepared)
for p, h in (manifest['sources'] | manifest['copied'] | manifest['hashes']).items():
    assert sha(p) == h, p
prepared = out / 'prepared.json'
prepared.write_bytes(old_prepared.read_bytes())
schedule = [dict(preset=p, repetition=r, captureMode=m)
            for r in [1, 2, 3] for p in ['2d', '3d', 'mixed']
            for m in (['common', 'full'] if r % 2 else ['full', 'common'])
            if (r, p) != (3, 'mixed')]
assert len(schedule) == 16
old_policy = ROOT / 'artifacts/engine-functional/r17-current-mixed-remainder/prepared-nnd0dhb1/contract.json'
policy = read(old_policy)
policy.update(identity=IDENTITY, prepared=ref(prepared), schedule=schedule,
    inherits=ref(old_policy), reusedCurrentCells=ref(ROOT / 'artifacts/engine-functional/r17-current-mixed-remainder/registration-mose2iij/record.json'),
    scope='ORIGINAL_REMAINING16_CELLS_CURRENT_SOURCE_EPOCH',
    limits=['Original actor business loop and independent per-cell assertions unchanged.',
            'Current mixed repetition3 pair is retained; no repeat of those two unchanged cells.',
            'Sixteen short pilots precede sixteen full cells; each full cell keeps8warm/100measured per slot.',
            'Historical failed/interrupted batches remain unchanged. No latency-selected retry, forcedGC or workload reduction.',
            'These are scoped semantic/display endpoints and shared/full observation comparisons, not physical input, memory or whole-round qualification.'])
policy_path = out / 'contract.json'
save(policy_path, policy)
derivations = []


def derive(original, target, patches, imports=False):
    before = original.read_text(encoding='utf8')
    after = before
    for a, b in patches:
        assert after.count(a) == 1, a
        after = after.replace(a, b)
    reverse = after
    for a, b in reversed(patches):
        assert reverse.count(b) == 1, b
        reverse = reverse.replace(b, a)
    assert reverse == before
    if imports:
        after = re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps((original.parent / m.group(1)).resolve().as_uri()), after)
    target.write_text(after, encoding='utf8')
    derivations.append(dict(original=ref(original), target=ref(target), patches=[dict(before=a, after=b) for a, b in patches], importsRelocated=imports))
    return after


actor_original = ROOT / 'scripts/engine/replay-r17-preview-cleanup.mjs'
actor = out / 'collect.mjs'
source = derive(actor_original, actor, [
    ("const repairPolicyPath='docs/testing/R17-PREVIEW-CLEANUP-REPLAY-v1.json',repairPolicy=", 'const repairPolicyPath=' + json.dumps(str(policy_path)) + ',repairPolicy='),
    ("assert.deepEqual(jobs,[{preset:'3d',repetition:3,captureMode:'full'}]);", 'assert.deepEqual(jobs,' + json.dumps(schedule, separators=(',', ':')) + ');'),
    ('assert.equal(pilot.coverage.forward,24);assert.equal(pilot.coverage.verifiedUndos,24);', 'assert.equal(pilot.coverage.cells,16);assert.equal(pilot.coverage.forward,384);assert.equal(pilot.coverage.verifiedUndos,384);'),
    ("resolve('artifacts/engine-functional/r17-preview-cleanup-repair')", 'resolve(' + json.dumps(str(BASE)) + ')'),
    ('for(const p of inputs)bindings[p]=hashFile(p);', 'inputs.push(' + ','.join(json.dumps(str(p)) for p in [out / 'method.json', out / 'verify.py', Path(__file__).resolve()]) + ');\nfor(const p of inputs)bindings[p]=hashFile(p);'),
], imports=True)
assert source.split('const delay=ms=>', 1)[1] == actor_original.read_text(encoding='utf8').split('const delay=ms=>', 1)[1]
verifier_original = ROOT / 'scripts/engine/verify-r17-preview-cleanup-replay.py'
verifier = out / 'verify.py'
ids = [str(c['repetition']) + '-' + c['preset'] + '-' + c['captureMode'] for c in schedule]
pair_check = '''        paired=[]
        for preset,repetition in sorted({(c['preset'],c['repetition']) for c in policy['schedule']}):
            assert scope['source_arms'][(preset,repetition,'common')]==scope['source_arms'][(preset,repetition,'full')]
            for c in [d for d in scope['distributions'] if d['captureMode']=='common' and d['preset']==preset and d['repetition']==repetition]:
                f=next(d for d in scope['distributions'] if d['captureMode']=='full' and all(d[k]==c[k] for k in ['preset','repetition','phase','slot','kind']))
                assert c['exactPaths']==f['exactPaths'] and c['cycleStratumCounts']==f['cycleStratumCounts']
                for endpoint,metric in c['metrics'].items():
                    observed=f['metrics'][endpoint];assert observed['n']==metric['n']
                    paired.append({k:c[k] for k in ['preset','repetition','phase','slot','kind']}|dict(endpoint=endpoint,common=metric,full=observed,p95Difference=observed['p95']-metric['p95']))
        report['sourcePairs']='EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'
        report['pairedDescriptiveMetrics']=paired
'''
v = derive(verifier_original, verifier, [
    ('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path(' + repr(str(ROOT)) + ')\nsys.path.insert(0,str(ROOT / "scripts/engine"))'),
    ("assert matrix['identity'] == 'r17-preview-cleanup-replay/1'", "assert matrix['identity'] == " + repr(IDENTITY)),
    ("assert len(matrix['cells']) == 1", "assert len(matrix['cells']) == 16"),
    ("assert policy['schedule'] == [{'preset': '3d', 'repetition': 3, 'captureMode': 'full'}]", 'assert policy[\'schedule\'] == ' + repr(schedule)),
    ("assert Path(driver['command'][1]).resolve() == ROOT / 'scripts/engine/replay-r17-preview-cleanup.mjs'", 'assert Path(driver[\'command\'][1]).resolve() == Path(' + repr(str(actor)) + ')'),
    ("assert [r['id'] for r in output if 'id' in r] == ['3-3d-full']", "assert [r['id'] for r in output if 'id' in r] == " + repr(ids)),
    ("assert coverage['cells'] == coverage['fullCaptureCells'] == 1", "assert coverage['cells'] == 16 and coverage['fullCaptureCells'] == 8"),
    ("assert coverage['commonOnlyCells'] == coverage['requiredSkips'] == 0", "assert coverage['commonOnlyCells'] == 8 and coverage['requiredSkips'] == 0"),
    ("assert coverage['forward'] == coverage['verifiedUndos'] == (24 if is_pilot else 864)", "assert coverage['forward'] == coverage['verifiedUndos'] == (384 if is_pilot else 13824)"),
    ("assert coverage['actions'] == (168 if is_pilot else 6048)", "assert coverage['actions'] == (2688 if is_pilot else 96768)"),
    ("assert coverage['pilotGroups'] == (56 if is_pilot else 0)", "assert coverage['pilotGroups'] == (896 if is_pilot else 0)"),
    ("assert coverage['measuredGroups'] == (0 if is_pilot else 56)", "assert coverage['measuredGroups'] == (0 if is_pilot else 896)"),
    ('        bound(report[\'matrix\'])', pair_check + '        bound(report[\'matrix\'])'),
    ("limits='Only the failed3d/full journey on the repaired build. Original cell assertions remain unchanged; no common/full pairing, full matrix or whole performance qualification.'", "limits='Sixteen original cells on the current source epoch. Pair comparisons are descriptive; shared observer cost, bounded memory and whole-round qualification remain separate.'"),
])
ast.parse(v)
driver_original = ROOT / 'scripts/engine/run-r17-current-mixed-remainder.mjs'
driver = out / 'run.mjs'
derive(driver_original, driver, [
    ("'r17-current-mixed-capture-remainder/1'", repr(IDENTITY)),
    ("resolve('artifacts/engine-functional/r17-current-mixed-remainder')", 'resolve(' + json.dumps(str(BASE)) + ')'),
], imports=True)
save(out / 'method.json', dict(identity=IDENTITY, status='FROZEN_BEFORE_EXECUTION',
    policy=ref(policy_path), prepared=ref(prepared), originalActor=ref(actor_original), actor=ref(actor),
    originalVerifier=ref(verifier_original), verifier=ref(verifier), preparer=ref(__file__), driver=ref(driver),
    derivations=derivations, actorBusinessLoopByteIdentical=True,
    originalIndependentCellLoopUnchanged=True, qualification='NOT_RUN', formalAdmission=False))
print(json.dumps(dict(prepared=str(prepared), driver=str(driver), actor=str(actor), verifier=str(verifier), cells=len(schedule))))
