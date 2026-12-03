"""Verify a finished lifecycle ETL before interpreting its GPU counters."""
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
capture = Path(sys.argv[1]).resolve()
assert capture.is_relative_to(ROOT / 'artifacts/engine-functional/r16-gpu-lifecycle')
out = Path(tempfile.mkdtemp(prefix='etl-review-', dir=capture))
bindings, cases = {}, []


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    path = Path(path).resolve()
    digest = sha(path)
    assert expected is None or expected == digest, str(path)
    bindings[str(path)] = digest
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8-sig'))


def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


def command(name, args, timeout):
    start = time.time_ns()
    p = subprocess.run(args, cwd=ROOT, capture_output=True, timeout=timeout, creationflags=subprocess.CREATE_NO_WINDOW)
    save(name + '-command.json', dict(command=args, exitCode=p.returncode, startedUnixNs=str(start),
                                     endedUnixNs=str(time.time_ns()), stdout=p.stdout.decode('utf8', 'replace'),
                                     stderr=p.stderr.decode('utf8', 'replace')))
    assert p.returncode == 0, p.stderr.decode('utf8', 'replace')


try:
    request = read(capture / 'request.json')
    receipt = read(capture / 'capture-result.json')
    recorder = read(capture / 'control/result.json')
    assert receipt['status'] == 'CAPTURED_NOT_QUALIFIED' and receipt['records']['cycles'] == 30
    assert recorder['status'] == 'RECORDED_NOT_QUALIFIED' and recorder['failure'] is None
    assert read(capture / 'control/state.json')['state'] == 'STOPPED'
    assert recorder['requestSha256'] == sha(capture / 'request.json')
    trace = bind(capture / 'control/gpu-lifecycle.etl', recorder['etlSha256'])
    for path in [Path(__file__), ROOT / 'scripts/engine/r16-native-gpu-etl.cs', Path(sys.executable)]:
        bind(path)
    # The proven inventory decoder counts every GPU event, exporting one sample/schema per identity.
    prior_root = ROOT / 'artifacts/engine-functional/r16-gpu-allocation-inventory/run-dd7drddh'
    prior = read(prior_root / 'result.json')
    assert prior['status'] == 'PASS'
    source = bind(prior_root / 'inventory.cs', prior['artifactHashes'][str(prior_root / 'inventory.cs')])
    script = bind(prior_root / 'run.ps1', prior['artifactHashes'][str(prior_root / 'run.ps1')])
    pwsh = str(bind(shutil.which('pwsh')))
    tracerpt = str(bind(Path(os.environ['SystemRoot']) / 'System32/tracerpt.exe'))
    cases.append(dict(id='finished-owned-request-and-bound-inventory-decoder', status='PASS', bytes=trace.stat().st_size))
    print(json.dumps({'stage': 'independent-replay', 'output': str(out)}), flush=True)
    command('native', [pwsh, '-NoProfile', '-File', str(script), '-Source', str(source), '-Trace', str(trace), '-Output', str(out / 'native')], 210)
    command('tracerpt', [tracerpt, str(trace), '-o', 'NUL', '-of', 'CSV', '-summary', str(out / 'summary.txt'), '-report', str(out / 'report.xml'), '-y'], 180)
    native = read(out / 'native/native-result.json')
    summary = (out / 'summary.txt').read_text(encoding='utf-8-sig')
    totals = {k: int(re.search(pattern, summary)[1]) for k, pattern in {
        'events': r'Total Events\s+Processed\s+(\d+)', 'buffers': r'Total Buffers Processed\s+(\d+)',
        'eventsLost': r'Total Events\s+Lost\s+(\d+)'}.items()}
    assert native['complete'] and native['failure'] is None
    assert native['playbackStatus'] == native['closeTraceStatus'] == 0
    assert native['totalEvents'] == totals['events'] and native['buffers'] == totals['buffers']
    assert totals['eventsLost'] == 0, totals
    cases.append(dict(id='two-independent-full-file-counts-and-reported-zero-loss', status='PASS', **totals))
    expected, actual = Counter(), Counter()
    opcodes = {'Info': 0, 'Start': 1, 'Stop': 2, 'DCStart': 3, 'DCEnd': 4, 'DCStop': 4}
    pattern = r'\|\s*(\d+)\s+(Microsoft-Windows-(?:DXGI|DxgKrnl))\s+(\d+)\s+(\w+)\s+(\d+)\s+\{([\da-f-]+)\}\|'
    for count, provider, task, opcode, version, guid in re.findall(pattern, summary, re.I):
        expected[(guid.lower(), int(task), opcodes[opcode] if opcode in opcodes else int(opcode), int(version))] += int(count)
    for key, count in native['groups'].items():
        guid, event_id, version, opcode, task = key.split(':')
        actual[(guid, int(task), int(opcode), int(version))] += count
    assert expected and actual == expected
    contract = read(ROOT / 'docs/testing/R16-GPU-LIFECYCLE-CAPTURE.json')
    ids = {int(key.split(':')[1]) for key in native['groups']}
    assert ids == set(contract['events']), {'observed': sorted(ids), 'requested': contract['events']}
    assert {key.split(':')[0] for key in native['groups']} == {contract['provider']}
    cases.append(dict(id='all-eleven-requested-identities-and-independent-provider-groups', status='PASS', eventIds=sorted(ids), events=native['selectedEvents']))
    target = recorder['target']
    observations = read(capture / 'process-observations.json')
    assert len(observations) == 61
    for observation in observations:
        tree = json.loads(observation['attempts'][-1]['stdout'])
        assert tree['status'] == 'MEASURED'
        assert (tree['rootPid'], tree['rootBirth']) == (target['parentPid'], target['parentBirth'])
        gpu = next(p for p in tree['processes'] if p['pid'] == target['gpuPid'])
        assert gpu['birthFileTime100ns'] == target['gpuBirth']
    cycles = read(capture / 'cycles.json')
    assert len(cycles) == 30
    starts = [c for c in recorder['commands'] if c['command'][1] == '-start']
    stops = [c for c in recorder['commands'] if c['command'][1] == '-stop']
    assert len(starts) == len(stops) == 1 and starts[0]['exitCode'] == stops[0]['exitCode'] == 0
    assert int(starts[0]['endedUnixNs']) <= int(cycles[0]['beforeCloseTree']['beforeUnixNs'])
    assert int(stops[0]['startedUnixNs']) >= int(cycles[-1]['afterCloseTree']['afterUnixNs'])
    for c in cycles:
        assert c['completedFrames'] == len(c['frames']) == 120 and c['committedTicks'] >= 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (c['cycle'] + 1) * 32
        assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
        assert next(p for p in c['afterClose'] if p['pid'] == target['gpuPid'])['type'] == 'GPU'
    cases.append(dict(id='original-workload-and-all-sampled-gpu-birth-identities', status='PASS', target=target,
                      cycles=30, frames=3600, audioPairs=960, ticks=sum(c['committedTicks'] for c in cycles), boundaries=61))
except Exception as error:
    cases.append(dict(id='capture-inspection', status='FAIL', error=repr(error), traceback=traceback.format_exc()))
result = dict(identity='r16-gpu-lifecycle-etl-inspection/1', status='PASS' if len(cases) == 4 and all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              cases=cases, hashes=bindings, artifactHashes={str(p): sha(p) for p in out.rglob('*') if p.is_file()},
              qualification='NOT_RUN', scope='Finished ETL readability, requested-event coverage, reported loss and sampled identities only. Not continuous process lifetime, allocation owner, RSS acceptance or full qualification.')
save('result.json', result)
print(json.dumps({'status': result['status'], 'cases': cases, 'output': str(out)}), flush=True)
raise SystemExit(result['status'] != 'PASS')
