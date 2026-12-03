"""Freeze the two unexecuted mixed sessions, retaining original actor/assertions."""
import ast
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
prepared = Path(sys.argv[1]).resolve()
out = prepared.parent
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))
manifest = read(prepared)
for p, h in (manifest['sources'] | manifest['copied'] | manifest['hashes']).items():
    assert sha(p) == h, p
schedule = [dict(preset='mixed', repetition=3, captureMode=m) for m in ['common', 'full']]
old_policy = ROOT / 'docs/testing/R17-PREVIEW-CLEANUP-REPLAY-v1.json'
policy = read(old_policy)
maps = []
for folder in ['main', 'changeset-preview-worker']:
    for p in (Path(manifest['applicationRoot']) / 'dist/electron' / folder).glob('*.map'):
        data = read(p)
        if any(s.endswith('/studio/workspace/changesets/preview-scratch.ts') for s in data['sources']):
            maps.append(ref(p))
assert len(maps) == 2
policy.update(identity='r17-current-mixed-capture-remainder/1', prepared=ref(prepared), schedule=schedule,
    compiledHelperMaps=maps, inherits=ref(old_policy),
    scope='ORIGINAL_UNEXECUTED_MIXED_REPETITION3_COMMON_FULL_CURRENT_BUILD_NOT_FULL18_OR_QUALIFICATION',
    limits=['Original actor business loop and full independent cell assertions retained.',
            'Two current mixed pilot sessions precede two complete 864-transaction sessions; original8warm/100measured per slot remain.',
            'Earlier interrupted/failed batches and repaired3d replay retained; never assembled as a uniform current18-session performance result.',
            'No workload reduction, timing-selected retry, system settings, installation, publication or active-client restart.'])
