"""Current ordinary binary, actual device/loopback and retained audio cursors.

Reuse a neutral immutable input fixture, never historical completion status.
The original device assertions remain unchanged; only cursor observation is added.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
out = base/'independent-audio'
out.mkdir()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(base/'after/build-binding.json')
binary = Path(binding['executable'])
assert sha(binary) == binding['executableSha256']
fixture = root/'artifacts/engine-product/N06/audio128-hnA8sZ/source/neutral-ui-audio'
package = fixture/'concurrency.player.json'
observer = root/'artifacts/engine-functional/r16-ordinary-audio2-loopback/run-9U1DX8/wasapi-loopback-observer.exe'
original = root/'scripts/engine/check-r16-ordinary-audio2-process.py'
source = original.read_text(encoding='utf8')
anchor = "args = [binary, '--package', package, '--native-window-input-trace', '--audio-device-stdio']"
assert source.count(anchor) == 1
method = out/'observe.py'
method.write_text(source.replace(anchor, anchor[:-1]+", '--native-audio-cursor-trace']"), encoding='utf8')
paths = [Path(__file__).resolve(), original, method, observer, binary,
         root/'scripts/engine/audio2_loopback_observer.py',
         root/'docs/development/contracts/N08-INDEPENDENT-AUDIO-CONTROL.json']
paths += [p for p in fixture.rglob('*') if p.is_file() and '.aigame' not in p.parts]
hashes = {str(p): sha(p) for p in paths}
report = dict(status='RUNNING', build=str(base/'after/build-binding.json'), hashes=hashes,
              originalBehaviorAssertionsUnchanged=True, cases=[], failures=[], skips=[], listening='OWNER_DEFERRED')

def run(name, command, timeout):
    child = subprocess.run(command, cwd=root, capture_output=True, timeout=timeout,
        env={**os.environ, 'PYTHONPATH': str(root/'scripts/engine')}, creationflags=subprocess.CREATE_NO_WINDOW)
    (out/(name+'.stdout')).write_bytes(child.stdout)
    (out/(name+'.stderr')).write_bytes(child.stderr)
    (out/(name+'.process.json')).write_text(json.dumps(dict(command=list(map(str,command)),exit=child.returncode)),encoding='utf8')
    assert child.returncode == 0, (name,child.stdout[-1200:].decode('utf8',errors='replace'),child.stderr[-800:].decode('utf8',errors='replace'))

try:
    run('verify', [str(binary), '--package', str(package), '--verify'], 30)
    for mode in ['close', 'eof']:
        destination = out/mode
        run(mode,[sys.executable,'-X','utf8',str(method),str(binary),str(package),str(destination),mode,str(observer),'audio'],90)
        data=read(destination/'result.json')
        assert data['status']=='PASS' and not data['failures'] and not data['skips']
        assert len(data['cases'])==6 and all(c['status']=='PASS' for c in data['cases'])
        rows=[json.loads(line) for line in (destination/'stdout.jsonl').read_text(encoding='utf8').splitlines() if line.strip()]
        traces=[r for r in rows if r.get('kind')=='native-audio-cursor-trace/1']
        assert len(traces)==1
        trace=traces[0]
        assert trace['status']=='complete' and trace['retired'] and not trace['truncated'] and not trace['clockFailed']
        live=set();voices=set();peak=starts=stops=0
        for row in trace['records']:
            if row['stage']=='device-start-accepted':
                assert row['voice']['id'] not in live
                live.add(row['voice']['id']);voices.add(row['voice']['id']);starts+=1
            if row['stage']=='device-stop-issued':
                live.remove(row['voice']['id']);stops+=1
            if row['stage']=='device-batch-committed':assert row['liveVoices']==len(live)
            peak=max(peak,len(live))
        assert len(voices)==peak==128 and not live and starts==stops
        report['cases'].append(dict(mode=mode,status='PASS',source=str(destination/'result.json'),sourceSha256=sha(destination/'result.json'),
            coverage=[c['id'] for c in data['cases']],voices=len(voices),peak=peak,starts=starts,stops=stops,loopback=data['loopback']))
    for path,expected in {**binding['sourceHashes'],**hashes}.items():assert sha(path)==expected,path
    report['status']='PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING'
except Exception as error:
    report['status']='FAIL';report['failures'].append(str(error))
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(dict(result=str(out/'result.json'),status=report['status'],cases=len(report['cases']),failures=report['failures'])))
if report['status']=='FAIL':sys.exit(1)
