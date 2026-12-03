"""Prepare or execute one fixed99-cycle diagnostic, preserving original sources."""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-PLATEAU-DIAGNOSTIC.json'
EVALUATOR = ROOT / 'scripts/engine/evaluate-r16-memory-plateau.py'
ADAPTER = ROOT / 'scripts/engine/run-r16-memory-lifecycle.py'
ENVIRONMENT = ROOT / 'scripts/engine/run-r16-memory-trend-calibration.py'
spec = importlib.util.spec_from_file_location('memory_adapter', ADAPTER)
adapter = importlib.util.module_from_spec(spec); spec.loader.exec_module(adapter)
spec = importlib.util.spec_from_file_location('calibration_environment', ENVIRONMENT)
environment = importlib.util.module_from_spec(spec); spec.loader.exec_module(environment)
sha, read, write = environment.sha, environment.read, environment.write


def prepare():
    cfg = read(CONTRACT)
    base = ROOT / 'artifacts/engine-functional/r16-memory-plateau'; base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    generated, manifest = out / 'collector.ts', out / 'method.json'
    source, base_patches = adapter.specialize(adapter.ORIGINAL.read_text(encoding='utf8'), manifest, generated)
    patches = []

    def replace(old, new, count=1):
        nonlocal source
        assert source.count(old) == count, (old[:100], source.count(old))
        source = source.replace(old, new)
        patches.append(dict(original=old, replacement=new, occurrences=count))

    replace('cycle<39', 'cycle<99')
    replace('total:39', 'total:99')
    replace('assert.equal(records.cycles, 39);', 'assert.equal(records.cycles, 99);')
    replace('assert.equal(records.observations, 79);', 'assert.equal(records.observations, 199);')
    replace('assert.equal(result.cycles, 39);', 'assert.equal(result.cycles, 99);')
    replace('cycles: 39, warmupCycles: 9, measuredCycles: 30,', 'cycles: 99, warmupCycles: 9, measuredCycles: 90,')
    replace('warmupCycles: 9, measuredCycles: 30, qualification:', 'warmupCycles: 9, measuredCycles: 90, qualification:')
    replace('same-real-Workbench-parent-9warmup30measured-cycles120-', 'same-real-Workbench-parent-9warmup90diagnostic-cycles120-')
    replace('nine fixed warmup plus thirty measured cycles.', 'nine fixed warmup plus ninety diagnostic cycles; original39 prefix separately assessed.')
    replace('"memory-amendment-workbench-repetition-"', '"memory-plateau-diagnostic-repetition-"')
    replace('"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"', '"FIXED99_CYCLE_GROWTH_DIAGNOSTIC_NOT_QUALIFICATION"')
    replace('r16-memory-amendment-workbench', 'r16-memory-plateau-workbench', 2)
    replace('"process", 1200000);', '"process", 3600000);')
    replace(json.dumps(str(adapter.EVALUATOR)), json.dumps(str(EVALUATOR)), 2)
    additional = [Path(__file__).resolve(), CONTRACT, ADAPTER, EVALUATOR, adapter.EVALUATOR, ENVIRONMENT]
    replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n' for p in additional))
    replace('await runEngineGate(', '''if(process.env.R16_PLATEAU_PREPARE_ONLY==='1') {
  const syntax=await processRun(process.execPath,['--check',entry],process.env,'probe-syntax',30000);
  assert.equal(syntax.exit,0,syntax.stderr);
  console.log(JSON.stringify({preparedProbe:entry,syntax:"PASS",windowsLaunched:0}));
  process.exit(0);
}
await runEngineGate(''')
    generated.write_text(source, encoding='utf8')
    inputs = [*additional, adapter.ORIGINAL, adapter.CONTRACT]
    for key in ['delivery', 'build']:
        path = ROOT / cfg['inputs'][key]; receipt = read(path)
        assert receipt['status'] == 'PASS' and not receipt['changedInputs']
        for p, h in (receipt['hashes'] | receipt['artifactHashes']).items(): assert sha(ROOT / p) == h, p
        inputs.append(path)
    write(manifest, dict(identity=adapter.IDENTITY, plateauIdentity=cfg['identity'],
        contractSha256=sha(adapter.CONTRACT), plateauContractSha256=sha(CONTRACT),
        warmupCycles=9, measuredCycles=90, qualification='NOT_RUN',
        originalSha256=sha(adapter.ORIGINAL), generatedSha256=sha(generated),
        basePatches=base_patches, plateauPatches=patches,
        hashes={str(p): sha(p) for p in inputs}, inputs=cfg['inputs']))
    print(json.dumps(dict(output=str(out), preparedOnly=True)), flush=True)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', type=Path)
    args = parser.parse_args()
    if args.run is None:
        prepare(); return 0
    out = args.run.resolve(); method = read(out / 'method.json')
    assert method['plateauIdentity'] == 'r16-memory-plateau-diagnostic/1'
    for p, h in method['hashes'].items(): assert sha(p) == h, p
    assert sha(out / 'collector.ts') == method['generatedSha256']
    assert not (out / 'process.log').exists(), 'Diagnostic request already used'
    command = ['node', str(out / 'collector.ts'), '1', str(ROOT / method['inputs']['delivery']), str(ROOT / method['inputs']['build'])]
    before = environment.environment(out / 'environment-before.json')
    write(out / 'launch.json', dict(command=command, status='STARTING', qualification='NOT_RUN'))
    process = subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               encoding='utf8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'launch.json', dict(command=command, pid=process.pid, status='RUNNING', qualification='NOT_RUN'))
    print(json.dumps(dict(output=str(out), pid=process.pid, cycles=99)), flush=True)
    with (out / 'process.log').open('w', encoding='utf8') as log:
        for line in process.stdout:
            log.write(line); log.flush(); print(line, end='', flush=True)
    code = process.wait()
    after = environment.environment(out / 'environment-after.json')
    changed = [p for p, h in method['hashes'].items() if sha(p) != h]
    write(out / 'result.json', dict(identity=method['plateauIdentity'],
        status='FAIL' if code or changed or before != after else 'COLLECTED_REVIEW_REQUIRED',
        exitCode=code, changedInputs=changed, environmentStable=before == after,
        manifest=str(out / 'method.json'), qualification='NOT_RUN'))
    return code or int(bool(changed) or before != after)


if __name__ == '__main__':
    raise SystemExit(main())
