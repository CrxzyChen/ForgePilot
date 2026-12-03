"""Three-cycle off/on Workbench instrumentation control; never memory qualification."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-memory-timeline-workbench-control'
OBSERVER = ROOT / 'scripts/engine/observe-r16-owned-memory-timeline.py'
CONTRACT = ROOT / 'docs/testing/R16-OWNED-MEMORY-TIMELINE-V2.json'
NATIVE_READER = ROOT / 'scripts/engine/owned-process-native-snapshot.py'
spec = importlib.util.spec_from_file_location('memory_collector', ROOT / 'scripts/engine/run-r16-memory-lifecycle.py')
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')
    temporary.replace(path)


def wait_file(path, child, seconds=120):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding='utf8'))
            except json.JSONDecodeError:
                pass
        assert child.poll() is None, f'Exited before {path}: {child.returncode}'
        time.sleep(.02)
    raise AssertionError(f'Timeout waiting for {path}')


def prepare(arm, mode):
    generated, manifest = arm / 'collector.ts', arm / 'method.json'
    original = adapter.ORIGINAL.read_text(encoding='utf8')
    source, base_patches = adapter.specialize(original, manifest, generated)
    patches = []
    def replace(old, new, expected=1):
        nonlocal source
        assert source.count(old) == expected, (old[:100], source.count(old))
        source = source.replace(old, new)
        patches.append({'original': old, 'replacement': new, 'occurrences': expected})
    replace('cycle<39', 'cycle<3')
    replace('total:39', 'total:3')
    replace('assert.equal(records.cycles, 39);', 'assert.equal(records.cycles, 3);')
    replace('assert.equal(records.observations, 79);', 'assert.equal(records.observations, 7);')
    replace('assert.equal(result.cycles, 39);', 'assert.equal(result.cycles, 3);')
    replace('cycles: 39, warmupCycles: 9, measuredCycles: 30,', 'cycles: 3, diagnosticOnly: true,')
    replace('9warmup30measured-cycles120-', '3-diagnostic-cycles120-')
    replace('nine fixed warmup plus thirty measured cycles.', 'three diagnostic cycles, not the9+30 qualification workload.')
    replace('"memory-amendment-workbench-repetition-"', json.dumps('memory-timeline-control-' + mode + '-repetition-'))
    replace('"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"', '"THREE_CYCLE_INSTRUMENTATION_CONTROL_NOT_QUALIFICATION"')
    replace('r16-memory-amendment-workbench', 'r16-memory-timeline-workbench-' + mode, 2)
    replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n'
        for p in [Path(__file__).resolve(), OBSERVER, NATIVE_READER, CONTRACT]))
    replace("import {writeFileSync} from 'node:fs'", "import {writeFileSync,existsSync} from 'node:fs'")
    replace("for(let cycle=0;cycle<3;cycle++){", """const timelineFence=async name=>{for(let i=0;i<1200;i++){if(existsSync(out+'/'+name+'.json'))return;await new Promise(r=>setTimeout(r,25));}throw Error('TIMELINE_FENCE_TIMEOUT:'+name);};
