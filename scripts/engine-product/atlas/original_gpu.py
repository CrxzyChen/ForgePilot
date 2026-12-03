"""Original GPU assertions affected by glyph upload and sprite sampling, unchanged."""
from pathlib import Path
import json,os,re,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,sha,write_new
out=ROOT/'artifacts/engine-product/N12'/('atlas-original-gpu-'+sys.argv[1]);out.mkdir(exist_ok=False)
before=native_sources();runs=[]
fixture=ROOT/'artifacts/engine-functional/r16-player-lifecycle-dpi150/run-9m3adY/fixture/neutral-ui-audio/lifecycle.player.json'
fixed={p.relative_to(ROOT).as_posix():sha(p) for p in fixture.parent.rglob('*') if p.is_file()}
env=dict(os.environ,AIGAME_FRAME_UI_PACKAGE=str(fixture),AIGAME_UI_SPRITE_RESTORE_ARTIFACTS=str(out/'sprite'),AIGAME_UI_RESTORE_TRANSFER_ARTIFACTS=str(out/'ui'))
for package,filter in [('ai-game-player','ui_restore_gpu_tests'),('ai-game-player','frame_upload_actual_gpu_calls_cache_parity_failure_and_device'),('ai-game-rendering','native_sprite')]:
 cmd=['cargo','test','--locked','--offline','-p',package]+(['--bin','ai-game-player'] if package=='ai-game-player' else ['--lib'])+[filter,'--','--ignored','--test-threads=1']
 name=str(len(runs))+'.log'
 with (out/name).open('x',encoding='utf8') as log:r=subprocess.run(cmd,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
 log=(out/name).read_text(encoding='utf8');cases=[dict(name=n,status=s) for n,s in re.findall(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',log,re.M)]
 runs.append(dict(command=cmd,exit=r.returncode,cases=cases,log=name,logSha256=sha(out/name)))
 print(package,filter,r.returncode,len(cases),flush=True)
unchanged=before==native_sources() and all(sha(ROOT/p)==h for p,h in fixed.items());passed=unchanged and all(r['exit']==0 and r['cases'] and all(c['status']=='ok' for c in r['cases']) for r in runs)
report=dict(status='PASS' if passed else 'FAIL',runs=runs,fixtureHashes=fixed,native=before,sourcesUnchanged=unchanged,performance='NOT_QUALIFIED',devices='NOT_QUALIFIED')
write_new(out/'result.json',report);assert passed
