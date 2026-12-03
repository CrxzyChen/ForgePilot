"""Freeze existing product bytes and actual failing admission evidence before edits."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def sha(path):
    with (ROOT / path).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def read(path): return json.loads((ROOT / path).read_text(encoding='utf-8-sig'))
baseline_path = 'artifacts/engine-functional/R17/P88-01-changeset-admission/run-av6nF5/result.json'
baseline = read(baseline_path)
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert len(baseline['cases']) == len(baseline['failures']) == 3 and not baseline['skips'] and not baseline['changedInputs']
for p, h in {**baseline['hashes'], **baseline['artifactHashes']}.items(): assert sha(p) == h, p
observations = read(next(iter(baseline['artifactHashes'])))['observations']
assert len(observations) == 3
assert all(o['status'] == 'ACCEPTED' for p in observations for o in p['outcomes'])
changes = ['studio/workspace/changesets/index.ts', 'studio/workspace/studio-command-registry.ts', 'studio/workspace/changesets/preview-task.ts']
base = ROOT / 'artifacts/engine-functional/r17-changeset-admission-preparation'; base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
relative = str(out.relative_to(ROOT)).replace('\\', '/')
rows = []
for i, path in enumerate(changes):
    dest = out / f'{i}-before.ts'; shutil.copyfile(ROOT / path, dest)
    rows.append(dict(path=path, beforeSha256=sha(path), beforeSnapshot=str(dest.relative_to(ROOT)).replace('\\', '/')))
contract = 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json'
preparation = dict(identity='r17-changeset-admission-preparation/1', status='FROZEN_BEFORE_PRODUCT_EDITS', baseline=dict(receipt=baseline_path, receiptSha256=sha(baseline_path)), baselineObservedAccepted=6, contract=dict(receipt=contract, receiptSha256=sha(contract)), changes=rows, newProductPaths=['studio/workspace/changesets/proposal-admission.ts'], qualification='NOT_RUN', formalAdmission=False)
(out / 'preparation.json').write_text(json.dumps(preparation, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(preparation=relative+'/preparation.json', baseline=baseline['status'], accepted=6)))
