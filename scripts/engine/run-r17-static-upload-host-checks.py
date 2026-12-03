"""Capture current host type/lint/dependency evidence without Rust rebuilds."""
import hashlib, json, shutil, subprocess, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='checks-',dir=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v10'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
sources=[p for tree in ['studio','lib','app','components','scripts','schemas'] for p in (ROOT/tree).rglob('*') if p.is_file() and p.suffix in {'.ts','.tsx','.mjs','.json'}]
sources += [ROOT/'tsconfig.json',ROOT/'package.json',ROOT/'package-lock.json']
hashes={str(p):sha(p) for p in sources}
node=shutil.which('node');assert node
lint=['studio/contracts/native-player-uploads.ts','studio/contracts/native-player-control.ts','studio/runtime-host/adapters/native-player-control-client.ts','studio/workspace/player-diagnostic-service.ts','studio/commands/player-diagnostic-commands.ts','studio/server/mcp-wire-admission.ts','studio/server/engine-mcp-server.ts','scripts/engine/check-r17-player-upload-host.mjs','scripts/engine/check-r17-player-diagnostic-commands-v10.mjs','scripts/engine/prepare-r17-player-diagnostic-commands-v10.mjs','scripts/engine/check-r17-upload-tool-discovery.mjs']
lint += ['studio/contracts/native-player-static-uploads.ts','scripts/engine/check-r17-player-static-upload-host.mjs','scripts/engine/check-r17-static-upload-tool-discovery.mjs','scripts/engine/inspect-r17-static-upload-cadence.mjs']
assert all((ROOT/p).is_file() for p in lint), 'missing lint target'
jobs=[('typecheck',[node,'node_modules/typescript/bin/tsc','--noEmit']),('lint',[node,'node_modules/oxlint/bin/oxlint',*lint]),('actual-dependency-guard',[node,'scripts/check-r10-architecture-guard.ts'])]
cases=[]
for name,command in jobs:
    result=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    log=OUT/(name+'.log');log.write_bytes(result.stdout)
    cases.append(dict(id=name,command=command,exitCode=result.returncode,status='PASS' if result.returncode==0 else 'FAIL',log=str(log),sha256=sha(log)))
    print(json.dumps(cases[-1]),flush=True)
changed=[p for p,h in hashes.items() if sha(p)!=h]
record=dict(identity='r17-static-upload-host-checks/1',status='PASS' if not changed and all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,hashes=hashes,changedInputs=changed,qualification='NOT_RUN',formalAdmission=False)
path=OUT/'result.json';path.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(path),status=record['status'])))
raise SystemExit(record['status']!='PASS')
