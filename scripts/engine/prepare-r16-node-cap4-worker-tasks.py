"""Freeze real Worker task checks under Node CLI; Electron work remains separate."""
import hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
PREFLIGHT = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

audit = read(PREFLIGHT / 'audit-result.json')
assert audit['status'] == 'PASS_ROLE_EXPLICIT_SYNTHETIC_SCREEN_ONLY'
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
parent = ROOT / 'artifacts/engine-functional/r16-node-cap4-worker-tasks'
parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
sdk = out / 'sdk-task.ts'
sdk.write_bytes(('''import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {runInstalledSdkContractTest} from ''' + json.dumps((ROOT / 'studio/capabilities/installed-sdk-test-host.ts').as_uri()) + ''';
const report=await runInstalledSdkContractTest(new AbortController().signal);
writeFileSync(process.argv[2]!,JSON.stringify({pid:process.pid,versions:process.versions,execArgv:process.execArgv,report},null,2));
assert.equal(report.status,'completed',JSON.stringify(report.diagnostics));
assert.equal(report.diagnostics.length,0);assert(report.cases.length>0);
console.log(JSON.stringify({task:'native:sdk-contract/1',status:report.status,cases:report.cases.length}));
''').encode('utf8'))
tasks = [dict(id='installed-sdk', script=str(sdk), extraOutput=True),
         dict(id='original-model-worker', script=str(ROOT / 'scripts/check-p35-model-worker.ts')),
         dict(id='original-completion-refresh', script=str(ROOT / 'scripts/check-completion-refresh.ts')),
         dict(id='original-windows-workspace-lock', script=str(ROOT / 'scripts/check-p35-workspace-lock.ts'))]
node = shutil.which('node'); assert node
binding = read(ROOT / 'artifacts/engine-functional/r16-current-release-player-source/prepared-rYH8yO/build-binding.json')
hashes = dict(binding['sourceHashes'])
for p in [Path(__file__), ROOT / 'scripts/engine/run-r16-node-cap4-worker-tasks.py',
          PREFLIGHT / 'audit-result.json', PREFLIGHT / 'contract.json', Path(node), sdk,
          *[Path(t['script']) for t in tasks]]:
    hashes[str(p.resolve())] = sha(p)
for p, h in hashes.items():
    assert sha(p) == h, p
spec = dict(identity='r16-node-cli-cap4-actual-worker-tasks/1', status='FROZEN_BEFORE_TASK_ACTORS', out=str(out),
    preflight=str(PREFLIGHT / 'audit-result.json'), node=node, nodeVersion=subprocess.check_output([node,'--version'],text=True).strip(),
    order=['default','cap4'], tasks=tasks, cap4Args=['--max-semi-space-size=4'], hashes=hashes,
    originalScriptsUnchanged=True, fixturePolicy='Original model,completion and Windows-lock scripts execute byte-for-byte. Their owned scratch outputs are retained at their original destinations; no test assertions are specialized.',
    admission='All four actual task families in both modes must finish under original assertions. SDK host keeps its60second timeout; runner adds180second process bound. Preserve failures and do not replay; after first failure no later tasks are started.',
    scope='Current Node24.11.1 CLI/source Workers only. These are not Electron44.1.1 real Workbench,actual Electron Worker heap sizing,statistical throughput/RSS,wholeSDK gameplay or qualification. Installed SDK type/metadata checks remain distinct from runtime admission.',
    productChanged=False, productConfigurationAdopted=False, qualification='NOT_RUN', formalAdmission=False)
(out / 'contract.json').write_bytes((json.dumps(spec,indent=2)+'\n').encode('utf8'))
print(json.dumps(dict(out=str(out),status=spec['status'],actualTaskActorsScheduled=8,inputBindings=len(hashes))))
