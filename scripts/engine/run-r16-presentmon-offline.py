"""Run only installed PresentMon's explicit offline ETL path, without elevation."""
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-presentmon-offline'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
TOOL = Path('C:/Program Files/NVIDIA Corporation/FrameViewSDK/bin/PresentMon_x64.exe')
CAPTURE = ROOT / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr'
TRACE = CAPTURE / 'wpr-control/studio.etl'
REPORT = OUT / 'present.csv'
bindings = {}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    actual = sha(path)
    assert expected is None or actual == expected, str(path)
    bindings[str(path.resolve())] = actual


row = {'startedUnixNs': str(time.time_ns()), 'pid': None, 'exitCode': None, 'timedOut': False, 'error': None}
status, schema, count = 'FAIL', [], 0
try:
    contract_path = ROOT / 'docs/testing/R16-PRESENTMON-OFFLINE.json'
    contract = read(contract_path)
    bind(TOOL, contract['toolSha256'])
    baseline = read(ROOT / contract['baseline'])
    assert baseline['status'] == 'PASS'
    bind(TRACE, baseline['hashes'][str(TRACE.resolve())])
    host = read(CAPTURE / 'result.json')
    assert host['status'] == 'PASS' and host['errors'] == []
    assert any(m['pid'] == 33048 and m['type'] == 'GPU' for m in host['metrics'])
    for path in [contract_path, ROOT / contract['baseline'], CAPTURE / 'result.json', Path(__file__),
                 Path(sys.executable), TOOL.parent.parent / 'README.txt',
                 Path(os.environ['SystemRoot']) / 'System32/tdh.dll',
                 Path(os.environ['SystemRoot']) / 'System32/sechost.dll']:
        bind(path)
    command = [str(TOOL), '-etl_file', str(TRACE), '-process_id', '33048', '-output_file', str(REPORT),
               '-no_top', '-qpc_time', '-verbose', '-dont_restart_as_admin']
    row['command'] = command
    print(json.dumps({'output': str(OUT), 'state': 'OFFLINE_READ_ONLY'}), flush=True)
    child = None
    try:
        with (OUT / 'stdout').open('xb') as stdout, (OUT / 'stderr').open('xb') as stderr:
            child = subprocess.Popen(command, cwd=OUT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            (OUT / 'command.json').write_text(json.dumps(row, indent=2), encoding='utf8')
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
    assert row['exitCode'] == 0 and not row['timedOut'], row
    assert REPORT.is_file() and REPORT.stat().st_size > 0, 'CSV_MISSING_OR_EMPTY'
    with REPORT.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        schema = reader.fieldnames
        assert schema and len(schema) == len(set(schema))
        for record in reader:
            assert None not in record and all(value is not None for value in record.values())
            count += 1
    assert count > 0, 'NO_FRAME_ROWS'
    status = 'CSV_PRODUCED_NOT_QUALIFIED'
except Exception as error:
    row['error'] = repr(error)
finally:
    row['endedUnixNs'] = str(time.time_ns())
    (OUT / 'command.json').write_text(json.dumps(row, indent=2), encoding='utf8')
for label, expected in bindings.items():
    assert sha(Path(label)) == expected, label
result = {'identity': 'r16-presentmon-offline/1', 'status': status, 'command': row,
          'rows': count, 'schema': schema, 'qualification': 'NOT_RUN', 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in OUT.iterdir() if p.is_file()},
          'scope': 'Installed offline exporter/output schema only;noGPUbudget,display,clock,birth or formalacceptance.'}
(OUT / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(OUT / 'result.json'), 'status': status, 'rows': count, 'schema': schema, 'error': row['error']}), flush=True)
raise SystemExit(status != 'CSV_PRODUCED_NOT_QUALIFIED')
