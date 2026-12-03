"""Controlled actual focus loss on the same ordinary pose fixture; no qualification."""
import sys,json
from pathlib import Path
source_path=Path(__file__).with_name('collect-native-pose-input.py')
source=source_path.read_text(encoding='utf-8')
exec(compile(source.split('\ntry:\n    with ')[0],str(source_path),'exec'))
user.GetForegroundWindow.restype=wintypes.HWND
user.SetForegroundWindow.argtypes=[wintypes.HWND];user.SetForegroundWindow.restype=wintypes.BOOL
previous=user.GetForegroundWindow();assert previous
report.update(scope='CONTROLLED_FOCUS_RELEASE_NOT_PERFORMANCE',focus=[])
def focus_to(target):
    assert user.SetForegroundWindow(target),'FOREGROUND_PRECONDITION_REFUSED'
    wait(lambda:user.GetForegroundWindow()==target,2)
    report['focus'].append(dict(at=time.perf_counter(),foreground=int(target)))
try:
    with (root/'stdout.txt').open('w',encoding='utf-8') as so,(root/'stderr.txt').open('w',encoding='utf-8') as se:
        child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=so,stderr=se,cwd=root)
        report['pid']=child.pid;hwnd=wait(window,10);owned(hwnd)
        assert previous!=hwnd
        assert user.SetWindowPos(hwnd,wintypes.HWND(-1),0,0,0,0,0x01|0x02|0x10)
        open_observer();focus_to(hwnd)
        wait(lambda:any(r.get('stage')=='present-submitted' and r.get('tick',0)>=720 for r in trace()),90)
        post_key(True);wait(lambda:match(1),2)
        report['heldBeforeBlur']=pose()
        focus_to(previous);wait(lambda:match(0),2)
        report['heldAfterBlur']=pose()
        bind_posted_input_focus()
        focus_to(hwnd)
        try:check_sample_focus()
        except AssertionError as error:
            assert str(error)=='POSE_INPUT_FOCUS_CHANGED_DURING_MEASUREMENT'
            report['focusGuardRejected']=True
        else:raise AssertionError('FOCUS_GUARD_ACCEPTED_INTERRUPTED_WINDOW')
        focus_to(previous)
        owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0)
        child.wait(timeout=5);assert child.returncode==0
    rows=trace();keys=[r for r in rows if r.get('stage')=='key-received']
    commits=[r for r in rows if r.get('stage')=='inputs-committed' and r['details']['sequences']]
    assert len(keys)==1 and keys[0]['details']['pressed'] is True,keys
    assert [r['details']['sequences'] for r in commits]==[[1],[2]],commits
    report.update(status='PASS_CONTROLLED_FOCUS_RELEASE',keys=keys,commits=commits)
    close=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
    assert close['ok'] and close['close']['status']=='completed' and close['controllerWindowConstruction']['residentOutputsAfterClose']==0
    report['retirement']=close['close']
except Exception as error:report['failures'].append(str(error))
finally:
    if previous_bitmap:gdi.SelectObject(memory_dc,previous_bitmap)
    if bitmap:gdi.DeleteObject(bitmap)
    if memory_dc:gdi.DeleteDC(memory_dc)
    if screen_dc:user.ReleaseDC(None,screen_dc)
    if child and child.poll() is None:
        try:owned(hwnd);assert user.PostMessageW(hwnd,0x10,0,0);child.wait(timeout=5)
        except Exception:report['forced']=True;child.kill();child.wait(timeout=5)
    report['diagnosticMethod']={'path':str(Path(__file__).resolve()),'sha256':sha(__file__)}
    (root/'focus-result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(out=str(root),status=report['status'],failures=report['failures'])))
sys.exit(0 if report['status']=='PASS_CONTROLLED_FOCUS_RELEASE' else 1)
