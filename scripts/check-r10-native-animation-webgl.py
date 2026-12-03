import hashlib,json,subprocess,sys,tempfile
from pathlib import Path
from PIL import Image
root=Path.cwd();base=root/'artifacts/r10-native-animation-webgl-v1';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
paths=[Path(__file__),root/'scripts/r10/native-animation-webgl.ts',root/'docs/testing/R10-NATIVE-ANIMATION-WEBGL-v1.json',root/'target/debug/ai-game-player.exe',root/'package.json',root/'package-lock.json']
for folder in ['studio/animation','studio/model','studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler','studio/electron/renderer']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
reference=root/'artifacts/r10-native-animation-projection-v1/run-bvpv1z9z'
paths += [p for p in (reference/'inputs').rglob('*') if p.is_file()]
paths += list(reference.glob('*-native.png'))
hashes=lambda:{str(p):digest(p) for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before,'comparisons':[]}
def foreground(path):
    with Image.open(path) as im:
        assert im.size==(320,240)
        pixels=im.convert('RGBA').tobytes()
    return {i//4 for i in range(0,len(pixels),4) if pixels[i+1]>pixels[i]+10 and pixels[i+2]>pixels[i]+10}
def centroid(points):return (sum(i%320 for i in points)/len(points),sum(i//320 for i in points)/len(points))
try:
    run=subprocess.run(['node','scripts/r10/native-animation-webgl.ts',str(out/'electron')],capture_output=True,text=True,encoding='utf-8',timeout=300)
    (out/'run.log').write_text(run.stdout+'\n'+run.stderr,encoding='utf-8')
    assert run.returncode==0,run.stdout[-1000:]+run.stderr[-4000:]
    report['webgl']=json.loads((out/'electron/webgl.json').read_text())
    assert len(report['webgl']['frames'])==12
    for frame in report['webgl']['frames']:
        name=f"m{frame['materials']}-t{frame['tick']}"
        actual=out/f'electron/{name}.png';native=reference/f'{name}-native.png'
        a,b=foreground(actual),foreground(native)
        iou=len(a&b)/len(a|b);deltas=[]
        for side in [0,1]:
            aa={i for i in a if (0 if i%320<160 else 1)==side}
            bb={i for i in b if (0 if i%320<160 else 1)==side}
            assert len(aa)>50 and len(bb)>50
            x,y=centroid(aa);xx,yy=centroid(bb)
            deltas.append(((x-xx)**2+(y-yy)**2)**0.5)
        row={'frame':name,'iou':iou,'actorCentroidDeltas':deltas,'imageHash':digest(actual)}
        report['comparisons'].append(row)
        assert iou>=0.98 and max(deltas)<=1,json.dumps(row)
    assert hashes()==before,'Source, fixture or binary changed during check'
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
