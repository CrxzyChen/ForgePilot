"""Run the full fixed9+30 lifecycle with the verified100ms native observer."""
import argparse
import ast
import hashlib
import importlib.util
import inspect
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-TIMELINE-LIFECYCLE.json'
CONTROL = ROOT / 'scripts/engine/check-r16-memory-timeline-workbench.py'
spec = importlib.util.spec_from_file_location('timeline_control', CONTROL)
control = importlib.util.module_from_spec(spec)
spec.loader.exec_module(control)
adapter = control.adapter
IDENTITY = 'r16-memory-timeline-lifecycle/1'


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def inputs():
    return [Path(__file__).resolve(), CONTRACT, CONTROL, Path(adapter.__file__), adapter.ORIGINAL,
            adapter.CONTRACT, adapter.EVALUATOR, control.OBSERVER, control.NATIVE_READER, control.CONTRACT]


def prepare(arm, mode):
    assert mode == 'on'
    generated, manifest = arm / 'collector.ts', arm / 'method.json'
    source, base_patches = adapter.specialize(adapter.ORIGINAL.read_text(encoding='utf8'), manifest, generated)
    patches = []
    def replace(old, new, count=1):
        nonlocal source
        assert source.count(old) == count, (old[:100], source.count(old))
        source = source.replace(old, new)
        patches.append({'original': old, 'replacement': new, 'occurrences': count})
    controller_inputs = [arm.parent / 'controller.py', arm.parent / 'controller-method.json']
    replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n'
        for p in inputs() + controller_inputs))
    replace('r16-memory-amendment-workbench', 'r16-memory-timeline-lifecycle-workbench', 2)
    replace('"memory-amendment-workbench-repetition-"', '"memory-timeline-lifecycle-repetition-"')
    replace('"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"', '"MEMORY_TIMELINE_LIFECYCLE_COLLECTION_NOT_QUALIFICATION"')
    replace("import {writeFileSync} from 'node:fs'", "import {writeFileSync,existsSync} from 'node:fs'")
    replace('for(let cycle=0;cycle<39;cycle++){', """const timelineFence=async name=>{for(let i=0;i<1200;i++){if(existsSync(out+'/'+name+'.json'))return;await new Promise(r=>setTimeout(r,25));}throw Error('TIMELINE_FENCE_TIMEOUT:'+name);};
await timelineFence('timeline-start');write('timeline-workload-start',{pid:process.pid,at:performance.now()});
for(let cycle=0;cycle<39;cycle++){""")
    replace("cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-", """write('timeline-workload-end',{pid:process.pid,at:performance.now()});await timelineFence('timeline-stopped');
cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-""")
    replace('files.push(entry);', 'files.push(entry);\nwriteFileSync(' + json.dumps(str(arm / 'location.json')) + ', JSON.stringify({out}));')
    generated.write_text(source, encoding='utf8')
    control.write(manifest, {'identity': adapter.IDENTITY, 'timelineIdentity': IDENTITY,
        'contractSha256': sha(adapter.CONTRACT), 'timelineContractSha256': sha(CONTRACT),
        'warmupCycles': 9, 'measuredCycles': 30, 'qualification': 'NOT_RUN',
        'sourceSha256': sha(adapter.ORIGINAL), 'generatedSha256': sha(generated),
        'basePatches': base_patches, 'patches': patches, 'hashes': {str(p): sha(p) for p in inputs()}})
    return generated


def controller(out):
    source = inspect.getsource(control.run_arm)
    replacements = [
        ("command = ['node', str(generated), '1',", "command = ['node', str(generated), str(args.repetition),"),
        ("str(monitor_dir), '--maximum-seconds', '120']", "str(monitor_dir), '--maximum-seconds', '1200']"),
        ("wait_file(raw / 'timeline-workload-end.json', process)", "wait_file(raw / 'timeline-workload-end.json', process, seconds=1200)")]
    patches = []
    for old, new in replacements:
        assert source.count(old) == 1, old
        source = source.replace(old, new)
        patches.append({'original': old, 'replacement': new, 'occurrences': 1})
    generated = out / 'controller.py'
    generated.write_text(source, encoding='utf8')
    tree = ast.parse(source)
    assert len(tree.body) == 1 and isinstance(tree.body[0], ast.FunctionDef) and tree.body[0].name == 'run_arm'
    namespace = dict(vars(control))
    namespace['prepare'] = prepare
    exec(compile(source, str(generated), 'exec'), namespace)
    control.write(out / 'controller-method.json', {'source': str(CONTROL), 'sourceSha256': sha(CONTROL),
        'function': 'run_arm', 'patches': patches, 'generatedSha256': sha(generated),
        'qualification': 'NOT_RUN', 'scope': 'Only repetition and fixed full-window timeouts differ from tested controller.'})
    return namespace['run_arm']


