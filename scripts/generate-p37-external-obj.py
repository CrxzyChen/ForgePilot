"""Test-only third-party fixture production; not shipped or used by Studio."""
import hashlib
import importlib.metadata
import json
import logging
from pathlib import Path

import trimesh
from trimesh.exchange.obj import export_obj

ROOT = Path(__file__).resolve().parents[1] / 'artifacts/r6-external-models/9429648735279342b4c32b8745f7904196607379'
SOURCE = ROOT / 'Models/Lantern/glTF-Binary/Lantern.glb'
OUTPUT = ROOT / 'obj-trimesh-5.1.0'
EXPECTED = 'a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1'
assert hashlib.sha256(SOURCE.read_bytes()).hexdigest() == EXPECTED
assert trimesh.__version__ == '5.1.0'
# The optional SciPy acceleration is absent; Trimesh's CPU fallback is used.
logging.getLogger('trimesh').setLevel(logging.CRITICAL)

def produce():
    scene = trimesh.load_scene(SOURCE, process=False)
    assert len(scene.geometry) == 3
    obj, resources = export_obj(scene, include_normals=True, include_color=False,
                               include_texture=True, return_texture=True, write_texture=False)
    assert sum(line.startswith('o ') for line in obj.splitlines()) == 3
    return {'Lantern.obj': obj.encode('utf-8'), **resources}

files = produce()
again = produce()
assert files == again, 'Third-party export is not repeatable'
OUTPUT.mkdir(parents=True, exist_ok=True)
for name, content in files.items():
    assert Path(name).name == name and not any(c in name for c in '/\\:')
    target = OUTPUT / name
    if target.exists():
        assert target.read_bytes() == content, f'Existing fixture differs: {name}'
    else:
        target.write_bytes(content)
manifest = {
    'source': str(SOURCE), 'sourceSha256': EXPECTED,
    'upstreamRevision': '9429648735279342b4c32b8745f7904196607379',
    'upstreamLicense': 'CC0-1.0',
    'generator': {name: importlib.metadata.version(name) for name in ('trimesh', 'numpy', 'pillow')},
    'producerScriptSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    'preprocessing': ['Third-party scene transforms baked for OBJ',
                      'PBR converted by Trimesh to simple MTL/base-color texture',
                      'Normals exported using Trimesh CPU fallback without SciPy',
                      'This is a derived fixture, not an original upstream OBJ'],
    'repeatExportEqual': True,
    'files': [{'path': name, 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()}
              for name, content in sorted(files.items())],
}
(OUTPUT / 'fixture-provenance.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print(json.dumps(manifest))
