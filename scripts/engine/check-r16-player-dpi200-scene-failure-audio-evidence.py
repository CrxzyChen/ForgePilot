"""Original failed-session audit plus actual192DPI ownership and composed pixels."""
from pathlib import Path
audit_source=Path('scripts/engine/check-r16-player-scene-failure-audio-evidence.py')
prefix=audit_source.read_text(encoding='utf8').split('\nbase=Path(',1)[0]
exec(compile(prefix,str(audit_source),'exec'))
hashes[str(audit_source)]=digest(audit_source)
from PIL import Image

def actual_monitor():
    windows=0;images=0
    expected={"assert report['dpi'] == 1":"assert report['dpi'] == 2",
              "assert report['clientPhysical'] == [1280, 720]":"assert report['clientPhysical'] == [2560, 1440]"}
    for gate,helper in [(normal,'check-r16-mixed-player-scene-window.py'),(supplement,'check-r16-mixed-player-scene-failure-audio.py')]:
        for c in gate['cases']:
            root=Path(c['details']['receipt']).parent;r=read(root/'result.json')
            assert r['geometrySpecialization']==expected and r['originalHelper']==helper
            s=r['monitorSelection'];m=s['selected']
            assert s['readOnlyDisplayConfiguration'] and m in s['inventory']
            assert s['verifiedWindowDpi']==192 and m['effectiveDpi']==[192,192] and m['effectiveDpiHR']==0
            assert r['dpi']==2 and r['clientPhysical']==[2560,1440]
            left,top,right,bottom=m['workPhysical'];x,y,xx,yy=s['initialPanelPhysical']
            assert left<=x<xx<=right and top<=y<yy<=bottom
            if gate is supplement:
                im=Image.open(root/'initial-main.png').convert('RGB');assert im.size==(1280,1160)
                pixels=[list(im.getpixel((round((x-40)*2),round((y-40)*2)))) for x,y in [(62,594),(74,594),(62,606),(74,606)]]
                assert pixels==[[255,0,0],[0,255,0],[0,0,255],[255,255,255]]
                images+=1
            windows+=1
    return {'actual192DPIWindows':windows,'additionalFailureComposedPNGs':images,'systemDisplayChanges':0,'wholeDecoratedWindowFit':False}

case('all-five-windows-actual192DPI-and-two-additional-failure-composed-images',actual_monitor)
base=Path('artifacts/engine-functional/r16-player-dpi200-scene-failure-audio-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-player-dpi200-scene-failure-audio-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':hashes}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
