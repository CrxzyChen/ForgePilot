"""Current GPU evidence: opaque preparation avoids bounds readback; blend fallback stays exact."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

root = Path.cwd()
neutral = Path(sys.argv[1]).resolve()
playback = Path(sys.argv[2]).resolve()
base = root / 'artifacts/r10-animation-nonblocking-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
frames = []
baseline = json.loads((neutral/'result.json').read_text(encoding='utf-8'))
assert digest(root/'scripts/r10/neutral-animation-glb.ts') == baseline['generatorHash']
for row in baseline['runs']:
    assets = neutral/f"materials-{row['materials']}"
    for sample in row['snapshots']:
        p = assets/f"tick-{sample['tick']}.json"
        assert digest(p) == sample['snapshotHash']
        frames.append({'root':str(assets),'snapshot':json.loads(p.read_text()),'mode':'clip','transparent':False})
frames += [{**f,'transparent':False} for f in json.loads(playback.read_text())['frames']]
# Owned test copy: add overlapping transparent actors without touching frozen input.
transparent = out/'transparent'
shutil.copytree(neutral/'materials-4',transparent)
snapshot = json.loads((transparent/'tick-30.json').read_text())
for p in transparent.glob('part-*.glb'):
    data = p.read_bytes()
    length, kind = struct.unpack_from('<II',data,12)
    assert kind == 0x4E4F534A
    document = json.loads(data[20:20+length])
    for material in document['materials']:
        material['alphaMode'] = 'BLEND'
        material['pbrMetallicRoughness']['baseColorFactor'][3] = 0.5
    encoded = json.dumps(document,separators=(',',':')).encode()
    encoded += b' '*((-len(encoded))%4)
    tail = data[20+length:]
    p.write_bytes(struct.pack('<III',0x46546C67,2,20+len(encoded)+len(tail))+struct.pack('<II',len(encoded),kind)+encoded+tail)
for draw in snapshot['payload']['drawables']:
    draw['asset']['derivedHash'] = digest(transparent/draw['asset']['projectPath'])
    actor = int(draw['objectId'].split(':')[1])
    draw['transform3d']['position'] = [0.15 if actor else -0.15,0,0.1 if actor else -0.1]
frames.append({'root':str(transparent),'snapshot':snapshot,'mode':'clip-blend-overlap','transparent':True})
fixture = out/'fixture.json'
fixture.write_text(json.dumps({'frames':frames}),encoding='utf-8')
paths = [root/'Cargo.toml',root/'Cargo.lock',Path(__file__),root/'docs/testing/R10-ANIMATION-NONBLOCKING-v1.json',fixture]
paths += list((root/'crates/player/src').rglob('*.rs')) + list((root/'crates/player/src').glob('*.wgsl'))
paths += list((root/'crates/animation/src').rglob('*.rs')) + [root/'crates/animation/Cargo.toml']
for folder in [neutral,playback.parent,transparent]:
    paths += [p for p in folder.rglob('*') if p.is_file()]
hashes = lambda: {str(p):digest(p) for p in paths}
before = hashes()
report = {'status':'FAIL','qualification':'NOT_RUN','hashes':before}
try:
    build = subprocess.run(['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','--no-run','--message-format=json'],capture_output=True,text=True,encoding='utf-8',timeout=600)
    (out/'build.log').write_text(build.stdout+'\n'+build.stderr,encoding='utf-8')
    assert build.returncode == 0, build.stderr[-3000:]
    bins = [Path(row['executable']) for line in build.stdout.splitlines() if (row:=json.loads(line)).get('reason')=='compiler-artifact' and row.get('executable') and row.get('profile',{}).get('test')]
    assert len(bins)==1
    report['binary']={'path':str(bins[0]),'sha256':digest(bins[0])}
    env = {**os.environ,'R10_NONBLOCKING_FIXTURE':str(fixture),'R10_NONBLOCKING_OUTPUT':str(out)}
    for name,args in [('gpu',['--exact','animation_nonblocking_test::opaque_draws_do_not_map_or_wait_and_keep_exact_pixels','--ignored','--nocapture']),('analytic',['gpu_skin_positions_match_analytic_reference','--ignored','--nocapture']),('regression',['animation_','--nocapture'])]:
        run = subprocess.run([str(bins[0]),*args],env=env,capture_output=True,text=True,encoding='utf-8',timeout=240)
        (out/f'{name}.log').write_text(run.stdout+'\n'+run.stderr,encoding='utf-8')
        assert run.returncode==0 and 'test result: ok.' in run.stdout, run.stdout[-2500:]+run.stderr[-2000:]
        if name != 'regression': assert '1 passed; 0 failed' in run.stdout
    assert hashes()==before
    assert digest(bins[0])==report['binary']['sha256']
    report['native']=json.loads((out/'native-result.json').read_text())
    report['outputs']={p.name:digest(p) for p in out.glob('*.png')}
    report['status']='PASS'
except Exception as error:
    report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
