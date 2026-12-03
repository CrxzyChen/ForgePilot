"""Bind the original direct-host assertions to current private runtime inputs."""
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
binding_path = BASE / 'build-binding.json'
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
for p, h in {**binding['sourceHashes'], **binding['binaries']}.items(): assert sha(p) == h, p
delivery_path = ROOT/'artifacts/engine-functional/R16/current-public-audio2-delivery/run-3A9bLo/result.json'
delivery = read(delivery_path)
assert delivery['status'] == 'PASS' and not delivery['failures'] and not delivery['skips']
for p, h in {**delivery['hashes'], **delivery['artifactHashes']}.items(): assert sha(ROOT/p) == h, p
source_project = str(Path(next(c['details']['package'] for c in delivery['cases'] if c['id'] == 'ordinary-project10-mixed-sdk-player15')).parent)
out = BASE/'direct-host-regression'
assert not out.exists(), 'ONE_SHOT_ALREADY_PREPARED'
(out/'current').mkdir(parents=True)
spec = dict(identity='r16-current-direct-host-regression/2', status='FROZEN_BEFORE_HOST_ACTORS', modes=['current'], sourceProject=source_project,
            source=str(ROOT/'studio/runtime-host/native-session-host.ts'), runtime=binding['runtime'], imageInspector=binding['player'], font=str(ROOT/'third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
            originalScript='scripts/engine/check-r16-current-host-header.ts', sourceContract='game-project/10', installedGameSdk='2.0.0-preview.10',
            claim='Execute all four original current-host cases: public mutation isolation, 5000 reused snapshot pairs with zero deep clones, ordered advance/checkpoint restore and exact native PID retirement. Operation counts are not RSS or latency qualification.',
            productSourceChanged=False, qualification='NOT_RUN', formalAdmission=False)
(out/'contract.json').write_text(json.dumps(spec, indent=2), encoding='utf8')
hashes = {**binding['sourceHashes'], **binding['binaries'], **{str(ROOT/p):h for p,h in delivery['hashes'].items()}, **{str(ROOT/p):h for p,h in delivery['artifactHashes'].items()}}
extra = [Path(__file__), binding_path, delivery_path, ROOT/spec['originalScript'], out/'contract.json', Path(shutil.which('node'))]
hashes.update({str(p.resolve()): sha(p) for p in extra})
(out/'bindings.json').write_text(json.dumps(hashes, indent=2), encoding='utf8')
print(json.dumps(dict(root=str(out), bindings=len(hashes), originalCases=4, qualification='NOT_RUN')))
