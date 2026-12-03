"""Bounded cause-injection controls and an original default/on diagnostic pair."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-c2-native-event-causality'
CONTRACT=ROOT/'docs/testing/R16-C2-NATIVE-EVENT-CAUSALITY.json'
GATE=ROOT/'artifacts/engine-functional/R16/player-input-latency-dpi150/run-la7TWj/result.json'
ORIGINAL=ROOT/'artifacts/engine-functional/r16-current-player150/refresh-gxrz92zx/measure-latency150.py'
SIDECAR=ROOT/'artifacts/engine-functional/r16-player-window-event-diagnostic/run-2mmu08zi/window_event_observer.py'

def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def write(path,value):Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def bind_receipt(path,bindings):
    report=read(path)
    assert report['status']=='PASS' and not any(report[k] for k in ['failures','skips','changedInputs']),str(path)
    for role in ['hashes','artifactHashes']:
        for p,expected in report[role].items():
            assert sha(ROOT/p)==expected,p
            name=str((ROOT/p).resolve());assert name not in bindings or bindings[name]==expected
            bindings[name]=expected
    bindings[str(path)]=sha(path)
    return report

def prepare(out,build_path):
    bindings={str(p):sha(p) for p in [Path(__file__).resolve(),CONTRACT,ORIGINAL,SIDECAR]}
    contract=read(CONTRACT);assert contract['identity']=='r16-c2-native-event-causality/1'
    build=bind_receipt(build_path,bindings);gate=bind_receipt(GATE,bindings)
    assert build['identity']=='r16-c2-native-input-state-observer-build/1'
    assert sha(build['binary'])==build['binarySha256']
    assert sha(ROOT/'target/release/ai-game-player.exe')==contract['originalBinarySha256']
    method=read(build['method']);isolated=Path(method['isolatedRoot'])
    assert sha(ROOT/'Cargo.lock')==sha(isolated/'Cargo.lock')==contract['rootLockSha256']
    replay={}
    for edit in method['sourceEdits']:
        p=edit['generated']
        text=replay.get(p,Path(edit['original']).read_text(encoding='utf8'))
        assert sha(edit['original'])==edit['originalSha256']
        for patch in edit['patches']:
            assert text.count(patch['original'])==patch['occurrences']
            text=text.replace(patch['original'],patch['replacement'])
        replay[p]=text
    for p,text in replay.items():assert Path(p).read_text(encoding='utf8')==text,p
    for p,row in method['sourceCopies'].items():
        assert sha(row['original'])==row['originalSha256']
        if p not in replay:assert sha(p)==row['originalSha256']
    command=['cargo','metadata','--locked','--offline','--format-version','1','--filter-platform','x86_64-pc-windows-msvc','--manifest-path',str(ROOT/'Cargo.toml')]
    metadata=subprocess.run(command,cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/'root-metadata-command.json',dict(command=command,exit=metadata.returncode,stderr=metadata.stderr))
    assert metadata.returncode==0,metadata.stderr
    (out/'root-metadata.json').write_text(metadata.stdout,encoding='utf8')
    def norm(v):
        if isinstance(v,str):return v.replace(str(isolated),str(ROOT)).replace(isolated.as_posix(),ROOT.as_posix())
        if isinstance(v,list):return [norm(x) for x in v]
        if isinstance(v,dict):return {k:norm(x) for k,x in v.items()}
        return v
    root_meta=norm(json.loads(metadata.stdout));isolated_meta=norm(read(build_path.parent/'metadata.stdout.txt'))
    assert root_meta['resolve']==isolated_meta['resolve'] and root_meta['workspace_members']==isolated_meta['workspace_members']
    def packages(meta):return {p['id']:{k:p[k] for k in ['name','version','source','dependencies','features','manifest_path']} for p in meta['packages']}
    assert packages(root_meta)==packages(isolated_meta)
    package=next(p for p in gate['hashes'] if p.endswith('input-latency.player.json'))
    shutil.copyfile(SIDECAR,out/'window_event_observer.py')
    anchor="exec(compile('try:\\n' + body, 'scripts/engine/measure-r16-player-input-latency.py', 'exec'))"
    addition='''from window_event_observer import WindowEvents
mode = sys.argv[4]
event_observer = None
causal_wait = wait
causal_action = action
causal_calls = 0
injections = []

def wait(predicate, timeout=10):
    global event_observer
    result = causal_wait(predicate, timeout)
    if predicate is window:
        event_observer = WindowEvents(result, child.pid)
        event_observer.mark('owned-window-placed')
        if mode in ['focus-loss', 'resize']:
            # Controlled synthetic focus precondition on this owned HWND only.
            owned_hwnd_pid = w.DWORD()
            u.GetWindowThreadProcessId(result, ctypes.byref(owned_hwnd_pid))
            assert owned_hwnd_pid.value == child.pid and k.GetProcessId(child._handle) == child.pid
            assert u.PostMessageW(result, 0x86, 1, 0)
            assert u.PostMessageW(result, 0x07, 0, 0)
    return result

def action(kind):
    global causal_calls
    measured_action = causal_calls
    causal_calls += 1
    if event_observer:
        event_observer.mark('before-action-' + str(measured_action) + '-' + kind)
    if mode == 'focus-loss' and measured_action == 18:
        owned()
        boundary = len(trace())
        assert u.PostMessageW(hwnd, 0x86, 0, 0)
        assert u.PostMessageW(hwnd, 0x08, 0, 0)
        causal_wait(lambda: any(r['stage']=='ui-input-route' and r['details']['input']=='Blur' for r in trace()[boundary:]), 8)
        injections.append(dict(kind=mode,action=measured_action,traceBoundary=boundary,
            messages=[dict(message=0x86,wparam=0,lparam=0),dict(message=0x08,wparam=0,lparam=0)],
            atNs=str(time.perf_counter_ns())))
    if mode == 'resize' and measured_action == 3:
        owned()
        client, outer = w.RECT(), w.RECT()
        assert u.GetClientRect(hwnd, ctypes.byref(client)) and u.GetWindowRect(hwnd, ctypes.byref(outer))
        boundary = len(trace())
        width = 1728 + outer.right-outer.left-client.right
        height = 972 + outer.bottom-outer.top-client.bottom
        assert u.SetWindowPos(hwnd, w.HWND(-1), 0, 0, width, height, 0x02 | 0x10)
        causal_wait(lambda: any(r['stage']=='window-state-before-sync' and r['details']['event']==dict(kind='resized',physical=[1728,972]) for r in trace()[boundary:]), 8)
        injections.append(dict(kind=mode,action=measured_action,traceBoundary=boundary,
            originalClient=[client.right,client.bottom],newClient=[1728,972],atNs=str(time.perf_counter_ns())))
    return causal_action(kind)

try:
    ORIGINAL_BODY_EXECUTION
finally:
    (root/'causal-injections.json').write_text(json.dumps(dict(mode=mode,calls=causal_calls,injections=injections),indent=2)+'\\n',encoding='utf8')
    if event_observer:
        (root/'os-events.json').write_text(json.dumps(event_observer.close(),indent=2)+'\\n',encoding='utf8')
'''.replace('ORIGINAL_BODY_EXECUTION',anchor)
    source=ORIGINAL.read_text(encoding='utf8');assert source.count(anchor)==1
    generated=out/'measure-causal150.py';generated.write_text(source.replace(anchor,addition),encoding='utf8')
    collection=dict(identity='r16-c2-native-causal-collection/1',build=str(build_path),binary=build['binary'],binarySha256=build['binarySha256'],
        original=str(ORIGINAL),originalSha256=sha(ORIGINAL),generated=str(generated),generatedSha256=sha(generated),
        patch=dict(original=anchor,replacement=addition,occurrences=1),package=package,
        fullOriginalAssertionBodyPreserved=True,dependencyGraphAndFeaturesExact=True,productChanges=False,qualification='NOT_RUN',hashes=bindings)
    write(out/'method.json',collection)
    return collection

def assess(folder,mode):
    value=read(folder/'result.json');causal=read(folder/'causal-injections.json');events=read(folder/'os-events.json')
    raw=[json.loads(l) for l in (folder/'stderr.jsonl').read_text(encoding='utf8').splitlines() if l.startswith('{')]
    trace=[r for r in raw if r.get('kind')=='native-window-input-trace/1']
    assert trace==value['trace'] and len(trace)<=65536 and not any(r['stage']=='trace-truncated' for r in trace)
    assert not events['errors'] and not events['truncated']
    assert events['hooksInstalled']==events['hooksRemoved']==5
    assert events['threadExited']
    assert value['dpi']==1.5 and value['clientPhysical']==[1920,1080]
    assert all(r['details']['ui']['version']=='native-ui-window/2' for r in trace if r['stage']=='window-state-after-sync' and r['details']['ui'])
    states=[r for r in trace if r['stage']=='window-state-before-sync'];routes=[r for r in trace if r['stage']=='ui-input-route']
    assert states and routes
    if mode=='focus-loss':
        assert value['status']=='FAIL' and len(value['actions'])==18 and causal['injections'][0]['action']==18
        assert any('INPUT_DUPLICATE_OR_GAMEPLAY_LEAK' in f for f in value['failures'])
        boundary=causal['injections'][0]['traceBoundary'];after=trace[boundary:]
        focused=next(r for r in after if r['stage']=='window-state-before-sync' and r['details']['event']=={'kind':'focused','focused':False})
        blur=next(r for r in after if r['stage']=='ui-input-route' and r['details']['input']=='Blur')
        assert blur['details']['before']['focus']=='row-000' and blur['details']['after']['focus'] is None
        decisions=[r for r in after if r['stage']=='input-decision']
        assert [(r['details']['action'],r['details']['value']) for r in decisions]==[('game:space',1),('game:space',0)]
        assert focused['sequence']<blur['sequence']<decisions[0]['sequence']<decisions[1]['sequence']
        expected='ORIGINAL_ASSERTION_FAIL_WITH_CONTROLLED_FOCUS_CAUSE'
    elif mode=='resize':
        assert value['status']=='FAIL' and len(value['actions'])==3 and causal['injections'][0]['action']==3
        assert any("assert [rect.right, rect.bottom] == report['clientPhysical']" in f for f in value['failures'])
        after=trace[causal['injections'][0]['traceBoundary']:]
        geometry=next(r for r in after if r['stage']=='window-state-before-sync' and r['details']['event']=={'kind':'resized','physical':[1728,972]})
        synced=next(r for r in after if r['stage']=='window-state-after-sync' and r['details']['event']==geometry['details']['event'])
        assert geometry['sequence']<synced['sequence'] and synced['details']['ui']['viewport']==[1152,648]
        expected='ORIGINAL_ASSERTION_FAIL_WITH_CONTROLLED_GEOMETRY_CAUSE'
    else:
        assert value['status']=='PASS' and not value['failures'] and len(value['actions'])==20 and not causal['injections']
        assert value['p95UpperBoundMs']<=100
        decisions=[r for r in trace if r['stage']=='input-decision']
        assert len(decisions)==21 and all(r['details']['action']=='ui:activate' and r['details']['value']==1 for r in decisions)
        activated=[r for r in routes if r['details']['action']=='ui:activate']
        assert len(activated)==21 and all(r['details']['before']['focus']==r['details']['after']['focus']=='row-000' and r['details']['consumed'] for r in activated)
        expected='ORIGINAL_TWENTY_ACTION_DIAGNOSTIC_PASS'
    outputs=[json.loads(l) for l in (folder/'stdout.jsonl').read_text(encoding='utf8').splitlines()]
    audio=next(r for r in outputs if r.get('kind')=='native-audio-cursor-trace/1')
    close=next(r for r in outputs if r.get('kind')=='ai-game-player/native-close-probe')
    assert audio['status']=='complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    assert sum(r['stage']=='device-start-accepted' for r in audio['records'])==sum(r['stage']=='device-stop-issued' for r in audio['records'])==32
    assert close['ok'] and close['close']['status']=='completed'
    retirement=close['close']['nativeUiRetirement']
    assert retirement['status']=='completed'
    after=retirement['after']
    assert after['closed'] and after['retained']==[] and after['paintNodes']==after['paintItems']==0
    assert after['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
    return dict(status='PASS',mode=mode,originalStatus=value['status'],classification=expected,
        actionsStarted=len(value['actions']),routeRecords=len(routes),stateEvents=len(states),audioPairs=32,
        historicalCause='NOT_PROVEN',qualification='NOT_RUN')

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('build',type=Path);args=parser.parse_args()
    out=Path(tempfile.mkdtemp(prefix='control-',dir=BASE));print(json.dumps(dict(output=str(out))),flush=True)
    failure=None;method={};cases=[]
    try:
        method=prepare(out,args.build.resolve())
        for mode,observed in [('focus-loss',True),('resize',True),('ordinary-default',False),('ordinary-on',True)]:
            folder=out/mode;folder.mkdir();environment=os.environ.copy();environment.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK',None)
            if observed:environment['AI_GAME_PLAYER_OBSERVE_UI_WORK']='1'
            command=[sys.executable,'-X','utf8',method['generated'],method['binary'],method['package'],str(folder),mode]
            print(json.dumps(dict(phase='window',mode=mode,command=command)),flush=True)
            run=subprocess.run(command,cwd=ROOT,env=environment,capture_output=True,text=True,encoding='utf8',timeout=90,creationflags=subprocess.CREATE_NO_WINDOW)
            write(folder/'process.json',dict(command=command,exit=run.returncode,uiObservation=environment.get('AI_GAME_PLAYER_OBSERVE_UI_WORK'),stdout=run.stdout,stderr=run.stderr))
            assert run.returncode==(1 if mode in ['focus-loss','resize'] else 0),run.stdout+run.stderr
            detail=assess(folder,mode);cases.append(dict(id=mode,status='PASS',details=detail));write(out/'progress.json',cases)
        for p,h in method['hashes'].items():assert sha(p)==h,p
    except Exception:failure=traceback.format_exc()
    report=dict(identity='r16-c2-native-event-causality/1',status='PASS' if failure is None else 'FAIL',qualification='NOT_RUN',
        cases=cases,failures=[] if failure is None else [failure],skips=[],changedInputs=[],hashes=method.get('hashes',{}),
        artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},scope=read(CONTRACT)['scope'],formalCasePromotion=False)
    write(out/'result.json',report);print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],failure=failure)))
    return 0 if failure is None else 1

if __name__=='__main__':raise SystemExit(main())
