"""Capture current host type/lint/dependency evidence without Rust rebuilds."""
import hashlib, json, shutil, subprocess, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='checks-',dir=ROOT/'artifacts/engine-functional/r17-frame-image-source'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
sources=[p for tree in ['studio','lib','app','components','scripts','schemas'] for p in (ROOT/tree).rglob('*') if p.is_file() and p.suffix in {'.ts','.tsx','.mjs','.json'}]
sources += [ROOT/'tsconfig.json',ROOT/'package.json',ROOT/'package-lock.json']
hashes={str(p):sha(p) for p in sources}
node=shutil.which('node');assert node
lint=['studio/contracts/native-player-frame-image-source.ts', 'studio/workspace/player-frame-image-source.ts', 'studio/workspace/player-diagnostic-service.ts', 'studio/commands/player-diagnostic-commands.ts', 'studio/server/mcp-wire-admission.ts', 'studio/server/engine-mcp-server.ts', 'studio/electron/main.ts', 'studio/electron/preload.ts', 'studio/electron/contracts.ts', 'studio/electron/static-upload-resource.ts', 'studio/electron/renderer/frame-image-resource-document.ts', 'studio/electron/renderer/static-resource-document.ts', 'studio/electron/renderer/StaticResourceView.tsx', 'studio/electron/renderer/PlayerFrameUploadEvents.tsx', 'studio/electron/renderer/PlayerDiagnosticPanel.tsx', 'studio/electron/renderer/Workbench.tsx', 'scripts/engine/check-r17-frame-image-gui-baseline.mjs', 'scripts/engine/check-r17-frame-image-gui-controls.mjs', 'scripts/engine/check-r17-frame-image-resource-bytes.mjs', 'scripts/engine/check-r17-frame-image-resource-document.mjs', 'scripts/engine/check-r17-frame-image-source-baseline.mjs', 'scripts/engine/check-r17-frame-image-source-command.mjs', 'scripts/engine/check-r17-frame-image-source-host.mjs', 'scripts/engine/check-r17-frame-image-source-owner.mjs', 'scripts/engine/check-r17-frame-image-source-tool-discovery.mjs', 'scripts/engine/check-r17-frame-image-workbench.mjs', 'scripts/engine/prepare-r17-frame-image-source.mjs', 'scripts/engine/r17-frame-image-gui-baseline-main.mjs', 'scripts/engine/r17-frame-image-gui-controls-main.mjs', 'scripts/engine/replay-r17-frame-image-source-baseline.mjs']
assert all((ROOT/p).is_file() for p in lint), 'missing lint target'
jobs=[('typecheck',[node,'node_modules/typescript/bin/tsc','--noEmit']),('lint',[node,'node_modules/oxlint/bin/oxlint',*lint]),('studio-ui-contract',[node,'scripts/check-studio-ui-contract.ts']),('copilot-activity-contract',[node,'scripts/check-copilot-activity.ts']),('actual-dependency-guard',[node,'scripts/check-r10-architecture-guard.ts'])]
cases=[]
for name,command in jobs:
    result=subprocess.run(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    log=OUT/(name+'.log');log.write_bytes(result.stdout)
    cases.append(dict(id=name,command=command,exitCode=result.returncode,status='PASS' if result.returncode==0 else 'FAIL',log=str(log),sha256=sha(log)))
    print(json.dumps(cases[-1]),flush=True)
changed=[p for p,h in hashes.items() if sha(p)!=h]
record=dict(identity='r17-frame-image-source-checks/1',status='PASS' if not changed and all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,hashes=hashes,changedInputs=changed,qualification='NOT_RUN',formalAdmission=False)
path=OUT/'result.json';path.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(path),status=record['status'])))
raise SystemExit(record['status']!='PASS')
