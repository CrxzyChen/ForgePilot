"""Use the official standalone decoder on one retained ETL, never a live session."""
import csv
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-PRESENTMON-V260-OFFLINE-v1.json'


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def main():
    policy = read(CONTRACT)
    base = ROOT / 'artifacts/engine-functional/r16-presentmon-v260-offline'
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    target = out / 'result.json'
    csv_path = out / 'frames.csv'
    hashes = {}
    result = dict(identity=policy['identity'], status='RUNNING_OFFLINE', command=None,
                  rows=0, schema=[], qualification='NOT_RUN', formalAdmission=False,
                  scope=policy['hypothesis'], limits=policy['limits'])

    def save():
        target.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')

    def bind(ref):
        path = (ROOT / ref['path']).resolve()
        actual = sha(path)
        assert actual == ref['sha256'], str(path)
        hashes[str(path)] = actual
        return path

    save()
    print(json.dumps(dict(result=str(target), status=result['status'])), flush=True)
    child = None
    try:
        assert policy['status'] == 'FROZEN_BEFORE_OFFLINE_EXECUTION'
        tool, trace = bind(policy['tool']), bind(policy['trace'])
        bind(policy['prepared'])
        for reference in policy['references']:
            bind(reference)
        hashes[str(CONTRACT)] = sha(CONTRACT)
        hashes[str(Path(__file__).resolve())] = sha(__file__)
        host = read(ROOT / policy['references'][-1]['path'])
        assert host['status'] == 'PASS' and not host['errors']
        assert any(m['pid'] == policy['historicalGpuPid'] and m['type'] == 'GPU' for m in host['metrics'])
        args = [str(trace) if a == 'TRACE' else str(csv_path) if a == 'OUTPUT' else a for a in policy['arguments']]
        # Permit only this documented offline command; no fallback live capture.
        assert args == ['--etl_file', str(trace), '--process_id', '33048', '--output_file', str(csv_path),
                        '--no_console_stats', '--qpc_time', '--write_display_metadata']
        row = dict(argv=[str(tool), *args], pid=None, startedUnixNs=str(time.time_ns()),
                   exitCode=None, timedOut=False)
        result['command'] = row
        save()
        with (out / 'stdout.txt').open('xb') as stdout, (out / 'stderr.txt').open('xb') as stderr:
            child = subprocess.Popen(row['argv'], cwd=out, stdout=stdout, stderr=stderr,
                                     creationflags=subprocess.CREATE_NO_WINDOW)
            row['pid'] = child.pid
            save()
            try:
                row['exitCode'] = child.wait(timeout=policy['deadlineSeconds'])
            except subprocess.TimeoutExpired:
                row['timedOut'] = True
                raise
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait(timeout=15)
                row['exitCode'] = child.returncode
                row['endedUnixNs'] = str(time.time_ns())
                save()
        assert row['exitCode'] == 0 and not row['timedOut'], row
        assert csv_path.is_file() and csv_path.stat().st_size > 0, 'missing CSV'
        with csv_path.open(encoding='utf-8-sig', newline='') as stream:
            reader = csv.DictReader(stream)
            result['schema'] = reader.fieldnames
            assert reader.fieldnames and len(reader.fieldnames) == len(set(reader.fieldnames))
            assert set(policy['requiredColumns']) <= set(reader.fieldnames)
            for record in reader:
                assert None not in record and all(v is not None for v in record.values())
                assert record['ProcessID'] == str(policy['historicalGpuPid'])
                result['rows'] += 1
        assert result['rows'] > 0, 'no decoded frames'
        result['status'] = 'OFFLINE_ROWS_AVAILABLE_UNQUALIFIED'
    except Exception:
        result.update(status='FAIL_OFFLINE_DECODER', error=traceback.format_exc())
    result['hashes'] = hashes
    result['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
    if result['changedInputs']:
        result['status'] = 'FAIL_CHANGED_INPUTS'
    result['artifactHashes'] = {str(p): sha(p) for p in out.iterdir() if p.is_file() and p != target}
    save()
    print(json.dumps(dict(result=str(target), status=result['status'], rows=result['rows'],
                          schema=result['schema'], error=result.get('error'))), flush=True)
    return 0 if result['status'] == 'OFFLINE_ROWS_AVAILABLE_UNQUALIFIED' else 1


if __name__ == '__main__':
    raise SystemExit(main())