await timelineFence('timeline-start');write('timeline-workload-start',{pid:process.pid,at:performance.now()});
for(let cycle=0;cycle<3;cycle++){""")
    replace("cases.push({id:'same-real-Workbench-parent-3-diagnostic-cycles120-", """write('timeline-workload-end',{pid:process.pid,at:performance.now()});await timelineFence('timeline-stopped');
cases.push({id:'same-real-Workbench-parent-3-diagnostic-cycles120-""")
    replace('files.push(entry);', 'files.push(entry);\nwriteFileSync(' + json.dumps(str(arm / 'location.json')) + ', JSON.stringify({out}));')
    start = source.index('    {\n      id: "amended-memory-resource-checks-and-report-not-qualification",')
    end = source.index('\n  ],\n  [...new Set(inputs)]', start)
    replace(source[start:end], '''    {
      id: "three-cycle-observer-control-resource-and-close-checks",
      run() {
        const cycles = JSON.parse(readFileSync(join(out, "cycles.json"), "utf8"));
        assert.equal(cycles.length, 3);
        for (const cycle of cycles) {
          assert.equal(cycle.completedFrames, 120);
          assert(cycle.committedTicks >= 120);
          assert(cycle.closeMs <= 2000);
          assert.equal(cycle.audioReady.liveCursors, 32);
          assert.equal(cycle.audioClosed.liveCursors, 0);
          assert.equal(cycle.audioClosed.contexts.length, 0);
        }
        return {cycles: 3, completedFrames: 360, qualification: "NOT_RUN"};
      },
    },''')
    generated.write_text(source, encoding='utf8')
    write(manifest, {'identity': 'r16-memory-timeline-workbench-control/1', 'mode': mode,
        'cycles': 3, 'framesPerCycle': 120, 'qualification': 'NOT_RUN', 'sourceSha256': sha(adapter.ORIGINAL),
        'generatedSha256': sha(generated), 'basePatches': base_patches, 'patches': patches,
        'hashes': {str(p): sha(p) for p in [Path(__file__).resolve(), Path(adapter.__file__), adapter.ORIGINAL, OBSERVER, NATIVE_READER, CONTRACT]}})
    return generated


def run_arm(out, mode, args):
    arm = out / mode
    arm.mkdir()
    generated = prepare(arm, mode)
    command = ['node', str(generated), '1', str(args.delivery.resolve()), str(args.build.resolve())]
    process = subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        encoding='utf8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW)
    lines = []
    def collect():
        with (arm / 'process.log').open('w', encoding='utf8') as stream:
            for line in process.stdout:
                stream.write(line); stream.flush(); lines.append(line)
                print(mode + ': ' + line, end='', flush=True)
    thread = threading.Thread(target=collect)
    thread.start()
    monitor, raw, monitor_dir = None, None, None
    try:
        raw = Path(wait_file(arm / 'location.json', process)['out'])
        tree = wait_file(raw / 'initial-process-tree.json', process)
        assert tree['status'] == 'MEASURED'
        if mode == 'on':
            monitor_dir = arm / 'timeline'
            monitor = subprocess.Popen([sys.executable, '-X', 'utf8', str(OBSERVER), str(tree['rootPid']), tree['rootBirth'],
                str(monitor_dir), '--maximum-seconds', '120'], cwd=ROOT, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
            assert wait_file(monitor_dir / 'ready.json', monitor)['status'] == 'MEASURED'
        write(raw / 'timeline-start.json', {'mode': mode, 'rootPid': tree['rootPid'], 'rootBirth': tree['rootBirth']})
        wait_file(raw / 'timeline-workload-end.json', process)
        if monitor:
            write(monitor_dir / 'stop.json', {'identity': 'r16-owned-memory-timeline/2',
                'rootPid': tree['rootPid'], 'rootBirth': tree['rootBirth']})
            stdout, stderr = monitor.communicate(timeout=10)
            write(arm / 'monitor-process.json', {'exitCode': monitor.returncode,
                'stdout': stdout.decode(), 'stderr': stderr.decode()})
        write(raw / 'timeline-stopped.json', {'mode': mode})
        process.wait(timeout=30)
        thread.join(timeout=5)
        assert process.returncode == 0, ''.join(lines)[-3000:]
        matches = re.findall(r'; (.+[\\/]run-[^\r\n]+)', ''.join(lines))
        assert len(matches) == 1
        gate_path = Path(matches[0]) / 'result.json'
        gate = json.loads(gate_path.read_text(encoding='utf8'))
        assert gate['status'] == 'PASS' and gate['qualification'] == 'NOT_RUN'
        result = {'mode': mode, 'status': 'PASS', 'gate': str(gate_path), 'raw': str(raw),
            'rootPid': tree['rootPid'], 'rootBirth': tree['rootBirth'], 'qualification': 'NOT_RUN'}
        if monitor:
            final = json.loads((monitor_dir / 'final.json').read_text(encoding='utf8'))
            result.update(timeline=str(monitor_dir / 'final.json'), timelineCoverage=final['coverage'],
                          timelineStatus=final['status'], observerCpuMs=final['observerCpuMs'], elapsedMs=final['elapsedMs'])
        write(arm / 'result.json', result)
        return result
    finally:
        if monitor and monitor.poll() is None:
            monitor.terminate(); monitor.wait(timeout=5)
        if raw:
            for name in ['timeline-start.json', 'timeline-stopped.json']:
                if not (raw / name).exists():
                    write(raw / name, {'cleanup': True, 'mode': mode})
        if process.poll() is None:
            try:
                process.wait(timeout=75)
            except subprocess.TimeoutExpired:
                # Only this Popen-owned test controller and its descendants.
                subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True)
                process.wait(timeout=10)
        thread.join(timeout=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('delivery', type=Path)
    parser.add_argument('build', type=Path)
    args = parser.parse_args()
    BASE.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    arms, failure = [], None
    try:
        for mode in ['off', 'on']:
            arms.append(run_arm(out, mode, args))
    except Exception:
        failure = traceback.format_exc()
    result = {'identity': 'r16-memory-timeline-workbench-control/1',
              'status': 'FAIL' if failure or len(arms) != 2 else 'COLLECTED_PENDING_AUDIT',
              'arms': arms, 'failure': failure, 'qualification': 'NOT_RUN',
              'hashes': {str(p): sha(p) for p in [Path(__file__).resolve(), Path(adapter.__file__), adapter.ORIGINAL, OBSERVER, NATIVE_READER, CONTRACT]}}
    write(out / 'result.json', result)
    print(json.dumps({'output': str(out), 'status': result['status'], 'failure': failure}), flush=True)
    return int(bool(failure))


if __name__ == '__main__':
    raise SystemExit(main())
