"""Exercise the new reference audit on addressed raw records and corruptions."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
AUDITOR = ROOT / 'scripts/engine/audit-r16-bounded-calibration.py'
spec = importlib.util.spec_from_file_location('bounded_calibration_auditor_check', AUDITOR)
audit = importlib.util.module_from_spec(spec); spec.loader.exec_module(audit)

def main():
    base = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer'
    out = Path(tempfile.mkdtemp(prefix='audit-controls-', dir=base))
    active_path = ROOT / 'artifacts/engine-functional/r16-memory-timeline-lifecycle-workbench/run-iuwLtR'
    idle_path = ROOT / 'artifacts/engine-functional/r16-memory-timeline-lifecycle-workbench/run-ObIEL4'
    plan_path = ROOT / 'artifacts/engine-functional/r16-memory-trend-calibration/pair-2-v2-dedan1ez/schedule.json'
    complete_path = ROOT / 'artifacts/engine-functional/r16-memory-observer-pair/matrix-kUhTDd/pair-1-on'
    prepared_path = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-Fi5u2e/prepared.json'
    hashes = {str(p): audit.sha(p) for p in [Path(__file__), AUDITOR, plan_path, prepared_path,
        ROOT / 'scripts/engine/review-r16-memory-reference.py', ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py',
        ROOT / 'scripts/engine/run-r16-bounded-calibration.py']}
    for directory in [active_path, idle_path, complete_path]:
        for p in directory.glob('*.json'):
            if p.name.startswith(('cycle-', 'process-observation-')) or p.name in ['cycles.json', 'process-observations.json', 'initial-process-tree.json', 'launch.json']:
                hashes[str(p)] = audit.sha(p)
    hashes[str(complete_path / 'timeline/final.json')] = audit.sha(complete_path / 'timeline/final.json')
    cases = []
    def case(name, action):
        try: cases.append({'id': name, 'status': 'PASS', 'details': action()})
        except Exception: cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
    def identity(path):
        t = audit.read(path / 'initial-process-tree.json'); return t['rootPid'], t['rootBirth']
    active, _ = audit.records(active_path, identity(active_path))
    idle, queries = audit.records(idle_path, identity(idle_path))
    plan = audit.read(plan_path)
    def originals():
        audit.schedule(active, idle, queries, plan)
        return {'parents': 2, 'cycles': 78, 'queries': 158, 'scheduleCaptures': 4680}
    case('original-records-and-active-idle-schedule', originals)
    def owner_controls():
        rejected = []
        for kind in ['duplicate-owner', 'changed-birth', 'incoherent-sum', 'negative-counter']:
            tree = copy.deepcopy(active[0]['afterCloseTree'])
            if kind == 'duplicate-owner': tree['processes'].append(copy.deepcopy(tree['processes'][0]))
            if kind == 'changed-birth': tree['processes'][0]['snapshotBirth'] = '1'
            if kind == 'incoherent-sum': tree['rssBytes'] += 1
            if kind == 'negative-counter': tree['processes'][0]['rssBytes'] = -1
            try: audit.coherent(tree, identity(active_path))
            except AssertionError: rejected.append(kind)
            else: raise AssertionError(kind)
        return {'rejected': rejected}
    case('owner-and-counter-corruptions', owner_controls)
    def duration_controls():
        rejected = []
        for kind in ['wrong-query-duration', 'negative-capture-lateness', 'changed-control-width']:
            rows = copy.deepcopy(idle)
            if kind == 'wrong-query-duration': rows[0]['beforeCloseObserverElapsedMs'] += 1
            if kind == 'negative-capture-lateness': rows[0]['frames'][0]['captures'][0]['latenessMs'] = -1
            if kind == 'changed-control-width': rows[0]['frames'][0]['contentBounds']['width'] += 1
            try: audit.schedule(active, rows, queries, plan)
            except AssertionError: rejected.append(kind)
            else: raise AssertionError(kind)
        return {'rejected': rejected}
    case('wrong-query-and-control-time-geometry-corruptions', duration_controls)
    case('original-complete-v3-window-native-peak-and-retirement', lambda: audit.timeline(complete_path,
        audit.read(complete_path / 'launch.json'), audit.read(complete_path / 'cycles.json'), 'active'))
    def prepared():
        count = 0
        for row in audit.read(prepared_path)['windows']:
            method = audit.read(Path(row['directory']) / 'method.json')
            source = Path(method['source']).read_text(encoding='utf-8-sig')
            for edit in method['edits']:
                assert source.count(edit['before']) == 1
                source = source.replace(edit['before'], edit['after'])
            labels = method['repetitionLabelReplacement']; assert source.count('repetition:2') == labels['count']
            source = source.replace('repetition:2', 'repetition:' + str(labels['to']))
            assert source == Path(row['entry']).read_text(encoding='utf-8-sig')
            for p in [Path(row['entry']), Path(row['directory']) / 'method.json']: hashes[str(p)] = audit.sha(p)
            count += 1
        assert count == 6
        return {'exactCurrentProbeReconstructions': count, 'currentReferenceExecutionsAccepted': 0}
    case('all-six-current-probes-exact-method-reconstruction', prepared)
    changed = [p for p, h in hashes.items() if audit.sha(p) != h]
    result = {'identity': 'r16-bounded-calibration-audit-controls/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) and not changed else 'FAIL',
        'cases': cases, 'changedInputs': changed, 'hashes': hashes, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    path = out / 'result.json'; path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': str(path), 'status': result['status'], 'cases': [{'id': c['id'], 'status': c['status'], 'error': c.get('error')} for c in cases]}))
    return int(result['status'] != 'PASS')

if __name__ == '__main__': raise SystemExit(main())
