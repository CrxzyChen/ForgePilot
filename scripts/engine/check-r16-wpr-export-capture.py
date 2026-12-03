"""Verify the completed export-recovery capture; preserve qualification gaps."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = ROOT / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr'
PIPELINE = ROOT / 'artifacts/engine-functional/r16-studio-frame-pipeline/run-5qn7rmg5/result.json'
BASE = ROOT / 'artifacts/engine-functional/r16-wpr-export-capture'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
bindings, cases = {}, []


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    actual = sha(path)
    if expected is not None:
        assert actual == expected, str(path)
    bindings[str(path.resolve())] = actual


request = read(CAPTURE / 'capture-request.json')
host = read(CAPTURE / 'result.json')
recorder = read(CAPTURE / 'wpr-control/result.json')


def closure():
    assert recorder['requestSha256'] == sha(CAPTURE / 'capture-request.json')
    assert recorder['hashes'] == request['hashes']
    for label, expected in request['hashes'].items():
        bind(Path(label), expected)
    for label, expected in recorder['artifactHashes'].items():
        path = Path(label)
        if path.name != 'recorder.stdout':
            bind(path, expected)
            continue
        # Redirected stdout is flushed by the wrapper after its result is saved.
        # Verify the originally hashed prefix and exact final result, never
        # silently ignore the normal post-receipt stdout mutation.
        lines = path.read_bytes().splitlines(keepends=True)
        assert len(lines) == 2
        assert hashlib.sha256(lines[0]).hexdigest() == expected
        armed, final = [json.loads(line) for line in lines]
        assert armed['state'] == 'ARMED' and armed['waitSecondsMax'] == 120
        assert final['status'] == recorder['status'] and final['failure'] is None
        assert Path(final['result']).resolve() == (CAPTURE / 'wpr-control/result.json').resolve()
        bind(path)
    for path in [Path(__file__), CAPTURE / 'capture-request.json', CAPTURE / 'result.json',
                 CAPTURE / 'wpr-control/result.json', CAPTURE / 'capture-process.json',
                 CAPTURE / 'trace-transport.json', PIPELINE,
                 ROOT / 'docs/testing/R16-WPR-EXPORT-RECOVERY.json']:
        bind(path)
    driver = read(CAPTURE / 'capture-process.json')
    assert driver['exit'] == 0 and driver['controlMode'] is False
    assert host['status'] == 'PASS' and host['errors'] == []
    return {'requestBindings': len(request['hashes']), 'ordinaryHost': 'PASS', 'driverExit': 0,
            'recorderStdout': 'original prefix and appended result verified separately'}


def sequence():
    assert recorder['status'] == 'RECORDED_NOT_QUALIFIED' and recorder['failure'] is None
    assert recorder['finalStateVerified'] is True
    commands = recorder['commands']
    assert commands == read(CAPTURE / 'wpr-control/commands.json')
    assert [c['command'][1] for c in commands] == ['-status', '-start', '-stop', '-status']
    assert all(c['exitCode'] == 0 and not c['timedOut'] and c['error'] is None for c in commands)
    assert all(c['command'][-2:] == ['-instancename', recorder['instance']] for c in commands[1:])
    assert b'WPR is not recording' in Path(commands[-1]['stdout']).read_bytes()
    start = read(CAPTURE / 'wpr-control/start.json')
    stop = read(CAPTURE / 'wpr-control/stop.json')
    for key in ['nonce', 'pid', 'birth']:
        assert start[key] == stop[key] == recorder['host'][key]
    assert int(start['monoNs']) < int(stop['monoNs'])
    assert int(host['wprStart']['afterStartUnixNs']) < stop['unixMs'] * 1000000 <= int(commands[2]['startedUnixNs'])
    assert host['wprStop']['state'] == 'STOPPED'
    return {'namedCommands': 4, 'stopExportSeconds': (int(commands[2]['endedUnixNs']) - int(commands[2]['startedUnixNs'])) / 1e9,
            'finalNamedRecorderIdle': True, 'originalStopCuePreserved': True}


def workload():
    summary, session = {}, None
    for name, count, ticks in [('warm', 120, 120), ('measured', 600, 600)]:
        block = host[name]
        assert block == read(CAPTURE / (name + '.json'))
        assert len(block['rows']) >= count and block['lastTick'] - block['firstTick'] >= ticks
        for row in block['rows']:
            assert row['nodes'] == 24 and row['viewport'] == [1280, 720] and row['dpi'] == 1 and row['errors'] == []
            audio = row['audio']
            assert audio['liveCursors'] == audio['starts'] == 32 and audio['stops'] == 0 and audio['decodes'] == 4
            assert len(audio['contexts']) == 1
            assert row['text'].startswith('当前 Tick ') and int(row['text'].split()[-1]) % 60 == 0
            identity = (row['runtime']['sessionId'], row['runtime']['generation'])
            session = session or identity
            assert identity == session
        summary[name] = {'callbacks': len(block['rows']), 'ticks': block['lastTick'] - block['firstTick']}
    retired = host['retiredAudio']
    assert retired['starts'] == retired['stops'] == 32 and retired['contexts'] == [] and retired['liveCursors'] == 0
    observations = read(CAPTURE / 'process-observations.json')
    assert [o['label'] for o in observations] == ['initial', 'warm', 'end', 'closed']
    for observation in observations:
        attempt = observation['attempts'][-1]
        assert attempt['error'] is None
        tree = read_tree = json.loads(attempt['stdout'])
        assert read_tree == host[observation['label'] + 'Tree'] and tree['status'] == 'MEASURED'
        assert tree['rootPid'] == recorder['host']['pid'] and tree['rootBirth'] == recorder['host']['birth']
        assert all(p['snapshotBirth'] == p['birthFileTime100ns'] and p['status'] == 'MEASURED' for p in tree['processes'])
    names = {'game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'}
    native = [p for p in host['endTree']['processes'] if p['name'] in names]
    assert len(native) == 3
    closed = {(p['pid'], p['birthFileTime100ns']) for p in host['closedTree']['processes']}
    assert all((p['pid'], p['birthFileTime100ns']) not in closed for p in native)
    bind(CAPTURE / 'process-observations.json')
    return {'blocks': summary, 'retiredVoices': 32, 'retiredNativeProcesses': 3}


def traces():
    transport = read(CAPTURE / 'trace-transport.json')
    assert transport['status'] == 'PASS' and transport['errors'] == []
    assert all(transport[k] for k in ['eof', 'streamClosed', 'fileClosed'])
    assert transport['bytes'] == (CAPTURE / 'trace.json').stat().st_size
    assert transport['maxChunkBytes'] <= 4 * 1024 * 1024
    bind(CAPTURE / 'trace.json', transport['sha256'])
    assert host['traceComplete']['dataLossOccurred'] is False
    command = [sys.executable, '-X', 'utf8', str(ROOT / 'scripts/engine/probe-r16-etl-header.py'), str(CAPTURE / 'wpr-control/studio.etl')]
    observed = subprocess.run(command, capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
    (OUT / 'header.stdout').write_bytes(observed.stdout)
    (OUT / 'header.stderr').write_bytes(observed.stderr)
    assert observed.returncode == 0, observed.stderr.decode(errors='replace')
    header = json.loads(observed.stdout)
    assert header['status'] == 'HEADER_READ_NOT_QUALIFIED'
    pipeline = read(PIPELINE)
    assert pipeline['status'] == 'PASS' and all(c['status'] == 'PASS' for c in pipeline['cases'])
    for path, expected in pipeline['hashes'].items():
        bind(Path(path), expected)
    bind(Path(pipeline['frameRows']['path']), pipeline['frameRows']['sha256'])
    count = pipeline['completeStates']['STATE_PRESENTED_ALL']
    assert pipeline['presentedJoins']['oneDraw'] == pipeline['presentedJoins']['aggregationWithSameSurfaceAndDisplay'] == count
    return {'chromeBytes': transport['bytes'], 'chunks': transport['chunks'], 'etlBytes': (CAPTURE / 'wpr-control/studio.etl').stat().st_size,
            'etlHeader': header['header'], 'completePresentedInsideMarkers': count, 'requiredFrames': 600,
            'frameCountQualification': 'PASS' if count >= 600 else 'FAIL', 'gpuMainPass': 'NOT_RUN',
            'limits': 'Header is not full ETL playback or per-provider loss proof;pipeline wall latency is not GPU duration.'}


for identity, action in [('bound-inputs-and-successful-host', closure), ('named-capture-and-preserved-stop', sequence),
                         ('original-workload-and-retirement', workload), ('complete-export-and-frame-limit', traces)]:
    try:
        assert all(c['status'] == 'PASS' for c in cases), 'PREREQUISITE_FAILED'
        cases.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        cases.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
for label, expected in bindings.items():
    assert sha(Path(label)) == expected, label
result = {'identity': 'r16-wpr-export-capture/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'cases': cases, 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in OUT.iterdir()},
          'scope': 'Fresh capture/export/workload verification. Explicit frame-count failure and GPU/DPI/RSS/device gaps remain;no formal R16 acceptance.'}
(OUT / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(OUT / 'result.json'), 'status': result['status'], 'cases': cases}))
raise SystemExit(result['status'] != 'PASS')
