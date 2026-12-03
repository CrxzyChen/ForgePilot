"""Unchanged aggregate glyph audit plus actual192DPI monitor identity."""
from pathlib import Path
audit_source = Path('scripts/engine/check-r16-mixed-player-glyph-evidence.py')
prefix = audit_source.read_text(encoding='utf8').split('\nbase=Path(',1)[0]
old_font = 'third-party/noto-sans-sc/NotoSansSC.ttf'
new_font = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'
assert prefix.count(old_font) == 1
prefix = prefix.replace(old_font, new_font)
exec(compile(prefix, str(audit_source), 'exec'))
hashes[new_font] = digest(new_font)
hashes[str(audit_source)] = digest(audit_source)

def actual_monitor():
    for c,r in zip(gate['cases'],results):
        selected=r['monitorSelection'];monitor=selected['selected']
        assert selected['readOnlyDisplayConfiguration']
        assert monitor in selected['inventory'] and monitor['effectiveDpiHR']==0 and monitor['effectiveDpi']==[192,192]
        assert selected['verifiedWindowDpi']==192 and r['dpi']==2
        before=r['close']['close']['nativeUiRetirement']['before']
        assert before['dpi']==2 and before['viewport']==[1280,720]
        left,top,right,bottom=monitor['workPhysical'];x,y,xx,yy=selected['initialPanelPhysical']
        assert left<=x<xx<=right and top<=y<yy<=bottom
        command=read(Path(c['details']['receipt']).parent/'process.json')['command']
        assert command[3].replace('\\','/').endswith('/check-r16-mixed-player-dpi200-glyph-window.py')
    return {'actualGetDpiForWindow':192,'actualUIOwnerDPI':2,'ordinaryWindows':2,
            'displaySettingChanges':0,'wholeDecoratedWindowFit':False,'perFrameResidency':'NOT_OBSERVED'}

case('cold-and-pressure-windows-actual192DPI-and-owned-monitor-geometry',actual_monitor)
base=Path('artifacts/engine-functional/r16-mixed-player-dpi200-glyph-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,
        'failures':[c for c in cases if c['status']=='FAIL'],'skips':[],'hashes':hashes,'qualification':'NOT_RUN',
        'scope':'Actual192DPI current ordinary Release mixed aggregate glyph pressure only'}
(out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':report['status'],'passed':sum(c['status']=='PASS' for c in cases),'failed':len(report['failures']),'receipt':str(out/'result.json'),'failures':report['failures']}))
sys.exit(0 if report['status']=='PASS' else 1)
