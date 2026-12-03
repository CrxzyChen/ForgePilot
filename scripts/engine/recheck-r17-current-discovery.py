"""Reuse the original discovery assertions with current runs and an unchanged policy receipt."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(Path(p).resolve()), sha256=sha(p))

base = ROOT/'artifacts/engine-functional/r17-current-authoring-closeout'
out = Path(tempfile.mkdtemp(prefix='discovery-review-', dir=base))
original = ROOT/'scripts/engine/record-r17-discovery-revision.py'
source = original.read_text(encoding='utf8')
replacements = {
    'docs/testing/R17-DISCOVERY-REVISION-v1.json': str(base/'prepared-qUXDfN/discovery-profile.json').replace('\\', '/'),
    'artifacts/engine-functional/R17/discovery-revision/run-4KFy2j/result.json': 'artifacts/engine-functional/R17/discovery-revision/run-1zI3T8/result.json',
    'artifacts/engine-functional/r17-discovery-revision/run-3iTQHY/observations.json': 'artifacts/engine-functional/r17-discovery-revision/run-2VrwyE/observations.json',
    'artifacts/r10-capability-acceptance-execution-v3/run-CMhNFv': 'artifacts/r10-capability-acceptance-execution-v3/run-C20jb1',
    'artifacts/development-policy-T6jGiQ': 'artifacts/development-policy-GSZ9sQ',
    "observedToolChunk='d8d44a'": "receiptReuse='UNCHANGED_POLICY_ACTOR_AND_AUTHORITY_INPUTS'",
    'Post-execution hashes; no pre/post source-stability claim for this standalone original actor. Original assertions and durable malformed authority state inspected.': 'Reused original executed policy receipt after exact actor and authority-input hash comparison; no new policy execution claimed. Current discovery and SDK producer ran separately.',
}
for before, after in replacements.items():
    assert source.count(before) == 1, before
    source = source.replace(before, after)
old = ROOT/'artifacts/engine-functional/r17-discovery-revision/record-mgzvuwzn/record.json'
receipt_path = ROOT/read(old)['currentRunSelection']['executions']
receipt = read(receipt_path)
assert receipt['checks'][1]['exitCode'] == 0
policy = json.loads(Path(receipt['checks'][1]['stdout']).read_text(encoding='utf8'))
assert policy['passed'] and Path(policy['root']).resolve() == (ROOT/'artifacts/development-policy-GSZ9sQ').resolve()
bindings = {str(p.resolve()): sha(p) for p in [Path(__file__), original, old, receipt_path, Path(receipt['checks'][1]['stdout']), Path(receipt['checks'][1]['stderr'])]}
for p in ['scripts/check-development-policy-store.ts', 'studio/settings/development-policy-service.ts', 'studio/workspace/goal-change-authorization.ts']:
    assert sha(ROOT/p) == receipt['hashes'][p]
    bindings[str(ROOT/p)] = receipt['hashes'][p]
actor = out/'original-discovery-assertions.py'; actor.write_text(source, encoding='utf8')
method = dict(identity='r17-current-discovery-assertion-adapter/1', original=ref(original), actor=ref(actor), replacements=replacements, bindings=bindings,
              scope='Only selected artifact paths and policy-receipt provenance changed. All original assertions, fourteen SDK execution control states, nine explicit input bindings, raw wire parity and six corruption controls are retained.', qualification='NOT_RUN', formalAdmission=False)
(out/'method.json').write_text(json.dumps(method, indent=2)+'\n', encoding='utf8')
run = subprocess.run([sys.executable, '-X', 'utf8', str(actor)], cwd=ROOT, capture_output=True, text=True, encoding='utf8')
(out/'stdout.txt').write_text(run.stdout, encoding='utf8'); (out/'stderr.txt').write_text(run.stderr, encoding='utf8')
(out/'execution.json').write_text(json.dumps(dict(command=[sys.executable, '-X', 'utf8', str(actor)], exitCode=run.returncode, actor=ref(actor), stdout=ref(out/'stdout.txt'), stderr=ref(out/'stderr.txt')), indent=2)+'\n', encoding='utf8')
print(run.stdout, end=''); print(run.stderr, end='', file=sys.stderr)
assert run.returncode == 0
record = json.loads(run.stdout.strip().splitlines()[-1])
(out/'selection.json').write_text(json.dumps(dict(record=record, method=ref(out/'method.json'), execution=ref(out/'execution.json')), indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(selection=str(out/'selection.json'))))
