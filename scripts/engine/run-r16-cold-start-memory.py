"""Cover cold Studio startup with a sampler ready before the first instruction."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT/'docs/testing/R16-COLD-START-MEMORY-COVERAGE-V2.json'
PROBE = ROOT/'scripts/engine/r16-cold-start-probe.mjs'
LAUNCHER = ROOT/'scripts/engine/suspended-owned-process.py'
OBSERVER = ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py'
READER = ROOT/'scripts/engine/owned-process-native-snapshot-v2.py'
DELIVERY = ROOT/'artifacts/engine-functional/R16/public-audio2-delivery/run-UmUw7k/result.json'
BUILD = ROOT/'artifacts/engine-functional/R16/memory-timeline-lifecycle-repetition-1/run-ymVeMZ/result.json'
CONTROLS = ROOT/'artifacts/engine-functional/r16-cold-start-memory/launch-controls-7jscsff4/result.json'
PEAK_CONTROLS = ROOT/'artifacts/engine-functional/r16-cold-start-memory/peak-controls-klcea___/result.json'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def write(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    temporary.replace(path)


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


Launcher = module('suspended_launcher', LAUNCHER).SuspendedOwnedProcess
calibration = module('calibration_inventory', ROOT/'scripts/engine/run-r16-memory-trend-calibration.py')


def wait(path, child, seconds=60):
    deadline = time.monotonic()+seconds
    while time.monotonic()<deadline:
        if path.exists():
            return read(path)
        assert child.poll() is None, f'EXIT_BEFORE_RESULT:{child.poll()}:{path}'
        time.sleep(.01)
    raise AssertionError(f'TIMEOUT:{path}')


def run_window(directory, cfg, mode, hashes):
    directory.mkdir()
    shutil.copytree(cfg['fixture'], directory/'project')
    assert not any(p.is_symlink() or p.is_junction() for p in (directory/'project').rglob('*'))
    fixture_hashes={str(p.relative_to(directory/'project')):sha(p) for p in (directory/'project').rglob('*') if p.is_file()}
    assert fixture_hashes==cfg['fixtureHashes']
    config=directory/'config.json'
    write(config, {'out':str(directory),'appRoot':str(cfg['appRoot']),'project':str(directory/'project'),'dpi':cfg['dpi']})
    hashes[str(config)]=sha(config)
    environment={k:v for k,v in os.environ.items() if k!='ELECTRON_RUN_AS_NODE' and not (k.startswith('AIGAME_STUDIO_') and 'GATE' in k)}
    monitor=None;failure=None;result=None;timeline=None;launch={}
    with Launcher([cfg['electron'],str(PROBE),str(config)],ROOT,environment,directory/'process.log') as child:
        try:
            launch={'pid':child.pid,'birth':child.birth,'createdBeforeNs':child.created_before_ns,
                    'createdAfterNs':child.created_after_ns,'mode':mode}
            if mode=='on':
                target=directory/'timeline'
                monitor=subprocess.Popen([sys.executable,'-X','utf8',str(OBSERVER),str(child.pid),child.birth,
                    str(target),'--maximum-seconds','120'],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                    creationflags=subprocess.CREATE_NO_WINDOW)
                ready=wait(target/'ready.json',monitor,10)
                assert ready['status']=='MEASURED' and not (directory/'probe-result.json').exists()
                launch['firstSampleEndedNs']=ready['firstSampleEndedNs']
            child.resume()
            launch.update(resumeBeforeNs=child.resume_before_ns,resumeAfterNs=child.resume_after_ns)
            if mode=='on':assert launch['firstSampleEndedNs']<child.resume_before_ns
            write(directory/'launch.json',launch)
            result=wait(directory/'probe-result.json',child)
            launch['resultObservedNs']=time.perf_counter_ns()
            if monitor:
                write(target/'stop.json',{'identity':'r16-owned-memory-timeline/3','rootPid':child.pid,'rootBirth':child.birth})
                stdout,stderr=monitor.communicate(timeout=10)
                write(directory/'observer-process.json',{'exitCode':monitor.returncode,'stdout':stdout.decode(),'stderr':stderr.decode()})
                timeline=read(target/'final.json')
                assert monitor.returncode==0 and timeline['status']=='PASS'
                assert timeline['coverage']=='COMPLETE_SAMPLED_WINDOW'
                assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
                assert timeline['sampledTreeRssPeak']['bytes']<=1536*1048576
                with (target/'samples.jsonl').open(encoding='utf8') as stream:
                    first=json.loads(next(stream));last=first
                    for line in stream:last=json.loads(line)
                assert first['kind']=='regular' and first['slot']==0 and first['endedNs']<child.resume_before_ns
                assert last['kind']=='final' and last['startedNs']>launch['resultObservedNs']
                assert not any(p['name'] in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']
                    for p in last['sample']['observation']['processes']), 'NATIVE_CHILD_SURVIVES_STOP'
            write(directory/'observer-stopped.json',{'mode':mode})
            exit_code=child.wait(10)
            launch.update(exitCode=exit_code,exitObservedNs=time.perf_counter_ns())
            assert result['status']=='PASS' and exit_code==0, result
        except Exception:
            failure=traceback.format_exc()
        finally:
            if monitor and monitor.poll() is None:
                monitor.terminate();monitor.wait(timeout=5)
            write(directory/'observer-stopped.json',{'mode':mode,'cleanup':bool(failure)})
            if child.poll() is None:
                try:child.wait(5)
                except TimeoutError:pass
            launch['terminalExitCode']=child.poll()
            write(directory/'launch.json',launch)
    receipt={'status':'FAIL' if failure else 'PASS','mode':mode,'dpi':cfg['dpi'],'launch':launch,'failure':failure,
             'probe':str(directory/'probe-result.json'),'timeline':str(directory/'timeline/final.json') if timeline else None,
             'sampledPeakMiB':timeline['sampledTreeRssPeak']['bytes']/1048576 if timeline else None,
             'samples':timeline['completeSamples'] if timeline else 0,'qualification':'NOT_RUN'}
    write(directory/'result.json',receipt)
    return receipt


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prepare-only',action='store_true')
    args=parser.parse_args()
    base=ROOT/'artifacts/engine-functional/r16-cold-start-memory'
    out=Path(tempfile.mkdtemp(prefix='matrix-',dir=base))
    hashes={};cache={}
    def bind(p,expected=None):
        p=(ROOT/p).resolve()
        if p not in cache:cache[p]=sha(p)
        value=cache[p]
        if expected is not None:assert value==expected,str(p)
        hashes[str(p)]=value
    for p in [Path(__file__).resolve(),CONTRACT,PROBE,LAUNCHER,OBSERVER,READER,DELIVERY,BUILD,CONTROLS,PEAK_CONTROLS,Path(calibration.__file__)]:bind(p)
    control=read(CONTROLS)
    assert control['status']=='PASS' and control['observerVersion']==3 and len(control['cases'])==4 and not control['skips']
    for p,h in control['hashes'].items():bind(Path(p),h)
    peak_control=read(PEAK_CONTROLS)
    assert peak_control['status']=='PASS' and len(peak_control['cases'])==5 and not peak_control['skips']
    for p,h in peak_control['hashes'].items():bind(Path(p),h)
    for receipt in [DELIVERY,BUILD]:
        data=read(receipt);assert data['status']=='PASS' and not data['changedInputs']
        for name in ['hashes','artifactHashes']:
            for p,h in data[name].items():bind(Path(p),h)
    delivered=read(DELIVERY)
    fixture=Path(next(c for c in delivered['cases'] if c['id']=='ordinary-project10-mixed-sdk-player15')['details']['package']).parent
    built=read(BUILD)
    app_root=Path(built['cases'][0]['details']['receipt']).parent/'app'
    electron=next(Path(p) for p in built['hashes'] if p.replace('\\','/').endswith('/electron.exe'))
    cfg={'fixture':fixture,'fixtureHashes':{str(p.relative_to(fixture)):sha(p) for p in fixture.rglob('*') if p.is_file()},
         'appRoot':app_root,'electron':electron}
    assert not any(p.is_symlink() or p.is_junction() for p in fixture.rglob('*'))
    preparation={'identity':read(CONTRACT)['identity'],'status':'PREPARED_NOT_COLLECTED','fixture':str(fixture),
                 'appRoot':str(app_root),'electron':str(electron),'hashes':hashes,'qualification':'NOT_RUN'}
    write(out/'preparation.json',preparation)
    print(json.dumps({'output':str(out),'preparedOnly':args.prepare_only}),flush=True)
    if args.prepare_only:return 0
    rows=[];pairs=[];failure=None
    before=calibration.environment(out/'environment-before.json')
    try:
        for dpi in [1,1.5,2]:
            for repetition in [1,2,3]:
                pair=[]
                for mode in ['off','on']:
                    directory=out/f'dpi-{dpi}-rep-{repetition}-{mode}'
                    row=run_window(directory,{**cfg,'dpi':dpi},mode,hashes)
                    row.update(repetition=repetition,receipt=str(directory/'result.json'))
                    rows.append(row);pair.append(row)
                    write(out/'progress.json',{'windows':rows,'pairs':pairs,'qualification':'NOT_RUN'})
                    print(json.dumps({'dpi':dpi,'repetition':repetition,'mode':mode,'status':row['status'],
                          'samples':row['samples'],'peakMiB':row['sampledPeakMiB']}),flush=True)
                    assert row['status']=='PASS',row['failure']
                with Image.open(Path(pair[0]['probe']).parent/'static-row.png') as left, Image.open(Path(pair[1]['probe']).parent/'static-row.png') as right:
                    assert left.size==right.size and left.convert('RGBA').tobytes()==right.convert('RGBA').tobytes()
                    pairs.append({'dpi':dpi,'repetition':repetition,'staticRowPixelsEqual':True,'physicalSize':list(left.size)})
    except Exception:failure=traceback.format_exc()
    after=calibration.environment(out/'environment-after.json')
    changed=[p for p,h in hashes.items() if sha(p)!=h]
    artifacts={str(p):sha(p) for p in out.rglob('*') if p.is_file() and
               'user-data' not in p.parts and 'project' not in p.parts and p.name!='preparation.json'}
    status='COLLECTED_COLD_WINDOW_NOT_QUALIFICATION' if not failure and before==after and not changed and len(rows)==18 and len(pairs)==9 else 'FAIL'
    result={'identity':read(CONTRACT)['identity'],'status':status,'failure':failure,'environmentStable':before==after,
            'windows':rows,'pairs':pairs,'changedInputs':changed,'hashes':hashes,'artifactHashes':artifacts,
            'qualification':'NOT_RUN','limits':read(CONTRACT)['limits']}
    write(out/'result.json',result)
    print(json.dumps({'output':str(out/'result.json'),'status':status,'failure':failure,'changedInputs':changed}),flush=True)
    return int(status=='FAIL')


if __name__=='__main__':raise SystemExit(main())
