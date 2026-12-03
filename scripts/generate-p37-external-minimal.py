"""Third-party producer for minimal format fixtures; not a Studio dependency."""
import hashlib
import json
import platform
from pathlib import Path
import trimesh
import numpy
import PIL

assert trimesh.__version__ == '5.1.0'
assert numpy.__version__ == '2.5.3'
assert PIL.__version__ == '12.3.0'
root = Path(__file__).resolve().parents[1] / 'artifacts/p37-fixture-generation/minimal-box-trimesh-5.1.0'
root.mkdir(parents=True, exist_ok=True)

def produce():
    mesh = trimesh.creation.box(extents=[1.0, 2.0, 3.0])
    scene = trimesh.Scene(mesh)
    files = {'minimal.glb': scene.export(file_type='glb'),
             'minimal.obj': mesh.export(file_type='obj', include_color=False).encode('utf8')}
    for name, data in scene.export(file_type='gltf').items():
        files['gltf/' + name] = data
    return files

first, second = produce(), produce()
assert first == second, 'Producer exports must be deterministic'
for name, data in first.items():
    path = root / name
    path.parent.mkdir(exist_ok=True)
    if path.exists():
        assert path.read_bytes() == data
    else:
        path.write_bytes(data)
manifest = {
    'producer': 'Trimesh', 'version': trimesh.__version__,
    'python': platform.python_version(), 'numpy': numpy.__version__, 'pillow': PIL.__version__,
    'geometry': 'procedural rectangular box 1 x 2 x 3 meters, generated solely by Trimesh',
    'license': 'CC0-1.0: this project dedicates the generated primitive fixture data to the public domain',
    'repeatExportEqual': True,
    'files': {name: {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in first.items()},
    'exclusions': ['not an upstream artist-authored asset', 'does not prove textured multipart compatibility'],
}
manifest['scriptSha256'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
(root / 'fixture-provenance.json').write_text(json.dumps(manifest, indent=2), encoding='utf8')
print(json.dumps(manifest))
