"""Reuse original presentation/GPU assertions; native4200 is a separate fixed run."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
source = root/'scripts/engine/check-r18-player-profile-window.py'
code = source.read_text(encoding='utf-8')
patches = [
    ('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(root))+')'),
    ("ROOT/'artifacts/engine-functional/r18-player-profile-window'", "ROOT/'artifacts/engine-product/N08'"),
    ('summary = verify(smoke[0], events)', '''summary = verify(smoke[0], events)
        assert summary['physicalSurfaceDimensions'] == [(1280,720)]
        assert smoke[0]['nativeUi']['viewport'] == [1280,720] and smoke[0]['nativeUi']['dpi'] == 1
        write(out/'native-window.json',smoke[0])
        assert not psutil.pid_exists(child.pid) or psutil.Process(child.pid).create_time()!=read(out/'started.json')['birth']
        summary['processRetired']=True'''),
]
for old, new in patches:
    assert code.count(old) == 1, old
    code = code.replace(old,new)
generated = base/'same-load-collect.py'
generated.write_text(code,encoding='utf-8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
method = base/'same-load-method.json'
method.write_text(json.dumps(dict(source=str(source),sourceSha256=sha(source),patches=patches,
    generated=str(generated),generatedSha256=sha(generated),qualification='NOT_RUN'),indent=2),encoding='utf-8')
bindingpath = base/'build-binding.json'
binding = json.loads(bindingpath.read_text(encoding='utf-8'))
for p in [source,generated,method,Path(__file__).resolve(),root/'docs/development/contracts/N08-SAME-LOAD-COMPARISON.json']:
    binding['protectedHashes'][str(p)] = sha(p)
bindingpath.write_text(json.dumps(binding,indent=2),encoding='utf-8')
if '--prepare-only' in sys.argv:
    print(json.dumps(dict(status='PREPARED_NOT_RUN',generated=str(generated))))
    sys.exit(0)
result = subprocess.run([sys.executable,str(generated),str(base)],cwd=root,creationflags=subprocess.CREATE_NO_WINDOW)
sys.exit(result.returncode)
