"""Bind both actual test products from the completed unchanged-source test run."""
from pathlib import Path
import json,re,shutil,argparse
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('tests');p.add_argument('attempt');a=p.parse_args()
run=ROOT/a.tests;result=json.loads((run/'result.json').read_bytes());current=native_sources();assert result['sourcesUnchanged'] and not result['mismatches'];assert current==json.loads((run/'sources.json').read_bytes())
out=ROOT/('artifacts/engine-product/N11/build-storage-tests-'+a.attempt);out.mkdir(exist_ok=False)
for kind,package,target in [('server','ai-game-storage','ai_game_storage'),('player','ai-game-player','ai_game_player')]:
 log=run/(package+'.log');matches=re.findall(r'Running unittests [^\r\n]+\(([^\r\n]*'+target+r'-[a-f0-9]+\.exe)\)',log.read_text(encoding='utf8'));assert len(matches)==1,matches
 exe=ROOT/matches[0];copy=out/(kind+'-tests.exe');shutil.copyfile(exe,copy)
 row=next(r for r in result['runs'] if r['package']==package)
 write_new(out/(kind+'-binding.json'),{'version':'n11-test-build/1','sources':current,'executable':copy.name,'sha256':sha(copy),'buildProfile':'test','command':row['command'],'logSha256':sha(log),'sourceTestRun':str(run.relative_to(ROOT)),'sourceTestRunSha256':sha(run/'result.json'),'terminal':{'sourcesUnchanged':True,'compileSucceeded':True,'testExit':row['exit']}})
print(str(out))
