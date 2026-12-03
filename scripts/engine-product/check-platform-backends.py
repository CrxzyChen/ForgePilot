"""Current platform candidate: existing actual GPU/audio/dependency cases."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
out=Path(tempfile.mkdtemp(prefix='platform-backend-check-',dir=root/'artifacts/engine-product/N08'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths=[root/p for p in subprocess.check_output(['rg','--files','crates','third-party'],cwd=root,text=True,encoding='utf-8').splitlines() if Path(p).suffix in {'.rs','.wgsl','.toml','.lock'}]
paths += [root/'Cargo.toml',root/'Cargo.lock',Path(__file__).resolve(),root/'docs/development/contracts/N08-PLATFORM-BACKENDS.json']
report=dict(identity='platform-backend-check/1',status='RUNNING',sourceHashes={str(p):sha(p) for p in paths},cases=[],hearingQualification='DEFERRED_BY_OWNER')
def run(name,command):
    print(json.dumps(dict(starting=name,out=str(out))),flush=True)
    child=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=300,creationflags=subprocess.CREATE_NO_WINDOW)
    (out/(name+'.stdout')).write_text(child.stdout,encoding='utf-8');(out/(name+'.stderr')).write_text(child.stderr,encoding='utf-8')
    assert child.returncode==0,(name,child.returncode,child.stdout[-1000:],child.stderr[-1000:])
    return child.stdout
try:
    previous=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
    if previous:
        assert previous.is_relative_to(root/'artifacts/engine-product/N08')
        old=json.loads((previous/'result.json').read_text(encoding='utf-8'))
        for path,expected in old['sourceHashes'].items():
            assert sha(previous/'method.py' if Path(path)==Path(__file__).resolve() else path)==expected,path
        report['reusedDeviceExecution']=dict(path=str(previous/'result.json'),sha256=sha(previous/'result.json'),reason='Only stdout JSON extraction corrected; original GPU/audio executions passed and all production sources are unchanged.')
        text=(previous/'gpu.stdout').read_text(encoding='utf-8')
    else:
        text=run('gpu',[sys.executable,'-X','utf8','scripts/engine-product/check-render-resource-services.py'])
    gpu=json.loads(text.strip().splitlines()[-1]);assert gpu['status']=='PASS_ACTUAL_DEVICE_RESOURCE_LIFECYCLE'
    report['cases'].append(dict(name='actual-device-resource-lifecycle',status='PASS',path=str(Path(gpu['out'])/'result.json')))
    name='audio::service::tests::native_audio_output_device_probe'
    text=(previous/'audio.stdout').read_text(encoding='utf-8') if previous else run('audio',['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player',name,'--','--ignored','--exact','--nocapture','--test-threads=1'])
    assert '1 passed; 0 failed; 0 ignored;' in text and name in text
    data=next(json.loads(line[line.index('{'):]) for line in text.splitlines() if '{' in line and 'native-audio-device-probe/1' in line)
    assert data['defaultDeviceOpened'] and data['sourceFrames']==1000 and data['decodeLoads']==1
    assert data['signalCaptured'] is False and data['listeningQualified'] is False
    report['cases'].append(dict(name=name,status='PASS',originalIgnored=True,details=data))
    text=run('dependencies',['node','scripts/check-r10-architecture-guard.ts'])
    assert '4/4 actual cases' in text
    directory=text.strip().split('; ')[-1]
    guard=json.loads((Path(directory)/'result.json').read_text(encoding='utf-8'))
    assert guard['status']=='PASS' and len(guard['cases'])==4 and all(c['status']=='PASS' for c in guard['cases'])
    report['cases'].append(dict(name='actual-dependencies',status='PASS',path=str(Path(directory)/'result.json')))
    for path,expected in report['sourceHashes'].items():assert sha(path)==expected,path
    report['status']='PASS_PLATFORM_DEVICE_AND_DEPENDENCIES'
except Exception as error:
    report.update(status='FAIL',error=str(error))
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(dict(out=str(out),status=report['status'],cases=report['cases'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
