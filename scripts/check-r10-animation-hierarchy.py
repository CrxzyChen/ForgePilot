"""Build current native Player tests; compare exact cached/uncached neutral frames."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path.cwd()
fixture = Path(sys.argv[1]).resolve()
baseline = json.loads((fixture / 'result.json').read_text(encoding='utf-8'))
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
assert digest(root / 'scripts/r10/neutral-animation-glb.ts') == baseline['generatorHash']
for row in baseline['runs']:
    assets = fixture / f"materials-{row['materials']}"
    for sample in row['snapshots']:
        assert digest(assets / f"tick-{sample['tick']}.json") == sample['snapshotHash']
base = root / 'artifacts/r10-animation-hierarchy-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
paths = [root / 'Cargo.toml', root / 'Cargo.lock', Path(__file__),
         root / 'docs/testing/R10-ANIMATION-HIERARCHY-v1.json',
         root / 'scripts/r10/neutral-animation-glb.ts']
paths += list((root / 'crates/player/src').rglob('*.rs'))
paths += list((root / 'crates/animation/src').rglob('*.rs')) + [root / 'crates/animation/Cargo.toml']
paths += [p for p in fixture.rglob('*') if p.is_file()]
hashes = lambda: {str(p): digest(p) for p in paths}
before = hashes()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'hashes': before}
try:
    build = subprocess.run(['cargo', 'test', '--locked', '-p', 'ai-game-player', '--bin',
                            'ai-game-player', '--no-run', '--message-format=json'],
                           capture_output=True, text=True, encoding='utf-8', timeout=600)
    (out / 'build.log').write_text(build.stdout + '\n' + build.stderr, encoding='utf-8')
    assert build.returncode == 0, build.stderr[-3000:]
    bins = [Path(row['executable']) for line in build.stdout.splitlines()
            if (row := json.loads(line)).get('reason') == 'compiler-artifact'
            and row.get('executable') and row.get('profile', {}).get('test')]
    assert len(bins) == 1
    report['binary'] = {'path': str(bins[0]), 'sha256': digest(bins[0])}
    env = {**os.environ, 'R10_ANIMATION_FIXTURE': str(fixture), 'R10_ANIMATION_OUTPUT': str(out)}
    for name, args, expected in [
        ('unit', ['animation_frame_hierarchy::tests::', '--nocapture'], '3 passed; 0 failed'),
        ('gpu', ['--exact', 'animation_frame_hierarchy::tests::neutral_material_frames_reuse_hierarchy_without_pixel_changes', '--ignored', '--nocapture'], '1 passed; 0 failed')
    ]:
        run = subprocess.run([str(bins[0]), *args], env=env, capture_output=True,
                             text=True, encoding='utf-8', timeout=180)
        (out / f'{name}.log').write_text(run.stdout + '\n' + run.stderr, encoding='utf-8')
        assert run.returncode == 0 and expected in run.stdout, run.stdout[-2000:] + run.stderr[-2000:]
    assert hashes() == before, 'Sources or fixtures changed during run'
    assert digest(bins[0]) == report['binary']['sha256']
    report['native'] = json.loads((out / 'native-result.json').read_text(encoding='utf-8'))
    report['outputs'] = {p.name: digest(p) for p in out.glob('*.png')}
    report['status'] = 'PASS'
except Exception as error:
    report['error'] = str(error)
finally:
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'output': str(out), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
