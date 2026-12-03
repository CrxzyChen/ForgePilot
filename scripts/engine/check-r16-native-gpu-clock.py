"""Compare raw/converted offline GPU records against independent ETL totals."""
import base64
from collections import Counter
import hashlib
import itertools
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-native-gpu-clock'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
CONTRACT = ROOT / 'docs/testing/R16-NATIVE-GPU-CLOCK.json'


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, indent=2), encoding='utf8')


cases, bindings, commands, native = [], {}, [], {}
contract = read(CONTRACT)
trace = ROOT / contract['trace']
baseline_path = ROOT / contract['baseline']
summary_path = baseline_path.parent / 'summary.txt'
pwsh = Path(shutil.which('pwsh'))


def check(name, action):
    try:
        cases.append({'id': name, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def inputs():
    baseline = read(baseline_path)
    assert baseline['status'] == 'PASS'
    for path in [trace, summary_path]:
        expected = {**baseline['hashes'], **baseline['artifactHashes']}[str(path.resolve())]
        assert sha(path) == expected, str(path)
    paths = [trace, baseline_path, summary_path, CONTRACT, Path(__file__), pwsh, Path(sys.executable),
             ROOT / 'scripts/engine/r16-native-gpu-etl.cs', ROOT / 'scripts/engine/run-r16-native-gpu-etl.ps1',
             Path('C:/Windows/System32/tdh.dll'), Path('C:/Windows/System32/sechost.dll'),
             Path('C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/shared/evntrace.h')]
    for path in paths:
        bindings[str(path.resolve())] = sha(path)
    return {'traceBytes': trace.stat().st_size, 'originalFrameQualification': '597/600 FAIL'}


def replay():
    assert cases[0]['status'] == 'PASS', 'INPUTS_REQUIRED'
    for mode in ['converted', 'raw']:
        command = [str(pwsh), '-NoProfile', '-File', str(ROOT / 'scripts/engine/run-r16-native-gpu-etl.ps1'),
                   '-Trace', str(trace), '-Output', str(OUT / mode)]
        if mode == 'raw':
            command += ['-RawClock']
        row = {'mode': mode, 'command': command, 'startedUnixNs': str(time.time_ns()), 'timedOut': False}
        child = None
        try:
            with (OUT / (mode + '.stdout')).open('xb') as stdout, (OUT / (mode + '.stderr')).open('xb') as stderr:
                child = subprocess.Popen(command, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
                row['pid'] = child.pid
                child.wait(timeout=120)
        except subprocess.TimeoutExpired:
            row['timedOut'] = True
            raise
        finally:
            if child is not None:
                if child.poll() is None:
                    child.kill()
                    child.wait(timeout=15)
                row['exitCode'] = child.returncode
            row['endedUnixNs'] = str(time.time_ns())
            commands.append(row)
            save(OUT / (mode + '.command.json'), row)
        assert row['exitCode'] == 0 and not row['timedOut'], row
        result = read(OUT / mode / 'native-result.json')
        assert result['complete'] and result['failure'] is None, result
        assert result['totalEvents'] == 13471627 and result['buffers'] == 823
        native[mode] = result
    assert native['raw']['groups'] == native['converted']['groups']
    return {mode: {k: r[k] for k in ['totalEvents', 'selectedEvents', 'buffers', 'seconds', 'timestampMode']} for mode, r in native.items()}


def cardinality():
    assert len(native) == 2, 'TWO_COMPLETE_REPLAYS_REQUIRED'
    expected = Counter()
    opcodes = {'Info': 0, 'Start': 1, 'Stop': 2, 'DCStart': 3, 'DCEnd': 4, 'DCStop': 4}
    pattern = r'\|\s*(\d+)\s+(Microsoft-Windows-(?:DXGI|DxgKrnl))\s+(\d+)\s+(\w+)\s+(\d+)\s+\{([\da-f-]+)\}\|'
    for match in re.finditer(pattern, summary_path.read_text(encoding='utf-8-sig'), re.I):
        count, provider, task, opcode, version, guid = match.groups()
        if provider == 'Microsoft-Windows-DxgKrnl' and int(task) not in contract['dxgkrnlTasks']:
            continue
        assert opcode in opcodes, opcode
        expected[(guid.lower(), int(task), opcodes[opcode], int(version))] += int(count)
    actual = Counter()
    for key, count in native['raw']['groups'].items():
        guid, event_id, version, opcode, task = key.split(':')
        actual[(guid, int(task), int(opcode), int(version))] += count
    assert expected and actual == expected, {'expected': list(expected.items()), 'actual': list(actual.items())}
    return {'selectedEvents': sum(actual.values()), 'independentGroups': len(actual), 'eventIdGroups': len(native['raw']['groups'])}


def equivalence():
    assert len(native) == 2, 'TWO_COMPLETE_REPLAYS_REQUIRED'
    offsets, unsupported, count = Counter(), Counter(), 0
    raw_range = [None, None]
    with (OUT / 'raw/gpu-events.json-lines').open(encoding='utf8') as a, (OUT / 'converted/gpu-events.json-lines').open(encoding='utf8') as b:
        for left, right in itertools.zip_longest(a, b):
            assert left is not None and right is not None
            x, y = json.loads(left), json.loads(right)
            raw, converted = int(x.pop('timestamp')), int(y.pop('timestamp'))
            assert x == y, {'indexRaw': x['index'], 'indexConverted': y['index']}
            count += 1
            offsets[converted - raw] += 1
            raw_range = [raw if raw_range[0] is None else min(raw_range[0], raw), raw if raw_range[1] is None else max(raw_range[1], raw)]
            for prop in x['properties']:
                if 'unsupported' in prop:
                    unsupported[prop['unsupported']] += 1
    assert count == native['raw']['selectedEvents']
    header = base64.b64decode(native['raw']['headerBase64'])
    # x64 TRACE_LOGFILE_HEADER: BootTime248, PerfFreq256, StartTime264.
    frequency = int.from_bytes(header[256:264], 'little')
    clock_id = int.from_bytes(header[272:276], 'little')
    assert frequency == 10000000 and clock_id == 1, 'FROZEN_QPC_CLOCK_REQUIRED'
    assert len(offsets) == 1, 'CONVERTED_RAW_OFFSET_CHANGED'
    save(OUT / 'timestamp-offsets.json', {str(k): v for k, v in offsets.items()})
    return {'identicalPayloadRecords': count, 'rawRange': raw_range, 'headerPerfFrequency': frequency,
            'headerClockId': clock_id, 'convertedMinusRawOffsets': len(offsets), 'unsupportedProperties': dict(unsupported),
            'scope': 'Clock records only; no inferred GPU main-pass durations or frame joins.'}


print(json.dumps({'output': str(OUT), 'state': 'READING_EXISTING_ETL'}), flush=True)
for name, action in zip(contract['cases'], [inputs, replay, cardinality, equivalence]):
    check(name, action)
for path, expected in bindings.items():
    if sha(Path(path)) != expected:
        cases.append({'id': 'immutable-inputs', 'status': 'FAIL', 'path': path})
status = 'PASS' if len(cases) == 4 and all(c['status'] == 'PASS' for c in cases) else 'FAIL'
result = {'identity': contract['identity'], 'status': status, 'cases': cases, 'commands': commands, 'hashes': bindings,
          'artifactHashes': {str(p.resolve()): sha(p) for p in OUT.rglob('*') if p.is_file()},
          'qualification': 'NOT_RUN', 'scope': contract['limits']}
save(OUT / 'result.json', result)
print(json.dumps({'result': str(OUT / 'result.json'), 'status': status, 'cases': cases}), flush=True)
raise SystemExit(status != 'PASS')
