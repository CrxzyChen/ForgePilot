"""Retain every existing 4200-presentation assertion for the new Player binary."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
source = root/'scripts/engine/check-r18-player-profile-window.py'
contract = root/'docs/development/contracts/N08-PLAYER-ENGINE-PROFILE.json'
for row in read(contract)['sources']:
    assert sha(root/row['path']) == row['sha256']
original = source.read_text(encoding='utf8')
edits = [
    ('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(root))+')'),
    ("ROOT/'artifacts/engine-functional/r18-player-profile-window'", "ROOT/'artifacts/engine-product/N08'"),
]
code = original
for before, after in edits:
    assert code.count(before) == 1
    code = code.replace(before, after)
driver = base/'frame-compatibility.py'
driver.write_text(code, encoding='utf8')
method = base/'frame-compatibility-method.json'
method.write_text(json.dumps(dict(source=str(source), sourceSha256=sha(source),
                                 generatedSha256=sha(driver), edits=edits,
                                 originalBehaviorAssertionsUnchanged=True), indent=2), encoding='utf8')
binding_path = base/'build-binding.json'
binding = read(binding_path)
for p in [source, contract, driver, method, Path(__file__).resolve()]:
    binding['protectedHashes'][str(p)] = sha(p)
binding_path.write_text(json.dumps(binding, indent=2)+'\n', encoding='utf8')
result = subprocess.run([sys.executable, str(driver), str(base)], cwd=root,
                        creationflags=subprocess.CREATE_NO_WINDOW)
sys.exit(result.returncode)
