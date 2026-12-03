"""Refresh the complete original six-window entry comparison on current Player."""
import hashlib
import json
from pathlib import Path
import runpy
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-player-entry'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256((ROOT / p).read_bytes()).hexdigest()
host_path = 'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
host = read(host_path)
assert host['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
for path, digest in (host['sourceHashes'] | host['binaries'] | host['protectedHashes']).items():
    assert sha(path) == digest, path
authority = 'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY-V2.json'
policy = read(authority)
policy.update(originalGate='artifacts/engine-functional/R16/current-mixed-player-dpi150-input-journey/run-urO3Xq/result.json',
              binarySha256=sha(host['player']), currentSourceAuthority=authority,
              currentExecution='All six current binary parents newly executed. Preserve historical V1/V2 recordings without source readmission or first-pair reuse.')
contract = out / 'contract.json'
contract.write_text(json.dumps(policy, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
original = ROOT / 'scripts/engine/check-r16-p86-player-counter-entry.py'
source = original.read_text(encoding='utf-8')
patches = []


def patch(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    patches.append(dict(original=before, replacement=after))


patch('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path(' + repr(str(ROOT)) + ')')
patch("BASE = ROOT/'artifacts/engine-functional/r16-p86-player-counter-entry'", 'BASE = Path(' + repr(str(BASE)) + ')')
patch("CONTRACT = 'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY.json'", 'CONTRACT = ' + repr(str(contract)))
patch("    binary = ROOT/'target/release/ai-game-player.exe'", '    binary = Path(' + repr(host['player']) + ')')
old_collection = read('artifacts/engine-functional/r16-p86-player-counter-entry/run-90v0jkkj/result.json')
old_method = read(old_collection['method'])
# Exactly the already frozen semantic changes: bounded pending samples remain in
# both ledgers; every accepted authoritative input must commit exactly once.
for old_patch in old_method['collectorPatches']:
    if old_patch['original'].startswith(('    decisions = ', '                decisions=decisions,', '                        sameControlledPostedEvents=')):
        patch(old_patch['original'], old_patch['replacement'])
assert len(patches) == 7
collector = out / 'collect.py'
compile(source, str(collector), 'exec')
collector.write_text(source, encoding='utf-8')
method_path = runpy.run_path(str(collector))['prepare']()
method = read(method_path)
method.update(originalCollector=str(original), originalCollectorSha256=sha(original),
              generatedCollector=str(collector), generatedCollectorSha256=sha(collector),
              collectorPatches=patches, previousResult=policy['firstResult'],
              reusedRealFirstPair=False, remainingPhysicalPairs=[0, 1, 2])
audit_original = ROOT / 'scripts/engine/check-r16-p86-player-counter-entry-evidence.py'
audit = audit_original.read_text(encoding='utf-8')
audit_patches = [
    ('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path(' + repr(str(ROOT)) + ')'),
    ("BASE = ROOT/'artifacts/engine-functional/r16-p86-player-counter-entry'", 'BASE = Path(' + repr(str(BASE)) + ')'),
    ("assert group.get('reused',False) == (repetition == 0)", "assert group.get('reused',False) is False"),
    ('physicalParentsReused=2,', 'physicalParentsReused=0,'),
    ('physicalParentsNew=4,', 'physicalParentsNew=6,'),
]
for before, after in audit_patches:
    assert audit.count(before) == 1, before
    audit = audit.replace(before, after)
audit_path = out / 'audit.py'
audit_path.write_text(audit, encoding='utf-8')
method['currentAuditAdaptation'] = dict(original=str(audit_original), generated=str(audit_path),
    patches=[dict(before=a, after=b) for a, b in audit_patches], scope='Only current location and six newly executed parents; all original raw checks and sixteen rejection controls retained.')
for p in [Path(__file__), collector, host_path, authority, old_collection['method'], audit_original, audit_path]:
    method['hashes'][str((ROOT / p).resolve())] = sha(p)
method_path.write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
index = dict(identity='r16-current-player-entry/1', status='FROZEN_BEFORE_EXECUTION', method=str(method_path),
             collector=str(collector), audit=str(audit_path), qualification='NOT_RUN', formalAdmission=False)
(out / 'index.json').write_text(json.dumps(index, indent=2) + '\n', encoding='utf-8')
print(json.dumps(index))
