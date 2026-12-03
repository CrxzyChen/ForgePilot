"""Real Player GPU comparison and Studio revision guard; owns copies of inputs."""
import hashlib,json,os,shutil,subprocess,sys,tempfile
from pathlib import Path
root=Path.cwd();base=root/'artifacts/r10-animation-render-identity-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));inputs=out/'inputs'
for count in [1,4,8]:
    shutil.copytree(root/f'artifacts/r10-animation-playback-input-v1/materials-{count}',inputs/f'materials-{count}')
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
paths=[root/'Cargo.toml',root/'Cargo.lock',Path(__file__),root/'scripts/check-r10-animation-render-identity.ts',root/'docs/testing/R10-ANIMATION-RENDER-IDENTITY-v1.json']
paths += [root/'docs/testing/R10-ANIMATION-HASH-REUSE-v1.json']
for folder in ['crates/player/src','crates/animation','studio/animation']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
paths += [p for p in inputs.rglob('*') if p.is_file()]
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before}
def run(name,args,env=None):
    p=subprocess.run(args,env=env,capture_output=True,text=True,encoding='utf-8',timeout=900)
    (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8')
    assert p.returncode==0,p.stdout[-2000:]+p.stderr[-2000:]
    return p
try:
    run('studio',['node','scripts/check-r10-animation-render-identity.ts',str(inputs)])
    p=run('build',['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','--no-run','--message-format=json'])
    bins=[Path(row['executable']) for line in p.stdout.splitlines() if (row:=json.loads(line)).get('reason')=='compiler-artifact' and row.get('executable') and row.get('profile',{}).get('test')]
    assert len(bins)==1
    report['binary']={'path':str(bins[0]),'sha256':digest(bins[0])}
    env={**os.environ,'R10_ANIMATION_IDENTITY_INPUT':str(inputs),'R10_ANIMATION_IDENTITY_OUTPUT':str(out)}
    p=run('gpu',[str(bins[0]),'--exact','animation_render_identity_test::native_animation_binding_hash_preserves_pixels_and_rejects_changed_source','--ignored','--nocapture'],env)
    assert '1 passed; 0 failed' in p.stdout
    run('regression',[str(bins[0]),'animation_','--nocapture'],env)
    pressure=out/'pressure';pressure.mkdir()
    p=run('pressure',[str(bins[0]),'--exact','animation_frame_io::pressure_tests::frame_read_pressure_and_inventory_are_fail_closed','--ignored','--nocapture'],{**env,'AIGAME_FRAME_PRESSURE_OUTPUT':str(pressure)})
    assert '1 passed; 0 failed' in p.stdout
    assert hashes()==before,'Sources changed during evidence run'
    assert digest(bins[0])==report['binary']['sha256']
    report['images']={p.name:digest(p) for p in out.glob('*.png')}
    assert len(report['images'])==12
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
