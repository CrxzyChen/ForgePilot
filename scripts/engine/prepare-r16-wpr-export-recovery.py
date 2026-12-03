"""Fresh request with bounded post-measurement export and chunked CDP output."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import uuid

root = Path(__file__).resolve().parents[2]
previous_path = root / 'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4/capture-request.json'
old = json.loads(previous_path.read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
for path, expected in old['hashes'].items():
    assert sha(path) == expected, f'CHANGED_REUSED_INPUT:{path}'
source = Path(old['entry']).read_bytes().decode('utf8')
module = root / 'scripts/engine/r16-cdp-trace-stream.mjs'
changes = [
    ("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport {drainCdpTrace} from '" + module.as_uri() + "';"),
    ("const wprCue=(name)=>{if(wprEnabled)writeFileSync(wprControl+'/'+name+'.json',JSON.stringify({nonce:wprNonce,pid:process.pid,birth:rootBirth,unixMs:Date.now(),monoNs:process.hrtime.bigint().toString()}));};",
     "const wprCue=(name)=>{if(!wprEnabled)return;const path=wprControl+'/'+name+'.json';if(name==='stop'&&existsSync(path)){const old=JSON.parse(readFileSync(path,'utf8'));assert.equal(old.nonce,wprNonce);assert.equal(old.pid,process.pid);assert.equal(old.birth,rootBirth);return;}writeFileSync(path,JSON.stringify({nonce:wprNonce,pid:process.pid,birth:rootBirth,unixMs:Date.now(),monoNs:process.hrtime.bigint().toString()}));};"),
    ("async function wprState(wanted){if(!wprEnabled)return;for(let i=0;i<450;i++){",
     "async function wprState(wanted,deadline=performance.now()+45000){if(!wprEnabled)return;while(performance.now()<deadline){"),
    ("assert(complete.stream);let text='';for(;;){const r=await command('IO.read',{handle:complete.stream});text+=r.base64Encoded?Buffer.from(r.data,'base64').toString('utf8'):r.data;if(r.eof)break;}\r\n await command('IO.close',{handle:complete.stream});writeFileSync(out+'/trace.json',text);",
     "assert(complete.stream);report.traceTransport=await drainCdpTrace(command,complete.stream,out+'/trace.json');write('trace-transport',report.traceTransport);"),
    ("report.measured=await sample('measured',600,600);write('measured',report.measured);wprCue('stop');report.wprStop=await wprState('STOPPED');",
     "report.measured=await sample('measured',600,600);write('measured',report.measured);const exportDeadline=performance.now()+90000;wprCue('stop');await stopTrace();report.wprStop=await wprState('STOPPED',exportDeadline);")
]
for before, after in changes:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
base = previous_path.parent.parent
out = Path(tempfile.mkdtemp(prefix='export-retry-',dir=base))
control = out / 'wpr-control'
control.mkdir()
prior_config = json.loads(Path(old['config']).read_text(encoding='utf8'))
project = out / 'project'
shutil.copytree(prior_config['root'],project,ignore=lambda path,names:['local'] if Path(path).name=='.aigame' and 'local' in names else [])
nonce = uuid.uuid4().hex
config = {**prior_config,'out':str(out),'root':str(project),'wprControl':str(control),'wprNonce':nonce}
config_path = out / 'config.json'
config_path.write_text(json.dumps(config,indent=2),encoding='utf8')
entry = out / 'probe.mjs'
entry.write_bytes(source.encode('utf8'))
delta_path = out / 'exact-probe-delta.json'
delta_path.write_text(json.dumps([{'before':a,'after':b} for a,b in changes],indent=2),encoding='utf8')
extras = [Path(__file__),module,root/'scripts/engine/check-r16-wpr-export-recovery.mjs',
          root/'docs/testing/R16-WPR-EXPORT-RECOVERY.json',previous_path,
          previous_path.parent/'result.json',previous_path.parent/'capture-process.json',
          previous_path.parent/'wpr-control/result.json',config_path,entry,delta_path,
          *(p for p in project.rglob('*') if p.is_file())]
hashes = {**old['hashes'],**{str(p.resolve()):sha(p) for p in extras}}
request = {**old,'nonce':nonce,'control':str(control),'config':str(config_path),'entry':str(entry),'hashes':hashes,
           'qualification':'NOT_RUN','scope':'Fresh export-recovery derivative; original failed capture retained. No recording or performance qualification yet.'}
request_path = out / 'capture-request.json'
request_path.write_text(json.dumps(request,indent=2),encoding='utf8')
launcher = out / 'start-recorder-admin.cmd'
capture_script = root / 'scripts/engine/capture-r16-studio-wpr-file-output.py'
launcher.write_text(
    f'@echo off\n"{sys.executable}" "{capture_script}" "{request_path}"\npause\n',
    encoding='utf8',
)
receipt = {'identity':'r16-wpr-export-recovery-preparation/1','status':'PREPARED_NOT_RUN','request':str(request_path),
           'previousRequest':str(previous_path),'launcher':str(launcher),'bindings':len(hashes),'exactChanges':len(changes),
           'hashes':{**hashes,str(request_path):sha(request_path),str(launcher):sha(launcher)},
           'scope':'Existing build/fixture reused after full immutable checks. No build,Studio dispatch,WPR command or privilege change.'}
(out/'preparation.json').write_text(json.dumps(receipt,indent=2),encoding='utf8')
print(json.dumps({'status':receipt['status'],'request':str(request_path),'launcher':str(launcher),'bindings':len(hashes)}))
