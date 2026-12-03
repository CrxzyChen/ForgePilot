import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

root = Path.cwd()
base = root / 'artifacts/r10-player-audio-revision-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
spec_path = root / 'docs/testing/R10-PLAYER-AUDIO-REVISION-v1.json'
spec = json.loads(spec_path.read_text(encoding='utf-8'))
paths = [spec_path, Path(__file__), root/'Cargo.toml', root/'Cargo.lock', root/'rust-toolchain.toml']
paths += [p for p in (root/'crates/player').rglob('*') if p.is_file()]
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
hashes = {str(p): digest(p) for p in paths}
(out/'inputs.json').write_text(json.dumps(hashes, indent=2), encoding='utf-8')
report = {'status':'FAIL', 'runs':[], 'scope':spec['scope'], 'hashScope':'Player sources and lockfile, not transitive dependency qualification'}
flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
try:
    build = subprocess.run(['cargo','test','--locked','--offline','-p','ai-game-player','--bin','ai-game-player','--no-run','--message-format=json'], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=300, creationflags=flags)
    (out/'build.log').write_text(build.stdout+build.stderr, encoding='utf-8')
    assert build.returncode == 0, 'Player test build failed'
    records = [json.loads(line) for line in build.stdout.splitlines() if line.startswith('{')]
    binary = Path(next(r['executable'] for r in reversed(records) if r.get('executable') and r.get('target',{}).get('name')=='ai-game-player'))
    binary_hash = digest(binary)
    report.update(binary=str(binary), binaryHash=binary_hash)
    checks = [('revision-'+str(i), ['native_audio_output_revision_', '--test-threads=1'], 2) for i in range(spec['repetitions'])]
    checks.append(('output-regression', ['audio::service::tests','--skip','native_audio_output_device_probe','--test-threads=1'], 9))
    for name, arguments, expected in checks:
        run = subprocess.run([str(binary),*arguments], capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=90,creationflags=flags)
        log = run.stdout+run.stderr
        (out/(name+'.log')).write_text(log,encoding='utf-8')
        match = re.search(r'test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;',log)
        assert match, 'Missing test summary'
        counts = tuple(map(int,match.groups()[1:]))
        report['runs'].append({'name':name,'exitCode':run.returncode,'counts':counts})
        assert run.returncode==0 and counts==(expected,0,0), name
    assert all(digest(Path(p))==h for p,h in hashes.items()), 'Sources changed during tests'
    assert digest(binary)==binary_hash
    report['status']='PASS'
except Exception as error:
    report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'out':str(out),'error':report.get('error')}))
raise SystemExit(0 if report['status']=='PASS' else 1)