def assess(arm):
    raw = Path(arm['raw'])
    boundary = json.loads((raw / 'memory-assessment.json').read_text(encoding='utf8'))
    timeline = json.loads(Path(arm['timeline']).read_text(encoding='utf8'))
    assert boundary['cycles'] == 39 and boundary['warmupCycles'] == 9 and boundary['measuredCycles'] == 30
    assert boundary['observedResourceAndWorkChecks'] == 'PASS'
    assert boundary['scope'] == 'NEW_METHOD_COLLECTION'
    assert timeline['identity'] == 'r16-owned-memory-timeline/2'
    assert (timeline['rootPid'], timeline['rootBirth']) == (arm['rootPid'], arm['rootBirth'])
    assert boundary['qualification'] == timeline['qualification'] == 'NOT_RUN'
    peak = timeline['sampledTreeRssPeak']
    if peak is not None:
        assert type(peak['bytes']) is int and peak['bytes'] >= 0, 'INVALID_NATIVE_PEAK'
    observed = peak['bytes'] / 1048576 if peak else None
    coverage = (timeline['coverage'] == 'COMPLETE_SAMPLED_WINDOW' and timeline['status'] == 'PASS' and
                timeline['completion'] == 'EXPLICIT_STOP' and timeline['completeSamples'] >= 2 and peak is not None and
                not any(timeline[k] for k in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples',
                                             'identityFailures', 'changedInputs']))
    verdict = 'FAIL' if observed is not None and observed > 1536 else 'PASS_SAMPLED_LIFECYCLE_WINDOW' if coverage else 'NOT_RUN'
    return {'identity': IDENTITY, 'status': 'FAIL' if verdict in ['FAIL', 'NOT_RUN'] else 'REVIEW_REQUIRED',
        'observedResourceAndWorkChecks': boundary['observedResourceAndWorkChecks'],
        'closeMaxMs': boundary['closeMaxMs'], 'rssAlert': boundary['rssAlert'],
        'sampledLifecyclePeak': {'budgetMiB': 1536, 'observedMiB': observed, 'verdict': verdict,
            'coverage': timeline['coverage'], 'samples': timeline['completeSamples'],
            'unavailable': timeline['unavailableSamples'], 'skipped': timeline['skippedSlots'],
            'late': timeline['lateSamples'], 'overlong': timeline['overlongSamples']},
        'observerCpuMs': timeline['observerCpuMs'], 'observerElapsedMs': timeline['elapsedMs'],
        'boundaryAssessment': str(raw / 'memory-assessment.json'), 'timeline': arm['timeline'],
        'trendCalibration': 'NOT_RUN', 'qualification': 'NOT_RUN',
        'limits': 'Finite100ms lifecycle window after observer readiness only. Cold startup before readiness, '
                  'shorter spikes/unobserved owners,calibrated trends,three repetitions and all other R16 gates remain unqualified.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repetition', type=int, choices=(1, 2, 3))
    parser.add_argument('delivery', type=Path)
    parser.add_argument('build', type=Path)
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    base = ROOT / 'artifacts/engine-functional/r16-memory-timeline-lifecycle'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    initial = {str(p): sha(p) for p in inputs()}
    runner = controller(out)
    initial.update({str(p): sha(p) for p in [out / 'controller.py', out / 'controller-method.json']})
    print(json.dumps({'output': str(out), 'repetition': args.repetition, 'preparedOnly': args.prepare_only}), flush=True)
    if args.prepare_only:
        arm = out / 'on'
        arm.mkdir()
        prepare(arm, 'on')
        return 0
    arm, assessment, failure = None, None, None
    try:
        arm = runner(out, 'on', args)
        assessment = assess(arm)
        control.write(out / 'memory-window-assessment.json', assessment)
    except Exception:
        failure = traceback.format_exc()
    changed = [p for p, h in initial.items() if sha(p) != h]
    result = {'identity': IDENTITY, 'status': 'FAIL' if failure or changed or not assessment or assessment['status'] == 'FAIL'
              else 'COLLECTED_REVIEW_REQUIRED', 'repetition': args.repetition, 'failure': failure, 'arm': arm,
              'assessment': str(out / 'memory-window-assessment.json') if assessment else None,
              'hashes': initial, 'changedInputs': changed, 'qualification': 'NOT_RUN'}
    control.write(out / 'result.json', result)
    print(json.dumps({'output': str(out), 'status': result['status'], 'failure': failure}), flush=True)
    return int(result['status'] == 'FAIL')


if __name__ == '__main__':
    raise SystemExit(main())
