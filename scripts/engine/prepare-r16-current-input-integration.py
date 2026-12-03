"""Preserve original three-DPI input cases; bind current private host installations."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'artifacts/engine-functional/r16-current-input-integration';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base))
host=ROOT/'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
build=ROOT/'artifacts/engine-functional/R16/current-ordinary-studio-audio2-window/run-vCpuQS/result.json'
app=ROOT/'artifacts/engine-functional/r16-current-workbench-audio-collection/run-LrzLbA/app'
entries=[]
for name in ['check-r16-mixed-workbench-input-trace.ts','check-r16-mixed-player-input-journey.ts','check-r16-mixed-player-dpi150-input-journey.ts','check-r16-mixed-player-dpi200-input-journey.ts']:
    original=ROOT/'scripts/engine'/name
    source=original.read_text(encoding='utf-8');patches=[]
    def patch(before,after):
        global source
        assert source.count(before)==1,(name,before)
        source=source.replace(before,after);patches.append(dict(before=before,after=after))
    if 'workbench' in name:
        patch("import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';\n",'')
        patch('const rust = verifiedRustRegression();',f'''const hostPath = {json.dumps(str(host))};
const host = JSON.parse(readFileSync(hostPath, 'utf8'));
assert.equal(host.status, 'PASS_CURRENT_PRIVATE_HOST_BINARIES');
const bound = {{...host.sourceHashes,...host.binaries,...host.protectedHashes}} as Record<string,string>;
for (const [p,h] of Object.entries(bound)) assert.equal(hashFile(p),h,p);''')
        patch("const priorApp = resolve(buildReceipt.cases[0].details.appRoot ?? 'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');",'const priorApp = '+json.dumps(str(app))+';')
        patch("  rust.report,\n  ...Object.keys(rust.binaries),\n  'target/debug/ui-runtime-v2.exe',",'  hostPath, ...Object.keys(bound), process.argv[1]!,')
        # Use an isolated directory; original capture probe and all nine cases are unchanged.
        before='artifacts/engine-functional/r16-mixed-workbench-input-trace'
        assert source.count(before)==2
        source=source.replace(before,'artifacts/engine-functional/r16-current-mixed-workbench-input')
        patches.append(dict(before=before,after='artifacts/engine-functional/r16-current-mixed-workbench-input',count=2))
        patch("'mixed-workbench-input-trace-dpi-' + dpi","'current-mixed-workbench-input-dpi-' + dpi")
        args=[[str(d),str(build)] for d in [1,1.5,2]]
    else:
        patch("assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);","assert.equal(receipt.status, 'PASS_CURRENT_PRIVATE_HOST_BINARIES');")
        patch('const bound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string,string>;','const bound = { ...receipt.sourceHashes, ...receipt.binaries, ...receipt.protectedHashes } as Record<string,string>;')
        patch("const binary = resolve('target/release/ai-game-player.exe');",'const binary = receipt.player;')
        patch('  buildPath, ...Object.keys(bound), ...Object.keys(deps.metafile!.inputs),','  process.argv[1]!, buildPath, ...Object.keys(bound), ...Object.keys(deps.metafile!.inputs),')
        stem=name.removeprefix('check-').removesuffix('.ts')
        patch("resolve('artifacts/engine-functional/"+stem+"')","resolve('artifacts/engine-functional/"+stem.replace('r16-','r16-current-',1)+"')")
        gate=stem.removeprefix('r16-')
        patch("  '"+gate+"',","  'current-"+gate+"',")
        args=[[str(host)]]
        if name=='check-r16-mixed-player-input-journey.ts':args[0].append('scripts/engine/check-r16-mixed-player-dpi100-input-window.py')
    source=re.sub(r"from '(\.[^']+)'",lambda m:'from '+json.dumps((original.parent/m.group(1)).resolve().as_uri()),source)
    generated=out/name;generated.write_text(source,encoding='utf-8')
    entries.append(dict(original=str(original),generated=str(generated),patches=patches,commands=[['node',str(generated),*a] for a in args]))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=dict(identity='r16-current-input-integration/1',status='FROZEN_BEFORE_EXECUTION',entries=entries,
    scope='Original mixed UI200/audio32 input cases at three DPI scales. Only current private installation admission and output paths change; probes, vectors, focus preconditions and case assertions remain original.',
    hashes={str(p):digest(p) for p in [Path(__file__),host,build,*[x for e in entries for x in [e['original'],e['generated']]]]},
    qualification='NOT_RUN',formalAdmission=False)
(out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'directory':str(out),'method':str(out/'method.json'),'commands':[c for e in entries for c in e['commands']]}))
