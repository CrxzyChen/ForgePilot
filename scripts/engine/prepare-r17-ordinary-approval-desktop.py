"""Derive a development-layout desktop from the identical current built bundles."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
path = Path(sys.argv[1]).resolve()
prior = read(path)
assert prior['status'] == 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY'
for p, h in (prior['sources'] | prior['copied'] | prior['hashes']).items():
    assert sha(p) == h, p
base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-isolation'
out = Path(tempfile.mkdtemp(prefix='desktop-', dir=base))
app = out / 'app'
app.mkdir()
original = Path(prior['applicationRoot'])
for name in ['assets', 'dist', 'schemas', 'sdk', 'target', 'templates', 'third-party']:
    shutil.copytree(original / name, app / name)
shutil.copyfile(original / 'package.json', app / 'package.json')
(app / 'bin').mkdir()
shutil.copyfile(original / 'bin/aigame-mcp.exe', app / 'bin/aigame-mcp.exe')
artifacts = {}
prior_artifacts = {str(Path(p).resolve()): h for p, h in prior['hashes'].items()}
for p in app.rglob('*'):
    if p.is_file():
        original_file = original / p.relative_to(app)
        assert sha(p) == prior_artifacts[str(original_file.resolve())]
        artifacts[str(p)] = sha(p)
result = dict(status=prior['status'], applicationRoot=str(app), runtimeExecutable=prior['runtimeExecutable'],
    sources=prior['sources'] | {str(Path(__file__)): sha(__file__), str(path): sha(path)},
    copied=prior['copied'] | prior['hashes'], hashes=artifacts,
    parentDelivery=dict(path=str(path), sha256=sha(path)),
    scope='Exact current compiled bundles copied without rebuilding or editing. Development Electron uses target/debug; the separate MCP delivery uses bin. Do not combine those native installation layouts in a development GUI.',
    preservedLayoutFailure=dict(path='artifacts/engine-functional/R17/P88-01-workbench-complete-review-ui/run-hwZ5Os/result.json',
        sha256=sha(ROOT / 'artifacts/engine-functional/R17/P88-01-workbench-complete-review-ui/run-hwZ5Os/result.json')),
    installed=False, activeClientReplaced=False, qualification='NOT_RUN', formalAdmission=False)
(out / 'prepared.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(prepared=str(out / 'prepared.json'))))
