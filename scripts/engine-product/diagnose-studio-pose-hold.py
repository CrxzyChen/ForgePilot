"""Retain failed hold assertions; add bounded diagnostics, never qualification."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='studio-pose-hold-diagnostic-', dir=root/'artifacts/engine-product/N08'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: Path(p).read_text(encoding='utf-8')
prepared = Path(sys.argv[1]).resolve()
assert all(arg in ['--native-observation', '--focus-release-control'] for arg in sys.argv[2:])
focus_control = '--focus-release-control' in sys.argv[2:]
native_observation = '--native-observation' in sys.argv[2:] or focus_control
parent = root/'scripts/engine-product/check-studio-pose-input.mjs'
collector = root/'scripts/engine-product/collect-studio-pose-input.py'
hashes = {str(p): sha(p) for p in [prepared, parent, collector, Path(__file__), root/'target/release/ai-game-player.exe']}

def replace(source, old, new):
    assert source.count(old) == 1, old
    return source.replace(old, new)

py = read(collector)
py = replace(py, "Path(__file__).with_name('collect-native-pose-input.py')", repr(str(root/'scripts/engine-product/collect-native-pose-input.py')))
# Keep a Path as the original code expects, with only the location relocated.
py = replace(py, 'native_method='+repr(str(root/'scripts/engine-product/collect-native-pose-input.py')), 'native_method=Path('+repr(str(root/'scripts/engine-product/collect-native-pose-input.py'))+')')
py = replace(py, "exec(compile(prefix,str(native_method),'exec'))",
             "prefix=prefix.replace('base=Path(__file__).resolve().parents[2]', " +
             repr('base=Path('+repr(str(root))+')') + ")\nexec(compile(prefix,str(native_method),'exec'))")
probe = '''
user.GetForegroundWindow.restype=wintypes.HWND
user.GetKeyboardLayout.argtypes=[wintypes.DWORD];user.GetKeyboardLayout.restype=wintypes.HANDLE
user.GetAsyncKeyState.argtypes=[ctypes.c_int];user.GetAsyncKeyState.restype=ctypes.c_short
probe_started=time.perf_counter();last_probe=0
def window_probe():
    title=ctypes.create_unicode_buffer(512);user.GetWindowTextW(hwnd,title,512)
    pid=wintypes.DWORD();thread=user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
    return dict(atMs=(time.perf_counter()-probe_started)*1000,title=title.value,
                foreground=int(user.GetForegroundWindow() or 0),target=int(hwnd),
                targetLayout=int(user.GetKeyboardLayout(thread) or 0),
                ownLayout=int(user.GetKeyboardLayout(0) or 0),
                physicalTestKeyDown=bool(user.GetAsyncKeyState(0x44)&0x8000))
original_post=post_key
def post_key(value):
    row=window_probe();row.update(value=value,scan=int(user.MapVirtualKeyW(0x44,0)))
    report.setdefault('postedKeys',[]).append(row);original_post(value)
original_pose=pose
def pose():
    global last_probe
    if time.perf_counter()-last_probe>=.1:
        assert len(report.setdefault('windowTimeline',[]))<600
        report['windowTimeline'].append(window_probe());last_probe=time.perf_counter()
    return original_pose()
'''
py = replace(py, '\ntry:\n    child=OwnedChild', probe+'\ntry:\n    child=OwnedChild')
if focus_control:
    py = replace(py, '    open_observer()\n', '''    open_observer()
    owned(hwnd)
    assert user.PostMessageW(hwnd,0x0086,1,0)  # WM_NCACTIVATE, active.
    assert user.PostMessageW(hwnd,0x0007,0,0)  # WM_SETFOCUS.
    report['focusControlInitialization']=['WM_NCACTIVATE','WM_SETFOCUS']
    time.sleep(.1)
''')
    py = replace(py, "report.setdefault('postedKeys',[]).append(row);original_post(value)",
                 """report.setdefault('postedKeys',[]).append(row);original_post(value)
    if value==1 and not report.get('focusReleaseControl'):
        # Deliberately exercise the ordinary focus-loss event handler on this
        # owned window. This is a posted control, not proof of physical focus.
        time.sleep(.05);owned(hwnd);assert user.PostMessageW(hwnd,0x0008,0,0)
        report['focusReleaseControl']=dict(message='WM_KILLFOCUS',afterPressMs=50,physicalFocusChange='NOT_CLAIMED')""")
py_path = out/'collector.py';py_path.write_text(py, encoding='utf-8')
js = read(parent)
js = replace(js, "'../engine/evidence.ts'", json.dumps((root/'scripts/engine/evidence.ts').as_uri()))
js = replace(js, "resolve('scripts/engine-product/collect-studio-pose-input.py')", json.dumps(str(py_path)))
js = replace(js, 'let child,exit,cdp,ended=false;', 'let child,exit,cdp,ended=false,stateTimer,stateBusy=false;')
js = replace(js, ' const capture=await new Promise', ''' report.controlTimeline=[];
 stateTimer=setInterval(async()=>{if(stateBusy||ended)return;stateBusy=true;
  try{if(report.controlTimeline.length<120)report.controlTimeline.push({at:Date.now(),state:await command('status')});}
  catch(error){report.controlTimeline.push({at:Date.now(),error:String(error)});}finally{stateBusy=false;}
 },500);
 const capture=await new Promise''')
js = replace(js, ' report.capture=capture;', ' clearInterval(stateTimer);report.capture=capture;')
js = replace(js, 'finally{if(cdp', 'finally{clearInterval(stateTimer);report.diagnosticOnly=true;report.performanceQualification="NOT_RUN_DIAGNOSTIC";if(cdp')
if native_observation:
    js = replace(js, 'appendFileSync, mkdtempSync,', 'appendFileSync, mkdirSync, existsSync, mkdtempSync,')
    js = replace(js, "try{\n const env=", "const observationDirectory=join(out,'native-observation');mkdirSync(observationDirectory);\ntry{\n const env=")
    js = replace(js, 'delete env.ELECTRON_RUN_AS_NODE;', 'delete env.ELECTRON_RUN_AS_NODE;env.AIGAME_NATIVE_PREVIEW_OBSERVATION=JSON.stringify({version:"native-game-host-observation/1",frames:4200,directory:observationDirectory});')
    js = replace(js, 'cdp?.close();writeFileSync(join(out,', '''cdp?.close();
if(report.beforeInput){const path=join(observationDirectory,report.beforeInput.owner.replace(':','-')+'.json');
 if(existsSync(path))report.nativeObservation={path,sha256:hashFile(path)};}
writeFileSync(join(out,''')
js_path = out/'harness.mjs';js_path.write_text(js, encoding='utf-8')
report = dict(identity='studio-pose-hold-diagnostic/1', status='RUNNING', sourceHashes=hashes,
              generated={str(p): sha(p) for p in [py_path, js_path]}, qualification='NOT_RUN_DIAGNOSTIC',nativeObservation=native_observation,focusReleaseControl=focus_control)
(out/'method.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
child = subprocess.run(['node', str(js_path), str(prepared)], cwd=root, capture_output=True, text=True,
                       encoding='utf-8', timeout=220, creationflags=subprocess.CREATE_NO_WINDOW)
(out/'stdout.txt').write_text(child.stdout, encoding='utf-8');(out/'stderr.txt').write_text(child.stderr, encoding='utf-8')
report['exitCode']=child.returncode
report['capture']=json.loads(child.stdout.strip().splitlines()[-1])
report['status']='DIAGNOSTIC_CAPTURED' if child.returncode==0 else 'DIAGNOSTIC_FAILURE_CAPTURED'
for p,h in hashes.items(): assert sha(p)==h,p
(out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(dict(out=str(out),status=report['status'],capture=report['capture']['out'])))
