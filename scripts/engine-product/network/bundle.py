"""Archive target receipts and failures, excluding binaries but preserving hashes."""
from pathlib import Path
import json,sys,tarfile,subprocess,stat
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
target=sys.argv[1];assert target in ['linux','macos'];base=ROOT/'artifacts/engine-product/N13'
stage=sys.argv[2] if len(sys.argv)>2 else '03'
workbench=sys.argv[3] if len(sys.argv)>3 else '01'
archive_id=sys.argv[4] if len(sys.argv)>4 else '01'
assert all(x.isdigit() for x in [stage,workbench,archive_id])
bound=base/('network-target-'+target+'-'+stage);b=json.loads((bound/'binding.json').read_bytes())
assert b['sources']==native_sources() and sha(bound/b['executable'])==b['sha256']
assert json.loads((bound/'result.json').read_bytes())['status']=='PASS_CURRENT_TARGET_FUNCTIONAL'
assert json.loads((base/('network-workbench-'+target+'-'+workbench)/'result.json').read_bytes())['status']=='PASS'
assert json.loads((base/('network-workbench-'+target+'-'+workbench)/'terminal.json').read_bytes())==dict(exit=0,sourcesUnchanged=True)
processes=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {currentNativeProcesses} from './scripts/engine-product/desktop-platforms/processes.mjs';console.log(JSON.stringify(currentNativeProcesses()))"],text=True));assert processes==[]
helper=None
if target=='linux':
    p=ROOT/'node_modules/electron/dist/chrome-sandbox';s=p.stat();assert (s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))==(1000,1000,0o755);helper=dict(uid=s.st_uid,gid=s.st_gid,mode=oct(stat.S_IMODE(s.st_mode)),sha256=sha(p))
methods={p.relative_to(ROOT).as_posix():sha(p) for p in Path(__file__).resolve().parent.iterdir() if p.is_file()}
write_new(base/('network-'+target+'-closure-'+archive_id+'.json'),dict(status='PASS',native=native_sources(),host=host_sources(),methods=methods,profile=json.loads(subprocess.check_output([str(bound/b['executable']),'--engine-capabilities'])),processes=processes,linuxHelper=helper,performance='NOT_QUALIFIED',devices='NOT_QUALIFIED'))
selected=[]
for p in base.iterdir():
    if target not in p.name or p.name.startswith('network-electron-') or p.suffix in ['.gz']:continue
    selected.extend(q for q in p.rglob('*') if q.is_file()) if p.is_dir() else selected.append(p)
headless=ROOT/'artifacts/engine-product/N12'/('desktop-platforms-headless-n13-'+target+'-'+stage);selected.extend(p for p in headless.rglob('*') if p.is_file())
included=[];omitted=[]
for p in sorted(set(selected)):
    row=dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p),bytes=p.stat().st_size)
    (included if p.suffix in ['.json','.log','.exit','.ts','.mjs','.cjs','.py','.md','.png','.txt'] else omitted).append(row)
archive=base/('network-evidence-'+target+'-'+archive_id+'.tar.gz')
with tarfile.open(archive,'x:gz') as z:
    for r in included:z.add(ROOT/r['path'],arcname=r['path'])
write_new(base/('network-evidence-'+target+'-'+archive_id+'.json'),dict(status='PASS',archive=archive.name,sha256=sha(archive),bytes=archive.stat().st_size,included=included,omittedBinaryFiles=omitted))
print(json.dumps(dict(status='PASS',files=len(included),bytes=archive.stat().st_size,sha256=sha(archive))))
