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
out = Path(tempfile.mkdtemp(prefix='regression-', dir=ROOT / 'artifacts/engine-functional/r17-frame-upload-events'))
hashes = {str(prior): sha(prior), str(Path(__file__)): sha(__file__), **record['hashes']}
fixture=Path(sys.argv[2]).resolve()
for p in fixture.parent.rglob('*'):
    if p.is_file():hashes[str(p)]=sha(p)
for p,h in hashes.items():assert sha(p)==h,p
env={**os.environ,'AIGAME_CONTROLLER_GPU_FIXTURE':str(fixture)}
names=['controller_upload_events::tests::controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity',
       'static_upload_events::tests::static_upload_actual_gpu_cold_warm_shared_revision_failure_and_device',
       'controller_gpu_diagnostics::tests::actual_compute_queries_preserve_work_and_retire_requests',
       'controller_gpu_diagnostics::tests::actual_resident_observation_preserves_vertices_work_and_held_cadence',
       'mesh_upload_events::tests::mesh_upload_actual_gpu_outputs_shared_settings_failure_and_device']
names.extend(['controller_material_upload_tests::controller_material_actual_gpu_borrowed_geometry_mips_parity_failure_and_device',
 'native_primitive_instances::tests::rectangle_cache_real_gpu_static_partial_updates_budgets_release_and_new_device',
 'platform::render_pipeline::shadow_depth::tests::native_shadow_receiver_direct_light_only',
 'platform::render_pipeline::shadow_depth::tests::native_shadow_depth_mask_culling_and_mirror'])
cases, error = [], None
try:
    for name in names:
        command = [binary, name, '--ignored', '--exact', '--test-threads=1', '--nocapture']
        run = subprocess.run(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)
        log = out / (name.split('::')[-1] + '.log')
        log.write_bytes(run.stdout)
        text = run.stdout.decode('utf8', errors='replace')
        passed = run.returncode == 0 and '1 passed; 0 failed; 0 ignored' in text
        cases.append({'name': name, 'status': 'PASS' if passed else 'FAIL', 'command': command, 'exitCode': run.returncode, 'log': str(log), 'sha256': sha(log)})
        assert passed, text[-5000:]
except Exception:
    error = traceback.format_exc()
changed = [p for p, h in hashes.items() if sha(p) != h]
status = 'PASS' if not error and not changed and len(cases) == len(names) else 'FAIL'
result = {'identity': 'r17-frame-upload-regressions/1', 'status': status, 'cases': cases,
          'hashes': hashes, 'changedInputs': changed, 'error': error,
          'environment':{'AIGAME_CONTROLLER_GPU_FIXTURE':str(fixture)},'binary': {'path': binary, 'sha256': digest},
          'artifacts': {str(p): sha(p) for p in out.rglob('*') if p.is_file()},
          'scope': 'UNCHANGED_CONTROLLER_STATIC_AND_MESH_GPU_TESTS_CURRENT_CONTROLLER_FIXTURE',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'record': str(out / 'result.json'), 'status': status, 'cases': len(cases), 'error': error}))
sys.exit(status != 'PASS')
