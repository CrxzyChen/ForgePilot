"""Freeze and measure three ordinary Studio parents under the adopted v3 policy.

Reuse the maintained complete 39-cycle workload, suspended launch, 100ms native
reader and bounded writer. Stop on the first functional, coverage or numeric
failure; remaining planned repetitions stay NOT_RUN, never favorable retries.
"""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'scripts/engine'))
import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r16_memory_v3_adapter as numeric

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def put(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    return policy.reference(p)

candidate_path, original_method_path = map(lambda p: Path(p).resolve(), sys.argv[1:3])
candidate, original_method = read(candidate_path), read(original_method_path)
assert candidate['identity'] == 'engine-studio-memory-candidate/1' and candidate['status'] == 'PREPARED_NOT_RUN'
assert original_method['identity'] == 'r16-memory-acceptance-amendment/1'
hashes = {**candidate['sources'], **candidate['binaries'], **candidate['fixture']}
for p, h in hashes.items(): assert sha(p) == h, p
out = Path(tempfile.mkdtemp(prefix='studio-memory-matrix-', dir=ROOT/'artifacts/engine-product/N08'))
original_runner = ROOT/'scripts/engine/run-r16-bounded-timeline.py'
source = original_runner.read_text(encoding='utf8'); changes = []
for before, after in [
    ('ROOT=Path(__file__).resolve().parents[2]', f'ROOT=Path({str(ROOT)!r})'),
    ("OBSERVER=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py'", "OBSERVER=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v4.py'"),
    ("'identity':'r16-owned-memory-timeline/3'", "'identity':'r16-owned-memory-timeline/4'")]:
    assert source.count(before) == 1, before
    source = source.replace(before, after); changes.append(dict(before=before, after=after))
runner_path = out/'runner.py'; runner_path.write_text(source, encoding='utf8')
spec = importlib.util.spec_from_file_location('studio_current_window', runner_path)
runner = importlib.util.module_from_spec(spec); spec.loader.exec_module(runner)
original_probe = Path(candidate['entry']).read_text(encoding='utf8')
assert original_probe.count('for(let cycle=0;cycle<39;cycle++){') == 1
bounded = None
if len(sys.argv) > 3:
    assert len(sys.argv) == 5 and sys.argv[3] == '--bounded-observer-parity'
    parity_path = Path(sys.argv[4]).resolve(); parity = read(parity_path)
    assert parity['status'] == 'PASS' and len(parity['cases']) == 1
    assert parity['cases'][0]['status'] == 'PASS'
    for key in ['failures', 'skips', 'changedInputs']: assert parity[key] == []
    for p, h in {**parity['hashes'], **parity['artifactHashes']}.items():
        assert sha(p) == h, p
    proof = read(parity['cases'][0]['details']['receipt'])
    assert proof['originalSha256'] == sha(candidate['entry'])
    specialization = out/'bounded-specialization.json'
    helper = ROOT/'scripts/engine-product/check-studio-bounded-observer.mjs'
    subprocess.run([candidate['node'], str(helper), '--specialize', candidate['entry'], str(specialization)], check=True)
    bounded = read(specialization)
    for p in [parity_path, specialization, helper, ROOT/'scripts/engine/bounded-lifecycle-observer.ts',
              ROOT/'docs/development/contracts/N08-STUDIO-BOUNDED-OBSERVER.md']:
        hashes[str(p)] = sha(p)
prior = ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-pwu5k0'
prior_gate = read(ROOT/'artifacts/engine-functional/R16/memory-amendment-workbench-repetition-1/run-vbaEGy/result.json')
visual = {}
for dpi in [1, 1.5, 2]:
    for kind in ['cdp','electron']:
        p = prior/f'capture-pair-{dpi}-{kind}.png'
        assert sha(p) == prior_gate['artifactHashes'][str(p)]
        visual[str(p)] = sha(p)
hashes.update(visual)
# These old pixels are visual references only. Reuse requires identical runtime
# content; no claim of current applicability for the old whole-source receipt.
for directory in ['scripts','scenes','ui','audio','assets']:
    folder = Path(candidate['root'])/directory
    if folder.exists():
        for p in folder.rglob('*'):
            if p.is_file(): assert sha(p) == sha(prior/'project'/p.relative_to(candidate['root'])), str(p)
windows = []
for repetition in [1,2,3]:
    directory = out/f'repetition-{repetition}'; directory.mkdir()
    root = directory/'project'; shutil.copytree(candidate['root'], root)
    probe = bounded['source'] if bounded else original_probe
    edits = list(bounded['edits']) if bounded else []
    for before, after in [
        (next(line for line in original_probe.splitlines() if line.startswith('const out=')),
         'const out='+json.dumps(str(directory))+',root='+json.dumps(str(root))+',appRoot='+json.dumps(candidate['appRoot'])+';'),
        ("import {writeFileSync} from 'node:fs'", "import {writeFileSync,existsSync} from 'node:fs'"),
        ('win?.destroy();app.exit(failure?1:0);',
         'const observerDeadline=performance.now()+15000;while(!existsSync(out+"/observer-stopped.json")&&performance.now()<observerDeadline)await new Promise(r=>setTimeout(r,10));if(!existsSync(out+"/observer-stopped.json")){write("observer-handshake-failure",{error:"OBSERVER_STOP_TIMEOUT"});failure??="OBSERVER_STOP_TIMEOUT";}win?.destroy();app.exit(failure?1:0);')]:
        assert probe.count(before) == 1, before
        probe = probe.replace(before, after); edits.append(dict(before=before, after=after))
    reverse = probe
    for e in reversed(edits): reverse = reverse.replace(e['after'], e['before'])
    assert reverse == original_probe
    entry = directory/'probe.mjs'; entry.write_text(probe, encoding='utf8')
    subprocess.run([candidate['node'],'--check',str(entry)], check=True, capture_output=True)
    method_path = directory/'method.json'; put(method_path, original_method)
    edit_path = directory/'specialization.json'; put(edit_path, dict(original=candidate['entry'], originalSha256=sha(candidate['entry']), edits=edits, assertionsChanged=False))
    for p in [entry,method_path,edit_path]: hashes[str(p)] = sha(p)
    for p in root.rglob('*'):
        if p.is_file() and '.aigame' not in p.parts: hashes[str(p)] = sha(p)
    windows.append(dict(repetition=repetition,directory=str(directory),entry=str(entry)))
observer_paths = [ROOT/'scripts/engine'/name for name in [
    'observe-r16-owned-memory-timeline-v4.py','observe-r16-owned-memory-timeline-v3.py','observe-r16-owned-memory-timeline.py',
    'r16_bounded_sample_writer.py','owned-process-native-snapshot-v2.py','owned-process-native-snapshot.py','suspended-owned-process.py',
    'lifecycle-record-writes.ts','evaluate-r16-memory-lifecycle.py','run-r16-memory-trend-calibration.py']]
for p in [Path(__file__).resolve(),candidate_path,original_method_path,original_runner,runner_path,*observer_paths,
          ROOT/'docs/development/contracts/N08-STUDIO-RENDERER-CAPACITY.md']:
    hashes[str(p)] = sha(p)
active = policy.load_active_policy()
hardware_path = out/'hardware-before.json'; hardware = runner.inventory.environment(hardware_path)
versions = json.loads(subprocess.check_output([candidate['electron'],'-p','JSON.stringify(process.versions)'],
    env={**__import__('os').environ,'ELECTRON_RUN_AS_NODE':'1','NODE_OPTIONS':''}, text=True, encoding='utf8'))
context = {
    'source': put(out/'source.json', dict(hashes=candidate['sources'])),
    'binary': put(out/'binary.json', dict(hashes=candidate['binaries'])),
    'hardware': policy.reference(hardware_path),
    'runtime': put(out/'runtime.json', dict(executable=policy.reference(candidate['electron']), versions=versions)),
    'fixture': put(out/'fixture.json', dict(hashes=candidate['fixture'], visualReferences=visual, cycles=39, warmup=9, measured=30, capturesPerCycle=120, ui=200, voices=32)),
    'observer': put(out/'observer.json', dict(hashes={str(p):sha(p) for p in observer_paths}, runnerChanges=changes, intervalMs=100, suspendedStart=True, forcedGc=False,
        boundedCompletedRecords=bool(bounded), parity=policy.reference(parity_path) if bounded else None,
        specialization=policy.reference(specialization) if bounded else None)),
    'capacity': put(out/'capacity.json', dict(policy=active['reference'], rendererPolicy=policy.reference(ROOT/'studio/electron/renderer-memory-policy.ts'), nurserySemiSpaceMiB=4, qualification='NOT_RUN')),
}
context_hash = binding.digest(context)
method = dict(identity='r16-memory-v3-method/1',memoryAcceptancePolicy=active['reference'],adapterContract=policy.reference(numeric.CONTRACT),
    frozenAtUnixNs=time.time_ns(),context=context,originalMethod=policy.reference(original_method_path))
method_ref = put(out/'method.json', method)
cfg = dict(identity='r16-bounded-timeline/1',windows=windows,electron=candidate['electron'],node=candidate['node'],prior=str(prior),hashes=hashes)
put(out/'prepared.json',cfg)
print(json.dumps(dict(prepared=str(out/'prepared.json'),method=method_ref,requestedParents=3,earlyStop='FIRST_FUNCTIONAL_COVERAGE_OR_NUMERIC_FAILURE')),flush=True)
rows, runs, failure = [], [], None
profile = next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']=='Studio owned viewport process tree')
try:
    for window in windows:
        started = time.time_ns(); collected = runner.run_window(window,cfg); ended = time.time_ns()
        row = dict(collected=collected,startedAtUnixNs=started,endedAtUnixNs=ended); rows.append(row)
        if collected['status'] != 'PASS_SAMPLED_WINDOW':
            failure = collected['failure']; break
        directory = Path(window['directory']); cycles = policy.reference(directory/'cycles.json')
        lifecycle = put(directory/'lifecycle.json',dict(identity='r16-process-lifecycle-evidence/1',contextSha256=context_hash,cycles=cycles,
            launch=policy.reference(directory/'launch.json'),final=policy.reference(directory/'timeline/final.json'),samples=policy.reference(directory/'timeline/samples.jsonl')))
        run = dict(identity='r16-memory-v3-run/1',role='qualification',contextSha256=context_hash,repetition=window['repetition'],
            startedAtUnixNs=started,endedAtUnixNs=ended,cycles=cycles,lifecycle=lifecycle)
        runs.append(put(directory/'numeric-run.json',run))
        try: checked = numeric.evaluate_run(run,method,binding.Reader(),context_hash,profile)
        except Exception: checked = dict(status='INCOMPLETE_EVIDENCE',error=traceback.format_exc())
        row['numeric']=checked; put(directory/'numeric-result.json',checked); put(out/'progress.json',dict(windows=rows,qualification='NOT_RUN'))
        print(json.dumps(dict(repetition=window['repetition'],numeric=checked['status'],errors=checked.get('error'),result=str(directory/'numeric-result.json'))),flush=True)
        if checked['status']!='PASS_SCOPED_MEMORY_CHECKS': failure='NUMERIC_WINDOW_NOT_PASSED';break
except Exception:
    failure=traceback.format_exc()
finally:
    after=runner.inventory.environment(out/'hardware-after.json')
    changed=[p for p,h in hashes.items() if sha(p)!=h]
    manifest=put(out/'numeric-input.json',dict(identity='r16-memory-v3-input/1',memoryAcceptancePolicy=active['reference'],method=method_ref,runs=runs))
    full=numeric.load_input(manifest['path']);put(out/'numeric-result.json',full)
    status='PASS_SCOPED_MEMORY_CHECKS' if not failure and not changed and hardware==after and full['status']=='PASS_SCOPED_MEMORY_CHECKS' else 'INCOMPLETE_OR_FAILED'
    put(out/'result.json',dict(identity='engine-studio-memory-matrix/1',status=status,windows=rows,failure=failure,
        notRunRepetitions=[w['repetition'] for w in windows[len(rows):]],changedInputs=changed,environmentStable=hardware==after,
        hashes={**hashes,**{ref['path']:ref['sha256'] for ref in context.values()},method_ref['path']:method_ref['sha256']},
        numeric=manifest,qualification='NOT_RUN',formalAdmission=False))
    print(json.dumps(dict(result=str(out/'result.json'),status=status,failure=failure,changedInputs=changed)),flush=True)
sys.exit(0 if status=='PASS_SCOPED_MEMORY_CHECKS' else 1)
