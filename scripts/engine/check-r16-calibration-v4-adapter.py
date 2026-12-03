"""Verify V4 controller/probes and independent raw-writer audit before collection."""
import copy
import hashlib
import importlib.util
import inspect
import json
from pathlib import Path
import sys
import tempfile
from r16_calibration_v4_controller import controller_source, install, validate_writer

ROOT = Path(__file__).resolve().parents[2]
def read(path): return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def module(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts/engine' / file)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value); return value

def main():
    path = Path(sys.argv[1]).resolve(); cfg = read(path)
    assert not (path.parent / 'execution-start.json').exists()
    assert cfg['observerIdentity'] == 'r16-owned-memory-timeline/4'
    for p, h in cfg['hashes'].items(): assert sha(p) == h, p
    runner = module('v4_adapter_original_runner', 'run-r16-bounded-calibration.py')
    auditor = module('v4_adapter_independent_auditor', 'audit-r16-bounded-calibration-v4.py')
    base = ROOT / 'artifacts/engine-functional/r16-timeline-writer'
    out = Path(tempfile.mkdtemp(prefix='adapter-', dir=base))
    source, edits = controller_source(runner.owner)
    assert source == (path.parent / 'active-controller-v4.py').read_text(encoding='utf-8')
    original = inspect.getsource(runner.owner.run_window)
    for edit in reversed(edits):
        before, after = edit
        assert source.count(after) == 1; source = source.replace(after, before)
    assert source == original
    install(runner.owner, path.parent / 'active-controller-v4.py')
    runner.owner.validate_writer = validate_writer
    idle = runner.idle_runner(out)
    prefix = inspect.getsource(runner.owner.run_window).split(' evaluated=subprocess.run(', 1)[0]
    assert inspect.getsource(idle).startswith(prefix)
    assert idle.__globals__['OBSERVER'] == runner.owner.OBSERVER
    assert idle.__globals__['validate_writer'] is validate_writer
    probe_count = 0
    for row in cfg['windows']:
        directory = Path(row['directory']); method = read(directory / 'method.json')
        assert method['observerIdentity'] == cfg['observerIdentity']
        text = Path(method['source']).read_text(encoding='utf-8-sig')
        assert sha(method['source']) == method['sourceHash']
        for edit in method['edits']:
            assert text.count(edit['before']) == 1
            text = text.replace(edit['before'], edit['after'])
        labels = method['repetitionLabelReplacement']
        assert text.count('repetition:2') == labels['count']
        text = text.replace('repetition:2', 'repetition:' + str(labels['to']))
        assert text == Path(row['entry']).read_text(encoding='utf-8-sig')
        assert sha(row['entry']) == method['candidateHash']
        expected = ('const out=' + json.dumps(str(directory)) + ',root=' + json.dumps(str(directory / 'project')) +
                    ',appRoot=' + json.dumps(cfg['applicationRoot']) + ';')
        assert text.count(expected) == 1
        if row['arm'] == 'idle': assert json.dumps(str(path.parent / f"schedule-{row['repetition']}.json")) in text
        probe_count += 1
    check_path = ROOT / 'artifacts/engine-functional/r16-timeline-writer/checks-maizcl3y/result.json'
    checks = read(check_path)
    native = next(c for c in checks['cases'] if c['id'] == 'original-real-native-peak-and-child-retirement')
    final_path = Path(native['details']['monitor']); final = read(final_path); raw = final_path.parent / 'samples.jsonl'
    validate_writer(final, raw); auditor.audit_writer(final, raw)
    corruptions = []
    for field, value in [('sealed', False), ('failure', 'controlled'), ('writtenRecords', 0), ('writtenBytes', 0),
                         ('pendingRecords', 1), ('peakPendingBytes', 1048577), ('maximumPendingRecords', 129)]:
        invalid = copy.deepcopy(final); invalid['writer'][field] = value
        for check in [validate_writer, auditor.audit_writer]:
            try: check(invalid, raw)
            except AssertionError: pass
            else: raise AssertionError('Accepted writer corruption: ' + field)
        corruptions.append(field)
    # Current successful probes omit the optional failure field. Preserve all
    # actual status/error/console checks; only stop indexing that absent field.
    before = auditor.ORIGINAL_AUDITOR.read_text(encoding='utf-8')
    old_line = next(line.strip() for line in before.splitlines() if "assert child['status']" in line)
    new_line = next(line.strip() for line in auditor.source.splitlines() if "assert child['status']" in line)
    console_line = next(line.strip() for line in auditor.source.splitlines() if "assert not [e for e in child['consoleErrors']" in line)
    parents = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-Fi5u2e'
    absent = 0
    for arm in ['active', 'idle']:
        child = read(parents / ('pair-1-' + arm) / 'workbench-result.json')
        try: exec(old_line, {'child': child})
        except KeyError as exc:
            assert exc.args == ('failure',); absent += 1
        else: raise AssertionError('Missing old-schema failure baseline')
        exec(new_line + '\n' + console_line, {'child': child})
    for field, value in [('status', 'FAIL'), ('failure', 'controlled'), ('errors', ['controlled']),
                         ('consoleErrors', [{'level': 3}])]:
        invalid = copy.deepcopy(child); invalid[field] = value
        try: exec(new_line + '\n' + console_line, {'child': invalid})
        except AssertionError: pass
        else: raise AssertionError('Accepted child failure: ' + field)
    bound = [Path(__file__).resolve(), path, Path(auditor.__file__), auditor.ORIGINAL_AUDITOR,
        ROOT / 'scripts/engine/r16_calibration_v4_controller.py', ROOT / 'scripts/engine/run-r16-bounded-calibration-v4.py',
        check_path, final_path, raw]
    result = {'status': 'PASS_V4_ADAPTER_AND_AUDIT_SCOPE', 'probeReconstructions': probe_count,
        'exactControllerReversal': True, 'sameIdleControllerPrefix': True,
        'writerCorruptionsRejectedByBothChecks': corruptions,
        'currentChildOptionalFieldBaselines': absent, 'childFailureControls': 4,
        'qualification': 'NOT_RUN', 'formalAdmission': False,
        'hashes': {str(p): sha(p) for p in bound}}
    (out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'probes': probe_count}))

if __name__ == '__main__': main()
