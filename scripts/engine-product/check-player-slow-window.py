"""Real owned Player window controls; posted input is not physical-input latency evidence."""
import ctypes
from ctypes import wintypes
import json
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import time
import traceback

root = Path(__file__).resolve().parents[2]
prepared = Path(sys.argv[1]).resolve()
mode = sys.argv[2]
assert mode in ['close', 'overload']
fixture = json.loads((prepared / 'fixture.json').read_text(encoding='utf8'))
out = prepared / ('slow-' + mode)
out.mkdir()
binary = root / 'target/debug/ai-game-player.exe'
binary_hash = hashlib.sha256(binary.read_bytes()).hexdigest()
source_hash = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
report = dict(status='FAIL', checks=[], qualification='NOT_RUN', inputSource='Posted Win32 messages to test-owned HWND')
child = None
expected_title = json.loads(Path(fixture['packagePath']).read_text(encoding='utf8'))['project']['name']

def rows():
    result = []
    for line in (out / 'stderr.txt').read_text(encoding='utf8').splitlines():
        try:
            row = json.loads(line)
            result.append(row)
        except json.JSONDecodeError:
            pass
    return result

def observations():
    return [r for r in rows() if r.get('kind') == 'native-debug-observation/1']

def trace(stage):
    return [r for r in rows() if r.get('kind') == 'native-window-input-trace/1' and r['stage'] == stage]

def wait(predicate):
    end = time.perf_counter() + 8
    while time.perf_counter() < end:
        assert child.poll() is None, 'Player exited before control completed'
        value = predicate()
        if value:
            return value
        time.sleep(.01)
    raise AssertionError('Window control timed out')

def window():
    found = []
    @callback
    def visit(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        title = ctypes.create_unicode_buffer(512)
        user.GetWindowTextW(hwnd, title, len(title))
        if pid.value == child.pid and title.value.startswith(expected_title):
            found.append(hwnd)
        return True
    user.EnumWindows(visit, 0)
    return found[0] if found else None

def post(vk, pressed):
    scan = user.MapVirtualKeyW(vk, 0)
    assert user.PostMessageW(hwnd, 0x100 if pressed else 0x101, vk, 1 | scan << 16 | (0 if pressed else 3 << 30))

def control(vk, accepted=True):
    count = len(observations())
    post(vk, True)
    post(vk, False)
    row = wait(lambda: next((r for r in observations()[count:] if r['reason'] == 'control'), None))
    if accepted is not None:
        assert row['control']['accepted'] == accepted, row
    return row

try:
    env = dict(os.environ, LOCALAPPDATA=str(out / 'host-data'))
    with (out / 'stdout.txt').open('w',encoding='utf8') as stdout, (out / 'stderr.txt').open('w',encoding='utf8') as stderr:
        child=subprocess.Popen([str(binary),'--package',fixture['packagePath'],'--native-debug-controls',
            '--native-window-input-probe','--native-window-input-hold'],cwd=out,env=env,stdout=stdout,stderr=stderr)
        hwnd=wait(window)
        wait(lambda:trace('present-submitted'))
        assert user.PostMessageW(hwnd,0x86,1,0)
        assert user.PostMessageW(hwnd,0x7,0,0)
        assert not control(0x75)['paused']
        held=wait(lambda:next(iter(trace('hold-started')),None))
        start=time.perf_counter();post(0x44,True)
        received=wait(lambda:next((r for r in trace('input-decision') if r['atMicros']>held['atMicros'] and r['details']['accepted']),None))
        elapsed=(time.perf_counter()-start)*1000
        assert elapsed<=100, elapsed
        assert not trace('hold-finished'),'Input was not received during blocked Tick'
        report['inputServiceMs']=elapsed
        report['checks'].append('real-window-input-remains-live-during-500ms-worker-hold')
        if mode=='overload':
            wait(lambda:trace('hold-finished'))
            time.sleep(.03)
            rejected=control(0x75,False)
            assert rejected['control']['error']=='HOST_SCHEDULE_OVERLOAD_DEBT',rejected
            assert rejected['tick']==120 and rejected['scheduleOverloaded']
            # A blur produces one ordered release; late key-up must not duplicate it.
            assert user.PostMessageW(hwnd,0x8,0,0)
            assert user.PostMessageW(hwnd,0x86,0,0)
            time.sleep(.03)
            post(0x44,False)
            report['checks'].append('sustained-debt-is-visible-and-resume-cannot-reset-it')
            steps=0
            while True:
                before=control(0x76)
                wait(lambda:any(r['tick']==before['tick']+1 for r in trace('inputs-committed')))
                steps+=1
                resumed=control(0x75,None)
                if resumed['control']['accepted']:
                    assert not resumed['paused'];break
                assert resumed['control']['error']=='HOST_SCHEDULE_OVERLOAD_DEBT',resumed
                assert steps<60,'Debt did not drain under explicit steps'
            assert steps>=20,steps
            report['recoverySteps']=steps
            paused=control(0x75)
            assert paused['paused']
            time.sleep(.05)
            audit=paused['inputAudit']
            assert audit['accepted']==audit['applied']==2,audit
            assert audit['rejected']==audit['cancelled']==0,audit
            report['checks'].append('ordered-focus-release-and-explicit-step-debt-recovery')
        close=time.perf_counter()
        assert user.PostMessageW(hwnd,0x10,0,0)
        assert child.wait(timeout=2)==0
        report['closeMs']=(time.perf_counter()-close)*1000
        assert report['closeMs']<=2000
        final=next(r for r in observations() if r['reason']=='cancel-completed')
        audit=final['inputAudit']
        assert audit['accepted']==audit['applied']+audit['cancelled'] and audit['rejected']==0,audit
        if mode=='close':
            assert final['tick']==119,final['tick']
            assert audit['accepted']>=1 and audit['applied']==0,audit
            assert trace('hold-finished')[0]['details']['cancelled']
        report['checks'].append('close-cancels-inflight-worker-and-finalizes-every-accepted-input')
        assert hashlib.sha256(binary.read_bytes()).hexdigest()==binary_hash
        assert hashlib.sha256(Path(__file__).read_bytes()).hexdigest()==source_hash
        report.update(status='PASS',mode=mode,audit=audit,hashes={str(binary):binary_hash,str(Path(__file__).resolve()):source_hash},
            fixtureHashes={p:hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in fixture['files']},failures=[],skips=[],exitCode=child.returncode)
except Exception:
    report['error']=traceback.format_exc()
finally:
    if child and child.poll() is None:child.kill();child.wait()
    (out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:v for k,v in report.items() if k not in ['hashes','fixtureHashes','audit']}))
sys.exit(report['status']!='PASS')
