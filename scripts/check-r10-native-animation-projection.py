"""Ordinary compiler -> Studio session -> embedded Player -> actual GPU parity."""
import hashlib,json,os,subprocess,sys,tempfile
from pathlib import Path
mixed='--mixed' in sys.argv
reuse=[arg for arg in sys.argv[1:] if arg!='--mixed']
root=Path.cwd();base=root/('artifacts/r10-native-animation-mixed-v1' if mixed else 'artifacts/r10-native-animation-projection-v1');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
paths=[root/'Cargo.toml',root/'Cargo.lock',Path(__file__),root/'scripts/r10/native-animation-projection-fixture.ts',root/'docs/testing/R10-NATIVE-ANIMATION-PROJECTION-v1.json',root/'docs/testing/R10-NATIVE-ANIMATION-SKINS-v1.json']
paths += [root/p for p in ['docs/testing/R10-NATIVE-ANIMATION-DEFAULT-v1.json','scripts/r10/check-animation-resource-revision.ts','studio/electron/renderer/animation-resource-loader.ts']]
paths += [root/p for p in ['docs/testing/R10-NATIVE-ANIMATION-MIXED-v1.json','studio/workspace/native-player-package.ts','studio/compiler/native-animation-delivery.ts']]
for folder in ['crates/engine-runtime','crates/player/src','crates/animation','studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler','studio/animation']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before}
def run(name,args,env=None):
    p=subprocess.run(args,env=env,capture_output=True,text=True,encoding='utf-8',timeout=900)
    (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8')
    assert p.returncode==0,p.stdout[-2500:]+p.stderr[-2500:]
    return p
try:
    if reuse:
        previous=Path(reuse[0]);old=json.loads((previous/'result.json').read_text())
        host_paths=[str(p) for p in paths if p==root/'Cargo.toml' or p==root/'Cargo.lock' or (root/'crates/engine-runtime') in p.parents or (root/'crates/animation') in p.parents]
        assert all(old['hashes'].get(p)==before[p] for p in host_paths)
        assert digest(root/'target/debug/game-runtime.exe')==old['hostBinary']
        report['reusedHostChecks']=str(previous)
        for name in ['host-tests','host-build']:(out/f'{name}.log').write_text((previous/f'{name}.log').read_text(encoding='utf-8'),encoding='utf-8')
    else:
        run('host-tests',['cargo','test','--locked','-p','ai-game-runtime','--','--nocapture'])
        run('host-build',['cargo','build','--locked','-p','ai-game-runtime','--bin','game-runtime'])
    binary=root/'target/debug/game-runtime.exe';report['hostBinary']=digest(binary)
    inputs=out/'inputs';run('studio',['node','scripts/r10/native-animation-projection-fixture.ts',str(inputs)]+(['--mixed'] if mixed else []))
    report['fixtureHash']=digest(inputs/'fixture.json')
    input_hashes=lambda:{str(p.relative_to(inputs)):digest(p) for p in inputs.rglob('*') if p.is_file()}
    report['fixtureFiles']=input_hashes()
    run('resource-revisions',['node','scripts/r10/check-animation-resource-revision.ts'])
    p=run('player-build',['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','--no-run','--message-format=json'])
    bins=[Path(row['executable']) for line in p.stdout.splitlines() if (row:=json.loads(line)).get('reason')=='compiler-artifact' and row.get('executable') and row.get('profile',{}).get('test')]
    assert len(bins)==1;report['playerBinary']={'path':str(bins[0]),'sha256':digest(bins[0])}
    env={**os.environ,'R10_NATIVE_ANIMATION_FIXTURE':str(inputs/'fixture.json'),'R10_NATIVE_ANIMATION_OUTPUT':str(out)}
    p=run('gpu',[str(bins[0]),'--exact','native_animation_projection_test::ordinary_animation_clocks_project_identically_in_studio_and_player','--ignored','--nocapture'],env)
    assert '1 passed; 0 failed' in p.stdout
    run('native-player-regression',[str(bins[0]),'native_player::tests::','--nocapture'])
    assert hashes()==before,'Sources changed during evidence run'
    assert input_hashes()==report['fixtureFiles'],'Fixture files changed during evidence run'
    assert digest(binary)==report['hostBinary'] and digest(bins[0])==report['playerBinary']['sha256']
    report['images']={p.name:digest(p) for p in out.glob('*.png')};assert len(report['images'])==24
    if mixed:
        from PIL import Image
        counts=[]
        for path in out.glob('*.png'):
            with Image.open(path) as im:
                count=sum(1 for r,g,b,a in im.convert('RGBA').getdata() if r>200 and g<80 and b>200 and a>200)
            assert count>0,'Mixed overlay missing'
            counts.append(count)
        report['overlayPixels']=counts
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
