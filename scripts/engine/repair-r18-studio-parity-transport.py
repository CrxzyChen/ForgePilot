"""Reuse immutable application bundles; repair only the private save trigger."""
import hashlib
import json
import pathlib
import tempfile

ROOT=pathlib.Path(__file__).resolve().parents[2]
old=ROOT/'artifacts/engine-functional/r18-studio-collector-parity/prepared-5ynkhd/prepared.json'
p=json.loads(old.read_text())
sha=lambda path:hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()
for file,h in {**p['sourceHashes'],**p['artifactHashes']}.items():assert sha(file)==h,file
out=pathlib.Path(tempfile.mkdtemp(prefix='transport-',dir=old.parent.parent))
original=pathlib.Path(p['entry']).read_text()
code=original.replace("import {writeFileSync} from 'node:fs'", "import {writeFileSync,readFileSync,watch} from 'node:fs'")
start=code.index("let request='';")
end=code.index('await import(pathToFileURL(',start)
before=code[start:end]
after="""const requestPath=process.env.R18_SAVE_REQUEST;writeFileSync(requestPath,'');let requested=false;const requestWatcher=watch(requestPath,()=>{if(requested)return;const value=readFileSync(requestPath,'utf8');if(!value)return;requested=true;requestWatcher.close();void(async()=>{try{if(value!==JSON.stringify({op:'save'}))throw Error('PRIVATE_REQUEST_INVALID');const receipt=await globalThis.__r18ParitySave();writeFileSync(process.env.R18_SAVE,JSON.stringify({status:'PASS',receipt}));}catch(e){writeFileSync(process.env.R18_SAVE,JSON.stringify({status:'FAIL',error:String(e.stack??e)}));}})();});app.on('before-quit',()=>requestWatcher.close());"""
code=code[:start]+after+code[end:]
entry=out/'main.mjs';entry.write_text(code,encoding='utf-8')
contract=ROOT/'docs/testing/R18-STUDIO-COLLECTOR-PARITY-v2.json'
paths=[old,pathlib.Path(__file__).resolve(),contract,ROOT/'scripts/engine/run-r18-studio-collector-parity.py',
       ROOT/'artifacts/engine-functional/R18/studio-collector-parity/run-1UDPyH/result.json',
       ROOT/'artifacts/engine-functional/r18-studio-collector-parity/stdin-probe-rdq9jvau/result.json']
p.update(out=str(out),entry=str(entry),transportRevision='r18-studio-collector-parity/2',
         sourceHashes={**p['sourceHashes'],**{str(f):sha(f)for f in paths}},
         artifactHashes={**p['artifactHashes'],str(entry):sha(entry)},
         transportEdit={'before':before,'after':after,'originalWrapper':p['entry'],'originalSha256':sha(p['entry'])})
(out/'prepared.json').write_text(json.dumps(p,indent=2),encoding='utf-8')
print(json.dumps({'prepared':str(out/'prepared.json')}))
