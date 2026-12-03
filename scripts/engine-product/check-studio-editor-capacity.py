"""Run the original complete desktop review scenarios against the N08 candidate."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, value): Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')

candidate_path = Path(sys.argv[1]).resolve(); candidate = read(candidate_path)
assert candidate['identity'] == 'engine-studio-memory-candidate/1'
assert candidate['status'] == 'PREPARED_NOT_RUN'
for p, h in {**candidate['sources'], **candidate['binaries'], **candidate['fixture']}.items(): assert sha(p) == h, p
out = Path(tempfile.mkdtemp(prefix='editor-capacity-method-', dir=ROOT/'artifacts/engine-product/N08'))
original_path = ROOT/'scripts/engine/check-r17-workbench-capacity.mjs'
original = original_path.read_text(encoding='utf8'); source = original; edits = []
old_binding = """const receipt=process.argv[2];assert(receipt,'Provide current verified resource UI build');
const source=readJson(receipt);assert.equal(source.status,'PASS');
for(const [p,h] of Object.entries({...source.hashes,...source.artifactHashes}))assert.equal(hashFile(p),h,p);
const fixture=readJson(Object.keys(source.artifactHashes).find(p=>p.endsWith('config.json')));"""
new_binding = """const receipt=process.argv[2];assert(receipt,'Provide current N08 prepared candidate');
const fixture=readJson(receipt);assert.equal(fixture.identity,'engine-studio-memory-candidate/1');assert.equal(fixture.status,'PREPARED_NOT_RUN');
const source={hashes:{...fixture.sources,...fixture.binaries,...fixture.fixture},artifactHashes:{}};
for(const [p,h] of Object.entries(source.hashes))assert.equal(hashFile(p),h,p);"""
for before, after in [
    ("'./evidence.ts'", json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri())),
    ("'../../studio/workspace/workspace-fingerprint.ts'", json.dumps((ROOT/'studio/workspace/workspace-fingerprint.ts').as_uri())),
    (old_binding, new_binding),
    ("'artifacts/engine-functional/r17-workbench-capacity'", "'artifacts/engine-product/N08/editor-capacity'"),
    ("'R17','r17-studio-ai-delivery/1','P88-01-workbench-capacity'", "'N08','engine-product-development/1','studio-editor-capacity'"),
    ("[process.argv[1],probe,profilePath,receipt,config,electron,process.execPath,", "[process.argv[1],probe,profilePath,receipt,config,electron,process.execPath," +
        ','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(), original_path,
            out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-EDITOR-CAPACITY.md']) + ',')]:
    assert source.count(before) == 1, before
    source = source.replace(before, after); edits.append(dict(before=before, after=after))
reverse = source
for edit in reversed(edits): reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
(out/'original-wrapper.mjs').write_text(original, encoding='utf8')
entry = out/'check.mjs'; entry.write_text(source, encoding='utf8')
write(out/'method.json', dict(identity='engine-studio-editor-capacity/1', original=str(original_path), originalSha256=sha(original_path),
    candidate=str(candidate_path), candidateSha256=sha(candidate_path), edits=edits, probeUnchanged=True,
    scope='Original three complete review journeys on current neutral mixed fixture; not frame/input/peak qualification'))
subprocess.run([candidate['node'], '--check', str(entry)], cwd=ROOT, check=True)
result = subprocess.run([candidate['node'], str(entry), str(candidate_path)], cwd=ROOT, capture_output=True, text=True, encoding='utf8')
write(out/'process.json', dict(exitCode=result.returncode, stdout=result.stdout, stderr=result.stderr))
print(result.stdout); print(result.stderr, file=sys.stderr)
print(json.dumps(dict(method=str(out/'method.json'), exitCode=result.returncode)))
sys.exit(result.returncode)
