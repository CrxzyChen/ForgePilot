"""Original R16 loopback workload/predicates, run against an immutable N11 source-bound executable."""
from pathlib import Path
import argparse,json,base64,subprocess,array,math,re
from sources import ROOT,native_sources,write_new,sha
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);p.add_argument('--baseline',action='store_true');a=p.parse_args()
out=ROOT/'artifacts/engine-product/N11'/('audio-device-'+a.attempt);out.mkdir(exist_ok=False)
bp=ROOT/a.binding;b=json.loads(bp.read_bytes());exe=bp.parent/b['executable'];assert sha(exe)==b['sha256']
expected=json.loads((ROOT/'artifacts/engine-product/N11/audio-before-01/native.json').read_bytes()) if a.baseline else native_sources()
assert b['sources']==expected
write_new(out/'sources.json',expected)
fp=ROOT/'fixtures/engine/runtime/audio2-player-reference.json';assert sha(fp)==expected[str(fp.relative_to(ROOT)).replace('\\','/')]
f=json.loads(fp.read_bytes());project=out/'project';project.mkdir();(project/'assets').mkdir()
for path,data in f['waves'].items():
 assert path.startswith('assets/') and '..' not in path
 (project/path).write_bytes(base64.b64decode(data))
payload=f['steps'][0]['expected'].copy();payload.pop('version');resources=payload.pop('resources')
payload.update(version='native-audio-presentation/2',session='session:device-probe',execution='device-probe',revision=0,tick=1,reset=True)
request=dict(packet=payload,resources=resources);write_new(out/'request.json',request)
write_new(out/'method.json',{'binding':a.binding,'bindingSha256':sha(bp),'scriptSha256':sha(__file__),'originalPredicate':'scripts/engine/check-r16-player-device.ts','originalPredicateSha256':sha(ROOT/'scripts/engine/check-r16-player-device.ts'),'thresholdsUnchanged':True,'physicalDeviceSwitch':'NOT_RUN','listening':'NOT_RUN'})
runs=[]
for mode,flags in [('direct',[]),('port',['--audio-device-port']),('host',['--audio-device-port','--audio-app-host'])]:
 capture=out/mode;command=[str(exe),'--inspect-audio-device-v2-stdin',str(project),'--audio-device-output',str(capture),*flags]
 print('AUDIO DEVICE '+mode,flush=True)
 try:
  result=subprocess.run(command,input=json.dumps(request),text=True,encoding='utf8',capture_output=True,timeout=30,cwd=ROOT)
  write_new(out/(mode+'-process.json'),dict(command=command,exit=result.returncode,stdout=result.stdout,stderr=result.stderr))
  assert result.returncode==0,result.stdout+result.stderr
  r=json.loads(result.stdout);assert r['requestPort']==bool(flags) and r['hostAdapter']==(mode=='host')
  assert r['activated']['generation']==1 and r['recovered']['generation']==2 and r['closed']['status']=='closed'
  assert r['beforeClose']==dict(voices=32,decodes=4,residentBytes=1536000) and r['afterCloseResidentBytes']==0
  assert r['inventory']['devices'] and all(re.fullmatch(r'audio-device:[0-9a-f]{32}',d['id']) for d in r['inventory']['devices'])
  cb=json.loads((capture/'callbacks.json').read_bytes());assert not cb['errors'] and not cb['overrun'] and cb['callbacks']
  raw=(capture/'loopback.f32le').read_bytes();assert len(raw)==cb['samples']*4
  floats=array.array('f');floats.frombytes(raw);assert all(math.isfinite(x) for x in floats)
  bands=[];channels=r['loopbackChannels'];rate=r['loopbackSampleRate']
  for stage in r['stages']:
   assert stage['firstSample']%channels==stage['lastSample']%channels==0
   frames=(stage['lastSample']-stage['firstSample'])//channels;assert frames>=rate*.15
   amplitudes=[]
   for hz in [440,660,880,1100]:
    reals=imag=0.
    for n in range(frames):
     value=floats[stage['firstSample']+n*channels];phase=2*math.pi*hz*n/rate;reals+=value*math.cos(phase);imag+=value*math.sin(phase)
    amplitudes.append(2*math.hypot(reals,imag)/frames)
   bands.append(dict(name=stage['name'],frames=frames,amplitudes=amplitudes))
  write_new(out/(mode+'-signal.json'),bands)
  by={s['name']:s['amplitudes'] for s in bands}
  for i in range(4):
   first=by['playing-generation-1'][i];second=by['playing-generation-2'][i];assert first>.0001
   assert abs(second/first-1)<.15
   for quiet in ['paused-initial','paused','closed']:assert by[quiet][i]<first*.05
  row=dict(mode=mode,status='PASS',report=r,bands=bands)
 except Exception as error:row=dict(mode=mode,status='FAIL',error=repr(error))
 runs.append(row);print(mode+' '+row['status'],flush=True)
assert sha(exe)==b['sha256']
stable=a.baseline or native_sources()==expected
write_new(out/'result.json',dict(status='PASS_SCOPED' if stable and all(r['status']=='PASS' for r in runs) else 'FAIL',runs=runs,sourcesUnchanged=stable,sourceBinding=a.binding,baseline=a.baseline,scope='Original OS loopback signal, no hearing/second-device/performance qualification',artifacts={str(p.relative_to(out)):sha(p) for p in out.rglob('*') if p.is_file()}))
raise SystemExit(0 if stable and all(r['status']=='PASS' for r in runs) else 1)
