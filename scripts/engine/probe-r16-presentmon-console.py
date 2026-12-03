"""Only replay a bound existing ETL with an inherited task pseudoconsole."""
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
base = ROOT / 'artifacts/engine-functional/r16-presentmon-console-diagnostic'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-presentmon-console-diagnostic/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'hashes': {}, 'startedUnixNs': str(time.time_ns()), 'stdinIsTty': os.isatty(0),
          'stdoutIsTty': os.isatty(1), 'stderrIsTty': os.isatty(2), 'pid': None, 'exitCode': None}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    with path.open('rb') as f:
        sha = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or expected == sha, str(path)
    report['hashes'][str(path)] = sha
    return path


child = None
try:
    assert report['stdinIsTty'] and report['stdoutIsTty'], 'PSEUDOCONSOLE_REQUIRED'
    contract = json.loads(bind('docs/testing/R16-PRESENTMON-OFFLINE.json').read_text(encoding='utf8'))
    bind('docs/testing/R16-PRESENTMON-CONSOLE-DIAGNOSTIC.json')
    bind(__file__)
    tool = bind(contract['tool'], contract['toolSha256'])
    baseline = json.loads(bind(contract['baseline']).read_text(encoding='utf8'))
    trace = (ROOT / 'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/wpr-control/studio.etl').resolve()
    bind(trace, baseline['hashes'][str(trace)])
    output = out / 'present.csv'
    command = [str(tool), '-etl_file', str(trace), '-process_id', '33048', '-output_file', str(output),
               '-no_top', '-qpc_time', '-verbose', '-dont_restart_as_admin']
    report['command'] = command
    print(json.dumps({'output': str(out), 'state': 'OFFLINE_PSEUDOCONSOLE_INHERITED'}), flush=True)
    child = subprocess.Popen(command, cwd=out)
    report['pid'] = child.pid
    (out / 'running.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    child.wait(timeout=120)
    report['exitCode'] = child.returncode
    assert child.returncode == 0, 'OFFLINE_TOOL_EXIT:' + str(child.returncode)
    assert output.exists() and output.stat().st_size, 'NO_CSV'
    with output.open(encoding='utf8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        report['schema'] = reader.fieldnames
        rows = list(reader)
    assert rows and report['schema'] and len(set(report['schema'])) == len(report['schema'])
    assert all(None not in row and all(v is not None for v in row.values()) for row in rows)
    report['rows'] = len(rows)
    report['status'] = 'CSV_PRODUCED_NOT_QUALIFIED'
except Exception:
    report['error'] = traceback.format_exc()
finally:
    if child is not None:
        if child.poll() is None:
            child.kill()
            child.wait(timeout=15)
        report['exitCode'] = child.returncode
    report['endedUnixNs'] = str(time.time_ns())
report['artifactHashes'] = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file()}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json'), 'exitCode': report['exitCode'],
                  'rows': report.get('rows'), 'schema': report.get('schema'), 'error': report.get('error')}), flush=True)
raise SystemExit(report['status'] != 'CSV_PRODUCED_NOT_QUALIFIED')
