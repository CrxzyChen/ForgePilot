"""Run existing GPU assertions unchanged against the newly bound test executable."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
prior = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


record = read(prior)
assert record['status'] == 'PASS' and len(record['binaries']) == 1
binary, digest = next(iter(record['binaries'].items()))
assert sha(binary) == digest
out = Path(tempfile.mkdtemp(prefix='regression-', dir=ROOT / 'artifacts/engine-functional/r17-mesh-upload-events'))
hashes = {str(prior): sha(prior), str(Path(__file__)): sha(__file__), **record['hashes']}
source = ROOT / 'artifacts/engine-functional/r15-material-image-after/run-SXbaSt'
snapshot = source / 'actual-sdk-snapshots.json'
copied = out / 'material-fixture'
copied.mkdir()
for src, dest in [(snapshot, copied / 'snapshots.json'), *[(source / 'material-image-source/assets' / name, copied / 'assets' / name) for name in ['plane.glb', 'normal.png', 'mr.png', 'mask.png']]]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)
    assert sha(src) == sha(dest)
    hashes[str(src)] = sha(src)
    hashes[str(dest)] = sha(dest)
for p, h in hashes.items():
    assert sha(p) == h, p
env = {**os.environ, 'AIGAME_R15_MATERIAL_IMAGE_ROOT': str(copied),
       'AIGAME_R15_MATERIAL_IMAGE_SNAPSHOTS': str(copied / 'snapshots.json'),
       'AIGAME_STATIC_RESOURCE_ARTIFACTS': str(out)}
names = ['native_mesh_instances::tests::unchanged_mesh_output_has_zero_hot_uploads_and_shared_shadow_buffer',
         'native_material_images::tests::actual_source_data_images_sample_linear_and_scalar_updates_reuse_material_bindings',
         'static_upload_events::tests::static_upload_actual_gpu_cold_warm_shared_revision_failure_and_device',
         'material_data_binding::tests::native_occlusion_affects_only_ambient',
         'static_glb::tests::embedded_image_gpu_residency']
cases, error = [], None
try:
    for name in names:
        command = [binary, name, '--ignored', '--exact', '--test-threads=1', '--nocapture']
        run = subprocess.run(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)
        log = out / (name.split('::')[0] + '.log')
        log.write_bytes(run.stdout)
        text = run.stdout.decode('utf8', errors='replace')
        passed = run.returncode == 0 and '1 passed; 0 failed; 0 ignored' in text
        cases.append({'name': name, 'status': 'PASS' if passed else 'FAIL', 'command': command, 'exitCode': run.returncode, 'log': str(log), 'sha256': sha(log)})
        assert passed, text[-5000:]
except Exception:
    error = traceback.format_exc()
changed = [p for p, h in hashes.items() if sha(p) != h]
status = 'PASS' if not error and not changed and len(cases) == len(names) else 'FAIL'
result = {'identity': 'r17-mesh-upload-regressions/1', 'status': status, 'cases': cases,
          'hashes': hashes, 'changedInputs': changed, 'error': error,
          'binary': {'path': binary, 'sha256': digest},
          'artifacts': {str(p): sha(p) for p in out.rglob('*') if p.is_file()},
          'scope': 'UNCHANGED_GPU_TESTS_PRIVATE_NEUTRAL_IMAGE_COPIES_NOT_HISTORICAL_PROJECT_ADMISSION',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'record': str(out / 'result.json'), 'status': status, 'cases': len(cases), 'error': error}))
sys.exit(status != 'PASS')
