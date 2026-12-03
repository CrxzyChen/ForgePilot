"""Validate the pre-execution sampling boundary using only owned test children."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser()
parser.add_argument('--observer-version',type=int,choices=(2,3),default=2)
observer_version=parser.parse_args().observer_version


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


launcher_path = ROOT / 'scripts/engine/suspended-owned-process.py'
observer_path = ROOT / ('scripts/engine/observe-r16-owned-memory-timeline-v3.py' if observer_version==3 else 'scripts/engine/observe-r16-owned-memory-timeline.py')
native_path = ROOT / ('scripts/engine/owned-process-native-snapshot-v2.py' if observer_version==3 else 'scripts/engine/owned-process-native-snapshot.py')
Launcher = load('launcher', launcher_path).SuspendedOwnedProcess
Reader = load('reader', native_path).NativeSnapshotReader
base = ROOT / 'artifacts/engine-functional/r16-cold-start-memory'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='launch-controls-', dir=base))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
write = lambda p, v: Path(p).write_text(json.dumps(v, indent=2) + '\n', encoding='utf8')
cases = []


def wait(path, process, seconds=10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if path.exists():
            return
        assert process.poll() is None, f'EARLY_EXIT:{process.poll()}'
        time.sleep(.01)
    raise AssertionError(f'TIMEOUT:{path}')


def case(name, run):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': run()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def sampled_start():
    marker, release = out / 'child-ready.json', out / 'child-release.json'
    script = out / 'allocation-child.py'
    script.write_text('import pathlib,time\n'
        'payload=bytearray(b"x"*(64*1024*1024))\n'
        f'pathlib.Path({str(marker)!r}).write_text("ready")\n'
        f'while not pathlib.Path({str(release)!r}).exists():time.sleep(.01)\n', encoding='utf8')
    monitor = None
    with Launcher([sys.executable, str(script)], ROOT, dict(os.environ), out/'child.log') as child:
        try:
            assert not marker.exists() and child.poll() is None
            timeline = out / 'timeline'
            monitor = subprocess.Popen([sys.executable, '-X', 'utf8', str(observer_path), str(child.pid),
                child.birth, str(timeline), '--maximum-seconds', '10'], cwd=ROOT,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
            wait(timeline/'ready.json', monitor)
            ready = read(timeline/'ready.json')
            assert ready['status']=='MEASURED' and not marker.exists()
            before = Reader(child.pid, child.birth).read()
            assert before['status']=='MEASURED'
            assert len(before['observation']['processes'])==1
            child.resume()
            assert ready['firstSampleEndedNs'] < child.resume_before_ns
            wait(marker, child)
            time.sleep(.35)
            write(timeline/'stop.json', {'identity':f'r16-owned-memory-timeline/{observer_version}','rootPid':child.pid,'rootBirth':child.birth})
            stdout, stderr = monitor.communicate(timeout=10)
            assert monitor.returncode==0, (stdout,stderr)
            final=read(timeline/'final.json')
            assert final['status']=='PASS' and final['coverage']=='COMPLETE_SAMPLED_WINDOW'
            assert final['sampledTreeRssPeak']['bytes']-before['observation']['rssBytes'] >= 64*1024*1024
            write(release, {'release':True})
            assert child.wait(10)==0
            return {'rootPid':child.pid,'rootBirth':child.birth,'firstSampleEndedNs':ready['firstSampleEndedNs'],
                'resumeBeforeNs':child.resume_before_ns,'samples':final['completeSamples'],
                'sampledPeakMiB':final['sampledTreeRssPeak']['bytes']/1048576,'preResumeMiB':before['observation']['rssBytes']/1048576}
        finally:
            if monitor and monitor.poll() is None:
                monitor.terminate();monitor.wait(timeout=5)


def identity_refusal():
    marker=out/'wrong-identity-marker'
    with Launcher([sys.executable,'-c',f'from pathlib import Path;Path({str(marker)!r}).touch()'],
                  ROOT,dict(os.environ),out/'wrong-identity.log') as child:
        sample=Reader(child.pid,str(int(child.birth)+1)).read()
        assert sample['status']=='NOT_RUN' and 'ROOT_IDENTITY_UNAVAILABLE' in sample['error']
        assert not marker.exists() and not child.resumed and child.poll() is None
        return {'rejected':sample,'unresumed':True}


def exit_status():
    with Launcher([sys.executable,'-c','raise SystemExit(7)'],ROOT,dict(os.environ),out/'exit.log') as child:
        child.resume()
        assert child.wait(10)==7
        return {'exitCode':7}


def missing_executable():
    try:
        Launcher([str(out/'absent.exe')],ROOT,dict(os.environ),out/'absent.log')
    except FileNotFoundError:
        return {'creationRejected':True}
    raise AssertionError('MISSING_EXECUTABLE_WAS_ACCEPTED')


case('sampler-ready-before-first-instruction-and-cold-allocation-visible',sampled_start)
case('wrong-birth-rejected-without-resuming-child',identity_refusal)
case('child-nonzero-exit-preserved',exit_status)
case('missing-executable-never-creates-a-successful-child',missing_executable)
inputs=[Path(__file__).resolve(),launcher_path,observer_path,native_path,
        ROOT/'docs/testing/R16-COLD-START-MEMORY-COVERAGE.json',
        ROOT/'scripts/engine/owned-process-native-snapshot.py',ROOT/'scripts/engine/observe-r16-owned-memory-timeline.py']
if observer_version==3:inputs.extend([ROOT/'docs/testing/R16-OWNED-MEMORY-TIMELINE-V3.json',ROOT/'docs/testing/R16-COLD-START-MEMORY-COVERAGE-V2.json'])
result={'identity':'r16-suspended-start-controls/2','observerVersion':observer_version,'status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'cases':cases,'skips':[],'qualification':'NOT_RUN',
        'hashes':{str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}}
write(out/'result.json',result)
print(json.dumps({'output':str(out/'result.json'),'status':result['status'],'cases':cases}))
raise SystemExit(result['status']!='PASS')
