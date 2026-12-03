"""Two frozen three-lifetime arms; source specialization is exactly reversible."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert len(sys.argv) == 3, 'Pass bootstrap build and current native-dump preflight'
original_path = ROOT / 'scripts/engine-product/diagnose-studio-gpu-allocations.mjs'
original = original_path.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='compositor-capacity-method-', dir=ROOT / 'artifacts/engine-product/N08'))

def failed(kind, value, trace):
    (out / 'failure.json').write_text(json.dumps(dict(status='INCOMPLETE', error=''.join(traceback.format_exception(kind, value, trace))), indent=2), encoding='utf8')
    sys.__excepthook__(kind, value, trace)

sys.excepthook = failed
results = []
for mode in ['default', 'selected']:
    source, edits = original, []

    def change(before, after, count=1):
        global source
        assert source.count(before) == count, (before, source.count(before))
        source = source.replace(before, after)
        edits.append(dict(before=before, after=after, count=count))

    for relative in ['studio-observer-async-io.mjs']:
        change("'./" + relative + "'", json.dumps((ROOT / 'scripts/engine-product' / relative).as_uri()))
    for relative in ['evidence.ts', 'lifecycle-record-writes.ts']:
        change("'../engine/" + relative + "'", json.dumps((ROOT / 'scripts/engine' / relative).as_uri()))
    change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport {build as compilePolicy} from 'esbuild';")
    change("N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json", "N08-STUDIO-COMPOSITOR-CAPACITY.json")
    change('resolve(contract.candidate)', "resolve('artifacts/engine-functional/r16-memory-amendment-workbench/run-eCZJE7/candidate.json')")
    change("artifacts/engine-product/N08/studio-gpu-attribution-", 'artifacts/engine-product/N08/studio-compositor-' + mode + '-')
    change("const helper = resolve('scripts/engine-product/studio-native-memory-attribution.mjs');", """const originalHelper=resolve('scripts/engine-product/studio-native-memory-attribution.mjs');
const originalHelperText=readFileSync(originalHelper,'utf8');
const beforeSelected='const selected = [6, 7, 8, 18, 19, 20, 36, 37, 38], rows = [];';
const afterSelected='const selected = [0, 1, 2], rows = [];';
assert.equal(originalHelperText.split(beforeSelected).length,2);
const helper=join(out,'native-memory-three.mjs');writeFileSync(helper,originalHelperText.replace(beforeSelected,afterSelected));
const policySource=resolve('studio/electron/compositor-memory-policy.ts'),policy=join(out,'policy.mjs');
await compilePolicy({entryPoints:[policySource],outfile:policy,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
for(const p of [originalHelper,helper,policySource,policy])hashes[p]=hashFile(p);
writeFileSync(join(out,'helper-specialization.json'),JSON.stringify({original:originalHelper,originalSha256:hashFile(originalHelper),beforeSelected,afterSelected,policySource,policySha256:hashFile(policy)},null,2));""")
    before = "JSON.stringify(pathToFileURL(helper).href) + ';');"
    after = "JSON.stringify(pathToFileURL(helper).href) + ';import {applyStudioCompositorMemoryPolicy} from '+JSON.stringify(pathToFileURL(policy).href)+';" + ("applyStudioCompositorMemoryPolicy(app);" if mode == 'selected' else '') + "');"
    change(before, after)
    change("'attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<39;cycle++){'", "'attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<3;cycle++){'")
    change("change(\"write('cycle-'+cycle,sample);console.log\"", '''change('total:39,ticks:', 'total:3,ticks:');
change('same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','compositor-capacity-three-original-lifetimes-diagnostic-only');
change("flags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions", "flags:app.commandLine.getSwitchValue('js-flags'),compositorMiB:app.commandLine.getSwitchValue('force-gpu-mem-available-mb'),versions:process.versions");
change("write('cycle-'+cycle,sample);console.log"''')
    change('cycles: 39', 'cycles: 3', 2)
    change('selectedDumpCycles: contract.boundaries', 'selectedDumpCycles: [0,1,2]')
    change('workload.cycles === 39', 'workload.cycles === 3')
    change('reconstructed?.cycles === 39', 'reconstructed?.cycles === 3')
    change("startup.flags === '--max-semi-space-size=4'", "startup.flags === '--max-semi-space-size=4' && startup.compositorMiB === " + json.dumps('128' if mode == 'selected' else ''))
    change("'studio-gpu-allocation-attribution/1'", "'studio-compositor-mechanism/1'")
    change("'studio-gpu-attribution-method/1'", "'studio-compositor-mechanism-method/1'")
    change("for (const p of [process.argv[1],", "for (const p of [" + ','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(), original_path, out / (mode + '-method.json')]) + ',process.argv[1],')
    reverse = source
    for edit in reversed(edits):
        assert reverse.count(edit['after']) == edit['count']
        reverse = reverse.replace(edit['after'], edit['before'])
    assert reverse == original
    entry = out / (mode + '.mjs')
    entry.write_text(source, encoding='utf8')
    (out / (mode + '-method.json')).write_text(json.dumps(dict(identity='compositor-mechanism-driver/1', mode=mode,
        original=str(original_path), originalSha256=sha(original_path), generated=str(entry), generatedSha256=sha(entry),
        edits=edits, scope='First three original lifetimes per arm; no numerical qualification'), indent=2), encoding='utf8')
    syntax = subprocess.run(['node', '--check', str(entry)], cwd=ROOT, capture_output=True, text=True, encoding='utf8')
    assert syntax.returncode == 0, syntax.stderr
    child = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
    report = None
    with (out / (mode + '-output.txt')).open('w', encoding='utf8') as log:
        for line in child.stdout:
            log.write(line); log.flush(); print(line, end='', flush=True)
            try:
                row = json.loads(line)
                if 'result' in row:
                    report = row['result']
            except json.JSONDecodeError:
                pass
    code = child.wait()
    results.append(dict(mode=mode, exit=code, result=report))
    (out / 'processes.json').write_text(json.dumps(results, indent=2), encoding='utf8')
    if code:
        raise SystemExit(code)
(out / 'result.json').write_text(json.dumps(dict(identity='studio-compositor-mechanism-pair/1', status='COLLECTED_NOT_REVIEWED',
    arms=results, qualification='NOT_RUN'), indent=2), encoding='utf8')
print(json.dumps(dict(pair=str(out / 'result.json'), status='COLLECTED_NOT_REVIEWED')))
