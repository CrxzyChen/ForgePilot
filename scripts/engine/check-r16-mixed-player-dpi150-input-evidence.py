"""Original independent input audit plus actual attached-monitor evidence."""
from pathlib import Path
audit_source = Path('scripts/engine/check-r16-mixed-player-input-evidence.py')
prefix = audit_source.read_text(encoding='utf8').split('\ndef prior_capture():',1)[0]
exec(compile(prefix, str(audit_source), 'exec'))
hashes[str(audit_source)] = digest(audit_source)

def actual_monitor():
    for item,r in zip(gate['cases'],results):
        selected=r['monitorSelection'];monitor=selected['selected']
        assert selected['readOnlyDisplayConfiguration']
        assert monitor in selected['inventory'] and monitor['effectiveDpiHR']==0 and monitor['effectiveDpi']==[144,144]
        assert selected['verifiedWindowDpi']==144 and r['dpi']==1.5
        assert r['clientPhysical']==[1920,1080]
        left,top,right,bottom=monitor['workPhysical'];x,y,xx,yy=selected['initialOuterPhysical']
        assert left<=x<xx<=right and top<=y<yy<=bottom
        if 'wheel' not in r:
            assert r['resizes']==[{'logical':[1200,680],'physical':[1800,1020],'dpi':1.5},
                                  {'logical':[1280,720],'physical':[1920,1080],'dpi':1.5}]
        assert all(c['status']=='PASS' for c in r['cases'])
        wrapper=read(Path(item['details']['receipt']).parent/'process.json')['command'][3]
        assert wrapper.replace('\\','/').endswith('/check-r16-mixed-player-dpi150-input-window.py')
    return {'actualGetDpiForWindow':144,'scale':1.5,'windows':8,'originalPhaseAssertions':65,
            'monitorDevice':results[0]['monitorSelection']['selected']['device'],
            'displaySettingChanges':0,'DPI200':'NOT_RUN'}

case('eight-owned-windows-actual144DPI-and-original-resize-geometry',actual_monitor)
base=Path('artifacts/engine-functional/r16-mixed-player-dpi150-input-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-mixed-player-dpi150-input-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':hashes}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