policy_path = out / 'contract.json'
policy_path.write_text(json.dumps(policy, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
actor_original = ROOT / 'scripts/engine/replay-r17-preview-cleanup.mjs'
source = actor_original.read_text(encoding='utf-8')
patches = []
def patch(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    patches.append(dict(before=before, after=after))
patch("const repairPolicyPath='docs/testing/R17-PREVIEW-CLEANUP-REPLAY-v1.json',repairPolicy=", 'const repairPolicyPath=' + json.dumps(str(policy_path)) + ',repairPolicy=')
patch("assert.deepEqual(jobs,[{preset:'3d',repetition:3,captureMode:'full'}]);", 'assert.deepEqual(jobs,' + json.dumps(schedule, separators=(',', ':')) + ');')
patch('assert.equal(pilot.coverage.forward,24);assert.equal(pilot.coverage.verifiedUndos,24);', 'assert.equal(pilot.coverage.cells,2);assert.equal(pilot.coverage.forward,48);assert.equal(pilot.coverage.verifiedUndos,48);')
patch("resolve('artifacts/engine-functional/r17-preview-cleanup-repair')", "resolve('artifacts/engine-functional/r17-current-mixed-remainder')")
patch('for(const p of inputs)bindings[p]=hashFile(p);',
      'inputs.push(' + ','.join(json.dumps(str(p)) for p in [out / 'method.json', out / 'verify.py', Path(__file__).resolve()]) + ');\nfor(const p of inputs)bindings[p]=hashFile(p);')
source = re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps((actor_original.parent / m.group(1)).resolve().as_uri()), source)
actor = out / 'collect.mjs'
actor.write_text(source, encoding='utf-8')
original_body = actor_original.read_text(encoding='utf-8').split('const delay=ms=>', 1)[1]
assert source.split('const delay=ms=>', 1)[1] == original_body
actor_patches = patches
verifier_original = ROOT / 'scripts/engine/verify-r17-preview-cleanup-replay.py'
source = verifier_original.read_text(encoding='utf-8')
patches = []
patch('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path(' + repr(str(ROOT)) + ')\nsys.path.insert(0,str(ROOT / "scripts/engine"))')
patch("assert matrix['identity'] == 'r17-preview-cleanup-replay/1'", "assert matrix['identity'] == 'r17-current-mixed-capture-remainder/1'")
patch("assert len(matrix['cells']) == 1", "assert len(matrix['cells']) == 2")
patch("assert policy['schedule'] == [{'preset': '3d', 'repetition': 3, 'captureMode': 'full'}]", "assert policy['schedule'] == " + repr(schedule))
patch("assert Path(driver['command'][1]).resolve() == ROOT / 'scripts/engine/replay-r17-preview-cleanup.mjs'", "assert Path(driver['command'][1]).resolve() == Path(" + repr(str(actor)) + ")")
patch("assert [r['id'] for r in output if 'id' in r] == ['3-3d-full']", "assert [r['id'] for r in output if 'id' in r] == ['3-mixed-common','3-mixed-full']")
patch("assert coverage['cells'] == coverage['fullCaptureCells'] == 1", "assert coverage['cells'] == 2 and coverage['fullCaptureCells'] == 1")
patch("assert coverage['commonOnlyCells'] == coverage['requiredSkips'] == 0", "assert coverage['commonOnlyCells'] == 1 and coverage['requiredSkips'] == 0")
patch("assert coverage['forward'] == coverage['verifiedUndos'] == (24 if is_pilot else 864)", "assert coverage['forward'] == coverage['verifiedUndos'] == (48 if is_pilot else 1728)")
patch("assert coverage['actions'] == (168 if is_pilot else 6048)", "assert coverage['actions'] == (336 if is_pilot else 12096)")
patch("assert coverage['pilotGroups'] == (56 if is_pilot else 0)", "assert coverage['pilotGroups'] == (112 if is_pilot else 0)")
patch("assert coverage['measuredGroups'] == (0 if is_pilot else 56)", "assert coverage['measuredGroups'] == (0 if is_pilot else 112)")
patch("limits='Only the failed3d/full journey on the repaired build. Original cell assertions remain unchanged; no common/full pairing, full matrix or whole performance qualification.'",
      "limits='Two original mixed repetition3 common/full journeys with current build. Original cell assertions unchanged; no full18-session or whole qualification.'")
anchor = "        bound(report['matrix'])"
pair_check = '''        common=scope['source_arms'][('mixed',3,'common')]
        full=scope['source_arms'][('mixed',3,'full')]
        assert common==full
        paired=[]
        for c in [d for d in scope['distributions'] if d['captureMode']=='common']:
            f=next(d for d in scope['distributions'] if d['captureMode']=='full' and all(d[k]==c[k] for k in ['preset','repetition','phase','slot','kind']))
            assert c['exactPaths']==f['exactPaths'] and c['cycleStratumCounts']==f['cycleStratumCounts']
            for endpoint,metric in c['metrics'].items():
                observed=f['metrics'][endpoint];assert observed['n']==metric['n']
                paired.append({k:c[k] for k in ['phase','slot','kind']}|dict(endpoint=endpoint,common=metric,full=observed,p95Difference=observed['p95']-metric['p95']))
        report['sourcePair']='EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'
        report['pairedDescriptiveMetrics']=paired
'''
patch(anchor, pair_check + anchor)
verifier = out / 'verify.py'
ast.parse(source)
verifier.write_text(source, encoding='utf-8')
method = dict(identity=policy['identity'], status='FROZEN_BEFORE_EXECUTION', policy=ref(policy_path), prepared=ref(prepared),
    originalActor=ref(actor_original), actor=ref(actor), actorPatches=actor_patches,
    originalVerifier=ref(verifier_original), verifier=ref(verifier), verifierPatches=patches,
    actorBusinessLoopByteIdentical=True, originalIndependentCellLoopUnchanged=True,
    scope=policy['scope'], qualification='NOT_RUN', formalAdmission=False)
method['preparer'] = ref(__file__)
(out / 'method.json').write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(prepared=str(prepared), actor=str(actor), verifier=str(verifier), contract=str(policy_path))))
