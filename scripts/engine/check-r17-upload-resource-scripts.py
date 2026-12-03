"""Retain the executed fixture generator before a no-behavior unused-import fix."""
import hashlib,json,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-upload-2d-texture-pair'
for name in ['matrix-j0u_5dh1','matrix-g_aw_zix']:
 record=json.loads((BASE/name/'result.json').read_text(encoding='utf8'));assert record['status']=='PASS' and len(record['cells'])==6 and not record['changedInputs']
out=Path(tempfile.mkdtemp(prefix='checks-',dir=BASE))
source=ROOT/'scripts/engine/prepare-r17-upload-2d-texture-pair.mjs';original=source.read_bytes()
snapshot=out/'fixture-generator-before-lint.mjs';snapshot.write_bytes(original)
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
checks=[]
def run(name,args,expected):
 result=subprocess.run(args,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 log=out/(name+'.log');log.write_bytes(result.stdout);checks.append({'name':name,'args':args,'exitCode':result.returncode,'expectedExitCode':expected,'log':str(log),'sha256':sha(log)})
 assert result.returncode==expected,result.stdout.decode(errors='replace')
 return result.stdout
lint=['node','node_modules/oxlint/bin/oxlint',str(source)]
before=run('original-generator-lint',lint,1);assert b"Identifier 'readFileSync' is imported but never used" in before
replacement=original.replace(b'mkdtempSync,readFileSync,writeFileSync',b'mkdtempSync,writeFileSync');assert original!=replacement
assert original.count(b'readFileSync')==1
source.write_bytes(replacement)
run('generator-syntax',['node','--check',str(source)],0);run('generator-lint',lint,0)
scripts=['measure-r17-player-upload-resource-pair.py','verify-r17-player-upload-resource-pair.py','prepare-r17-upload-resource-actor.py','prepare-r17-upload-resource-verifier.py',Path(__file__).name]
for name in scripts:
 p=ROOT/'scripts/engine'/name;compile(p.read_text(encoding='utf8'),str(p),'exec');checks.append({'name':name,'syntax':'PASS','sha256':sha(p)})
record={'identity':'r17-upload-resource-script-checks/1','status':'PASS','generatorBefore':{'path':str(snapshot),'sha256':sha(snapshot)},'generatorAfter':{'path':str(source),'sha256':sha(source)},'change':'Removed sole unused readFileSync import only after measured actors completed. Original compiler generator snapshot retained; no compiled fixture or native source/binary change.','checks':checks,'script':{'path':str(Path(__file__)),'sha256':sha(__file__)}}
path=out/'checks.json';path.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({'checks':str(path),'snapshot':str(snapshot)}))
