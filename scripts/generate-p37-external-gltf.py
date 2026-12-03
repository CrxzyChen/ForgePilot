"""Versioned third-party GLB/glTF fixtures; no ForgePilot geometry exporter."""
import hashlib
import json
import logging
import platform
from pathlib import Path
import numpy
import PIL
import trimesh
from trimesh.exchange.gltf import export_glb, export_gltf

assert trimesh.__version__ == '5.1.0'
assert numpy.__version__ == '2.5.3'
assert PIL.__version__ == '12.3.0'
logging.getLogger('trimesh').setLevel(logging.ERROR)
revision = '9429648735279342b4c32b8745f7904196607379'
cache = Path(__file__).resolve().parents[1] / 'artifacts/r6-external-models' / revision
source = cache / 'Models/Lantern/glTF-Binary/Lantern.glb'
source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
assert source_hash == 'a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1'
output = cache / 'lantern-trimesh-5.1.0'

def produce():
    scene = trimesh.load_scene(source, process=False)
    assert len(scene.geometry) == 3
    files = {'glb/Lantern.glb': export_glb(scene, include_normals=True)}
    for name, data in export_gltf(scene, include_normals=True).items():
        assert not Path(name).is_absolute() and '..' not in Path(name).parts
        files['gltf/' + name] = data
    return files

first, second = produce(), produce()
assert first == second, 'Third-party exports must be byte-identical on repetition'
for name, data in first.items():
    target = output / name
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        assert target.read_bytes() == data
    else:
        target.write_bytes(data)
provenance = {
    'upstream': 'Khronos glTF-Sample-Assets Lantern', 'revision': revision,
    'license': 'CC0-1.0', 'sourceSha256': source_hash,
    'producer': 'Trimesh', 'producerVersion': trimesh.__version__,
    'python': platform.python_version(), 'numpy': numpy.__version__, 'pillow': PIL.__version__,
    'sourceProducer': 'glTF Tools for Unity', 'sourceProducerVersion': None,
    'notes': ['Derived re-export, not the original upstream GLB/glTF',
              'Explicit normals exported using Trimesh CPU fallback without SciPy',
              'No manual geometry or ForgePilot exporter used'],
    'repeatExportEqual': True,
    'scriptSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    'files': {name: {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in first.items()},
}
(output / 'fixture-provenance.json').write_text(json.dumps(provenance, indent=2), encoding='utf8')
print(json.dumps(provenance))
