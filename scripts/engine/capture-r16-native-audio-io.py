"""One frozen off/on ordinary Release window pair; never rerun either arm."""
import hashlib,json,subprocess,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def admitted(p):
    r=read(p);assert r['status']=='PASS' and not r.get('skips') and not r.get('changedInputs'),p
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():assert sha(q)==h,q
    return r
def main():
    build_path=Path(sys.argv[1]).resolve();build=admitted(build_path);method=read(build['method']);base=build_path.parent
    contract=read(method['contract']);assert sha(method['contract'])==method['contractSha256']
    source_path=ROOT/contract['sources']['originalPackage'];packet_path=ROOT/contract['sources']['originalPacketObserver']
    source=admitted(source_path);packet=admitted(packet_path)
    assert contract['identity']=='r16-native-audio-io-input-observation/1'
    fixture=source['cases'][0]['details'];observer=Path(packet['cases'][0]['details']['root'])/'target/debug/r16-wasapi-packet-observer.exe'
    binary=Path(build['binary']);helper=base/'capture.py'
    out=Path(tempfile.mkdtemp(prefix='pair-io-',dir=base));groups=[]
    hashes={**build['hashes'],**source['hashes'],**packet['hashes']}
    for p in [build_path,source_path,packet_path,binary,helper,Path(__file__).resolve()]:hashes[str(p)]=sha(p)
    pair=dict(identity=contract['identity'],status='FROZEN_BEFORE_CAPTURE',groups=['off','on'],build=str(build_path),binary=str(binary),
        originalPackage=fixture['package'],hashes=hashes,rootProductChanged=False,qualification='NOT_RUN',rerunPolicy='One pair only, off then on; retain each actual outcome.')
    write(out/'pair-method.json',pair)
    for enabled in [False,True]:
        name='on' if enabled else 'off';folder=out/name;folder.mkdir();destination=folder/'capture'
        group=dict(name=name,status='FAIL',enabled=enabled);groups.append(group)
        try:
            command=[sys.executable,'-X','utf8',str(helper),str(binary),fixture['package'],str(observer),str(destination),'--cursor-trace']
            if enabled:command.append('--work-trace')
            print(json.dumps(dict(phase='capture',name=name,destination=str(destination))),flush=True)
            run=subprocess.run(command,cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=75,creationflags=subprocess.CREATE_NO_WINDOW)
            write(folder/'process.json',dict(command=command,exit=run.returncode,stdout=run.stdout,stderr=run.stderr))
            assert run.returncode==0,run.stdout+run.stderr
            raw=read(destination/'result.json');assert raw['status']=='CAPTURED_NOT_QUALIFIED' and raw['lastTick']>=700
            assert raw['playerExit']==raw['observerExit']==0 and raw['workTraceEnabled']==enabled
            packets=read(destination/'loopback/capture.json');assert not packets['errors'] and not packets['overrun']
            gate=dict(identity='r16-native-audio-io-ordinary-capture/1',status='PASS',qualification='NOT_RUN',
                cases=[dict(id='ordinary-Release-700ticks32voices-and-continuous-endpoint',status='PASS',details=dict(destination=str(destination),binary=str(binary)))],
                hashes=hashes,artifactHashes={str(p):sha(p) for p in folder.rglob('*') if p.is_file()},failures=[],skips=[],changedInputs=[],
                scope='Actual isolated ordinary Release window and raw PCM. New work/mixer and original sound/clock validation separate; no full performance qualification.')
            gate_path=folder/'capture-receipt.json';write(gate_path,gate);group.update(status='CAPTURED_NOT_QUALIFIED',capture=str(gate_path),raw=str(destination/'result.json'),lastTick=raw['lastTick'])
            for label,command in [
                ('signal',[sys.executable,'-X','utf8',str(ROOT/contract['sources']['originalSignalChecker']),str(gate_path)]),
                ('clocks',[sys.executable,'-X','utf8',str(ROOT/contract['sources']['originalClockChecker']),str(gate_path),'--lifecycle-v2'])]:
                check=subprocess.run(command,cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=75,creationflags=subprocess.CREATE_NO_WINDOW)
                write(folder/(label+'-process.json'),dict(command=command,exit=check.returncode,stdout=check.stdout,stderr=check.stderr))
                metadata=json.loads(check.stdout.strip().splitlines()[-1]);group[label]=metadata['path'];group[label+'Status']=metadata['status']
                r=read(metadata['path']);expected=15 if label=='signal' else 9
                assert r['status']==metadata['status'],metadata
                group[label+'CasesExecuted']=len(r['cases']);group[label+'CasesNotRun']=expected-len(r['cases'])
                assert 0<=len(r['cases'])<=expected
                if r['status']=='PASS':
                    assert len(r['cases'])==expected and all(c['status']=='PASS' for c in r['cases']) and check.returncode==0
                else:
                    assert check.returncode!=0 and (r.get('failures') or any(c['status']!='PASS' for c in r['cases']))
            group['status']='PASS' if group['signalStatus']==group['clocksStatus']=='PASS' else 'FAIL'
        except Exception:group['error']=traceback.format_exc()
        write(out/'progress.json',groups);print(json.dumps(group),flush=True)
        if 'capture' not in group:break
    changed=[p for p,h in hashes.items() if sha(p)!=h]
    result=dict(identity='r16-native-audio-io-ordinary-pair/1',status='PASS' if len(groups)==2 and all(g['status']=='PASS' for g in groups) and not changed else 'FAIL',
        qualification='NOT_RUN',groups=groups,hashes=hashes,changedInputs=changed,skips=[],failures=[g for g in groups if g['status']!='PASS'],
        artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},rootProductChanged=False,
        scope='One isolated ordinary off/on pair; actual original signal and clock assertions. Work and contribution audit separate; no formal P85-02 acceptance.')
    write(out/'result.json',result);print(json.dumps(dict(status=result['status'],path=str(out/'result.json'))),flush=True)
    return 0 if result['status']=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
