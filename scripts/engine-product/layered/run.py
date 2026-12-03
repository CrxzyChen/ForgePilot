"""One N11 ordinary replay using preserved launch/control/retirement bodies."""
from pathlib import Path
import argparse,json,os,subprocess
from sources import ROOT,native_sources,host_sources,write_new,sha
p=argparse.ArgumentParser();p.add_argument("mode",choices=["player","studio"]);p.add_argument("label");p.add_argument("--binding",required=True);a=p.parse_args()
assert a.label and all(c.islower() or c.isdigit() or c=="-" for c in a.label)
B=ROOT/"artifacts/engine-product/N11/ordinary";B.mkdir(parents=True,exist_ok=True)
binding_path=(ROOT/a.binding).resolve();binding=json.loads(binding_path.read_bytes());exe=binding_path.parent/binding['executable']
assert binding['version']=='n11-build/1' and binding['buildProfile']=='release' and binding['terminal']=={'exit':0,'sourcesUnchanged':True,'mismatches':[]}
assert sha(exe)==binding['sha256'];native=native_sources();assert native==binding['sources'],'Native code differs from executable'
host=host_sources();source=ROOT/'artifacts/c11-frontier-dust-20261107/candidate-01/project'
replay=ROOT/'artifacts/c04-current-source-verification-20261106/frontier-replay.json';controls=replay.with_name('frontier-controls.json')
runner=ROOT/'scripts/engine-product/layered/ordinary.mjs';hook=ROOT/'artifacts/instance-render-240-20261109/profile-child-env-v2.mjs'
equivalence=json.loads((B/'runner-equivalence.json').read_bytes())
text=Path(equivalence['original']['path']).read_text(encoding='utf8');assert sha(Path(equivalence['original']['path']))==equivalence['original']['sha256']
for change in equivalence['replacements']:
 assert text.count(change['before'])==change['count'];text=text.replace(change['before'],change['after'])
assert text==runner.read_text(encoding='utf8') and sha(runner)==equivalence['runner']['sha256']
method_path=B/f'recording-{a.label}.json'
declared={'mode':a.mode,'duration':79.5,'diagnostic':'off','backend':'vulkan','backendValidation':'off','gpuPassProfile':'off','buildProfile':'release','presentationPacing':'uncapped','tailWarmup':None,'native':'current'}
write_new(method_path,{'version':'n11-recording/1','frameCapacity':32768,'methods':{a.label:declared}})
query="@((Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('ai-game-player.exe','candidate-player.exe','player.exe','cargo.exe','rustc.exe','rust-lld.exe') }) | Select-Object ProcessId,Name,ExecutablePath) | ConvertTo-Json -Depth 3 -Compress"
def processes():
 r=subprocess.run(['powershell','-NoProfile','-NonInteractive','-Command',query],cwd=ROOT,capture_output=True,text=True)
 assert r.returncode==0 and not r.stderr.strip(),r.stderr
 return json.loads(r.stdout) if r.stdout.strip() else []
pre=processes();write_new(B/f'run-{a.label}-preflight.json',pre);assert pre==[],'Other native/build process active; no process was stopped'
fixed={str(f):sha(f) for f in [exe,binding_path,runner,hook,method_path,replay,controls,Path(__file__).resolve(),Path(__file__).with_name('sources.py'),B/'runner-equivalence.json',ROOT/'artifacts/engine-product/N11/baseline-20261111/fixture-context.json',ROOT/'third-party/ai-game-sans-sc/AIGameSansSC.ttf']}
source_path=B/f'run-{a.label}-sources.json'
write_new(source_path,{'version':'n11-run-sources/1','nativeBuild':str(binding_path.relative_to(ROOT)),'nativeBuildSha256':sha(binding_path),'nativeBefore':native,'hostBefore':host,'fixedInputs':fixed})
env=os.environ.copy()
for key in ['WGPU_BACKEND','WGPU_POWER_PREF','AI_GAME_PLAYER_TAIL_WARMUP','AI_GAME_PLAYER_RENDER_TIMELINE','AI_GAME_PLAYER_WORKER_PROFILE','AI_GAME_RESTORE_PROFILE','C09_RESOURCE_DIAGNOSTIC','AIGAME_NATIVE_INPUT_REPLAY']:env.pop(key,None)
env.update(AIGAME_GRAPHICS_BACKEND='vulkan',AIGAME_BACKEND_VALIDATION='off',AIGAME_GPU_PASS_PROFILE='off',GPU_WORK_WINDOW_PROFILE='off',INSTANCE_RENDER_TIMELINE='off',INSTANCE_RENDER_TAIL_WARMUP='',AIGAME_PRESENTATION_PACING='monitor',RESIDENT_RENDER_PACING='uncapped',GPU_WORK_BOUND_EXECUTABLE=str(exe),GPU_WORK_BOUND_OUTPUT=str(B/a.label),N11_RECORDING_SHA256=sha(method_path))
cmd=['node','--import',hook.as_uri(),str(runner),'--mode',a.mode,'--label',a.label,'--exe',str(exe),'--project',str(source),'--replay',str(replay),'--controls',str(controls),'--seconds','79.5','--slot','frontier-v1','--diagnostic','off','--backend','vulkan','--backend-validation','off','--gpu-pass-profile','off']
log=B/f'run-{a.label}.log';timed=False;cleanup=None
print('START '+a.label,flush=True)
with log.open('x',encoding='utf8') as stream:
 child=subprocess.Popen(cmd,cwd=ROOT,env=env,stdout=stream,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
 try:code=child.wait(timeout=290)
 except subprocess.TimeoutExpired:
  timed=True
  cleanup=subprocess.run(['taskkill','/PID',str(child.pid),'/T','/F'],capture_output=True,text=True)
  code=child.wait(timeout=20)
native_after=native_sources();host_after=host_sources();fixed_bad=[f for f,h in fixed.items() if not Path(f).is_file() or sha(Path(f))!=h]
post=processes();write_new(B/f'run-{a.label}-postflight.json',post)
terminal={'exit':code,'timedOut':timed,'processesRetired':post==[],'sourcesUnchanged':native==native_after and host==host_after and not fixed_bad,'nativeAfter':native_after,'hostAfter':host_after,'fixedInputMismatches':fixed_bad,'sourceBindingSha256':sha(source_path),'exeSha256':sha(exe),'logSha256':sha(log),'command':cmd,'buildProfile':'release','presentationPacingRequest':{'environment':'AIGAME_PRESENTATION_PACING','value':'uncapped'},'timeoutCleanup':None if cleanup is None else {'exit':cleanup.returncode,'stdout':cleanup.stdout,'stderr':cleanup.stderr}}
write_new(B/f'run-{a.label}-terminal.json',terminal)
print(json.dumps({k:terminal[k] for k in ['exit','timedOut','processesRetired','sourcesUnchanged']}),flush=True)
raise SystemExit(0 if code==0 and not timed and terminal['processesRetired'] and terminal['sourcesUnchanged'] else 1)
