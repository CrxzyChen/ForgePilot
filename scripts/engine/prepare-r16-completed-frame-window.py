"""Prepare an isolated longer control without changing the consumed capture."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import uuid

root = Path(__file__).resolve().parents[2]
previous = root / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/capture-request.json'
old = json.loads(previous.read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


for label, expected in old['hashes'].items():
    assert sha(label) == expected, label
baseline = root / 'artifacts/engine-functional/r16-studio-frame-pipeline/run-5qn7rmg5/result.json'
pipeline = json.loads(baseline.read_text())
assert pipeline['completeStates']['STATE_PRESENTED_ALL'] == 597
for label, expected in pipeline['hashes'].items():
    assert sha(label) == expected, label
source = Path(old['entry']).read_bytes()
before, after = b"sample('measured',600,600)", b"sample('measured',720,720)"
assert source.count(before) == 1
candidate = source.replace(before, after)
assert candidate.replace(after, before) == source
out = Path(tempfile.mkdtemp(prefix='frame-window-', dir=previous.parent.parent))
control = out / 'wpr-control'
control.mkdir()
config = json.loads(Path(old['config']).read_text())
project = out / 'project'
shutil.copytree(config['root'], project, ignore=lambda path, names: ['local'] if Path(path).name == '.aigame' and 'local' in names else [])
nonce = uuid.uuid4().hex
config.update(out=str(out), root=str(project), wprControl=str(control), wprNonce=nonce)
(out / 'config.json').write_text(json.dumps(config, indent=2), encoding='utf8')
(out / 'probe.mjs').write_bytes(candidate)
(out / 'exact-probe-delta.json').write_text(json.dumps({'before': before.decode(), 'after': after.decode(),
    'originalProbeSha256': sha(old['entry']), 'candidateProbeSha256': sha(out / 'probe.mjs'),
    'completeFrameRequirement': 600, 'controlOnly': True}, indent=2), encoding='utf8')
extras = [Path(__file__), root / 'docs/testing/R16-COMPLETED-FRAME-WINDOW.json', previous, baseline,
          previous.parent / 'result.json', out / 'config.json', out / 'probe.mjs', out / 'exact-probe-delta.json',
          *(p for p in project.rglob('*') if p.is_file())]
hashes = {**old['hashes'], **{str(p.resolve()): sha(p) for p in extras}}
request = {**old, 'nonce': nonce, 'control': str(control), 'config': str(out / 'config.json'),
           'entry': str(out / 'probe.mjs'), 'hashes': hashes, 'qualification': 'NOT_RUN',
           'scope': 'Completed-frame-window ordinary control. No privileged launcher supplied;actual recording NOT_RUN.'}
path = out / 'capture-request.json'
path.write_text(json.dumps(request, indent=2), encoding='utf8')
(out / 'preparation.json').write_text(json.dumps({'identity': 'r16-completed-frame-window/1',
    'status': 'PREPARED_CONTROL_NOT_RUN', 'request': str(path), 'previous': str(previous),
    'requestSha256': sha(path), 'bindings': len(hashes), 'completeFrameRequirement': 600,
    'probeDelta': 'single600/600to720/720sample invocation;all other source bytes identical'}, indent=2), encoding='utf8')
print(json.dumps({'request': str(path), 'bindings': len(hashes), 'status': 'PREPARED_CONTROL_NOT_RUN'}))
