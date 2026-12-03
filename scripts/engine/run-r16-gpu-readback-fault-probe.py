"""Compile and execute a private real-device fault probe against bound artifacts."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
build = ROOT/'artifacts/engine-functional/r16-player-gpu-close-build/prepared-kh1Xoj'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


binding = read(build/'build-binding.json')
hashes = {**binding['sourceHashes'], **binding['protectedHashes']}
module_override = '--current-gpu-module' in sys.argv[1:]
assert sys.argv[1:] in [[], ['--current-gpu-module']]
drift = []
for p, h in hashes.items():
    current = sha(p)
    if current != h:
        assert module_override and Path(p).resolve() == ROOT/'crates/player/src/window_gpu_profile.rs', p
        previous = build/'product-source-snapshot/window_gpu_profile.rs'
        assert sha(previous) == h
        drift.append(dict(path=p, original=h, current=current, previous=str(previous),
            scope='Only this production module is compiled directly into this separate probe; original Player executable remains historical for this fix.'))
        hashes[p] = current
assert bool(drift) == module_override
rows = [json.loads(line) for line in (build/'cargo.jsonl').read_text(encoding='utf8').splitlines()]
deps = build/'cargo-target/release/deps'
args = ['rustc', '--edition=2024', 'scripts/engine/probe-r16-player-gpu-profile.rs',
        '-C', 'lto=thin', '-C', 'opt-level=3', '-C', 'codegen-units=1', '-L', 'dependency='+str(deps)]
for name in ['wgpu', 'serde_json', 'pollster']:
    artifacts = [r for r in rows if r.get('reason') == 'compiler-artifact' and r['target']['name'] == name]
    assert len(artifacts) == 1
    lib = next(p for p in artifacts[0]['filenames'] if p.endswith('.rlib'))
    args += ['--extern', name+'='+lib]
for row in rows:
    if row.get('reason') == 'compiler-artifact':
        for path in row['filenames']:
            if Path(path).is_file(): hashes[path] = sha(path)
    if row.get('reason') == 'build-script-executed':
        for path in row['linked_paths']:
            args += ['-L', path]
            directory = Path(path.removeprefix('native='))
            if directory.is_dir():
                for p in directory.rglob('*'):
                    if p.is_file(): hashes[str(p)] = sha(p)
for p in [Path(__file__), ROOT/'scripts/engine/probe-r16-player-gpu-profile.rs',
          ROOT/'docs/testing/R16-GPU-READBACK-FAULT-PROBE-v1.json', build/'build-binding.json', build/'cargo.jsonl']:
    hashes[str(p.resolve())] = sha(p)
base = ROOT/'artifacts/engine-functional/r16-gpu-readback-fault-probe'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
binary = out/'gpu-readback-fault-probe.exe'
args += ['-o', str(binary)]
report = dict(identity='r16-gpu-readback-owned-fault-probe/1', status='RUNNING', hashes=hashes,
    command=args, cases=[], scopedModuleOverride=drift, qualification='NOT_RUN', formalAdmission=False)
(out/'prebuild.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
try:
    compile = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
    (out/'compile.json').write_text(json.dumps(dict(exit=compile.returncode, stdout=compile.stdout, stderr=compile.stderr), indent=2)+'\n', encoding='utf8')
    assert compile.returncode == 0, compile.stderr
    report['executableSha256'] = sha(binary)
    for mode in ['empty', 'deadline', 'device-lost']:
        process = subprocess.run([str(binary), mode], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=10, creationflags=subprocess.CREATE_NO_WINDOW)
        case = dict(mode=mode, exit=process.returncode, stdout=process.stdout, stderr=process.stderr)
        case['report'] = json.loads(process.stdout)
        case['status'] = 'PASS' if process.returncode == 0 else 'FAIL'
        report['cases'].append(case)
        (out/(mode+'.json')).write_text(json.dumps(case, indent=2)+'\n', encoding='utf8')
        print(json.dumps(case), flush=True)
    report['status'] = 'PASS_SCOPED_GPU_FAULT_BOUNDARY' if all(c['status'] == 'PASS' for c in report['cases']) else 'FAIL_GPU_FAULT_BOUNDARY'
except Exception:
    report.update(status='FAIL', error=traceback.format_exc())
report['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
if report['changedInputs']: report['status'] = 'FAIL_CHANGED_INPUTS'
report['artifactHashes'] = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
(out/'result.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out/'result.json'), status=report['status'])), flush=True)
sys.exit(report['status'] != 'PASS_SCOPED_GPU_FAULT_BOUNDARY')
